import {randomBytes} from 'node:crypto';
import {rows, tx} from './db.js';
import {check, integer} from './domain.js';
import {recognizeCommission} from './commissions.js';
import {snapshotCosts} from './offline-pricing.js';

const transitions = {requested:['under_review'],under_review:['approved','rejected'],approved:['item_received'],item_received:['completed']};

export function registerReturns({route, manager, history, text}) {
  route('post', '/api/manager/orders/:id/returns', async (req,res) => {
    const actor = manager(req);
    const id = integer(req.params.id);
    const input = req.body;
    const reason = text(input.reason,255);
    check(Array.isArray(input.lines) && input.lines.length && input.lines.length<=30,'Chọn sản phẩm trả hàng');
    const selected = new Map(input.lines.map(line=>[integer(line.id),integer(line.quantity,1,100)]));
    check(selected.size===input.lines.length,'Dòng sản phẩm bị lặp');
    const result = await tx(async db => {
      const [order] = await rows("SELECT *, DATEDIFF(CURDATE(),DATE(completed_at)) AS days_since FROM orders WHERE id=? AND store_id=? FOR UPDATE",[id,actor.store_id],db);
      check(order,'Không tìm thấy đơn',404);
      check(order.status==='completed' && order.payment_status==='paid' && order.days_since!==null && order.days_since>=0 && order.days_since<=7,
        'Chỉ tiếp nhận trả hàng trong vòng 7 ngày lịch từ ngày hoàn tất',409);
      const [open] = await rows("SELECT id FROM return_cases WHERE order_id=? AND status NOT IN ('completed','rejected')",[id],db);
      check(!open,'Hoàn tất yêu cầu đang xử lý trước khi tạo yêu cầu tiếp theo',409);
      const items = await rows(`SELECT i.*,COALESCE((SELECT SUM(l.quantity) FROM return_lines l JOIN return_cases c ON c.id=l.case_id
        WHERE l.order_item_id=i.id AND c.status<>'rejected'),0) AS claimed FROM order_items i WHERE order_id=? ORDER BY id`,[id],db);
      check([...selected.keys()].every(key=>items.some(item=>item.id===key)),'Dòng sản phẩm không thuộc đơn',404);
      const replacementId = input.replacement_product_id ? integer(input.replacement_product_id) : null;
      const replacementQty = replacementId ? integer(input.replacement_quantity,1,100) : null;
      const [replacement] = replacementId ? await rows('SELECT p.price FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.id=? AND i.store_id=? AND p.active=1',[replacementId,order.store_id],db) : [];
      check(!replacementId || replacement,'SKU thay thế không mở bán tại cửa hàng',409);
      const {insertId} = await rows('INSERT INTO return_cases(order_id,actor_id,reason,replacement_product_id,replacement_quantity,replacement_price) VALUES(?,?,?,?,?,?)',
        [id,actor.id,reason,replacementId,replacementQty,replacement?.price??null],db);
      let prior = 0;
      const snapshot = typeof order.promotion_snapshot==='string' ? JSON.parse(order.promotion_snapshot) : order.promotion_snapshot;
      // Allocate the recorded net total across individual units by cumulative rounding.
      const netAt = gross => order.subtotal ? Number(BigInt(gross)*BigInt(order.total)/BigInt(order.subtotal)) : 0;
      for (const item of items) {
        const qty = selected.get(item.id);
        if (qty) {
          const claimed = Number(item.claimed);
          check(qty+claimed<=item.quantity,'Số lượng trả vượt số lượng còn đủ điều kiện',409);
          // Reuse a rejected case's position by counting only active or completed claims.
          const start = prior + claimed * item.price;
          const applied = snapshot?.lines?.find(line=>line.product_id===item.product_id);
          const value = item.quantity*item.price-Number(applied?.discount||0);
          const unitNetAt = units => Number(BigInt(units)*BigInt(value)/BigInt(item.quantity));
          const amount = applied ? unitNetAt(claimed+qty)-unitNetAt(claimed) : netAt(start+qty*item.price)-netAt(start);
          await rows('INSERT INTO return_lines(case_id,order_item_id,quantity,refund_amount) VALUES(?,?,?,?)',[insertId,item.id,qty,amount],db);
        }
        prior+=item.quantity*item.price;
      }
      await history(db,id,actor.id,order.status,'Tiếp nhận trả hàng #'+insertId);
      return {id:insertId};
    });
    res.status(201).json(result);
  });

  route('patch','/api/manager/returns/:id',async (req,res)=>{
    const actor = manager(req);
    const id = integer(req.params.id);
    const input = req.body;
    await tx(async db=>{
      const [hint] = await rows('SELECT order_id FROM return_cases WHERE id=?',[id],db);
      check(hint,'Không tìm thấy yêu cầu',404);
      const [order] = await rows('SELECT * FROM orders WHERE id=? AND store_id=? FOR UPDATE',[hint.order_id,actor.store_id],db);
      check(order,'Không tìm thấy yêu cầu',404);
      const [record] = await rows('SELECT * FROM return_cases WHERE id=? FOR UPDATE',[id],db);
      check(transitions[record.status]?.includes(input.status),'Bước xử lý trả hàng không hợp lệ',409);
      const note = input.note ? text(input.note,255) : '';
      if(input.status==='rejected') {
        check(note,'Nhập lý do từ chối');
      }
      const lines = await rows('SELECT l.*,i.product_id FROM return_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.case_id=? ORDER BY i.product_id',[id],db);
      const replacementId=record.replacement_product_id;
      const replacementQty=record.replacement_quantity;
      if(replacementId && input.status==='approved'){
        const updated = await rows(`UPDATE inventory i JOIN products p ON p.id=i.product_id SET i.reserved=i.reserved+?
          WHERE i.store_id=? AND i.product_id=? AND p.active=1 AND i.quantity-i.reserved-i.blocked>=?`,
          [replacementQty,order.store_id,replacementId,replacementQty],db);
        check(updated.affectedRows===1,'Tạm hết tồn khả dụng của SKU thay thế',409);
      }
      if(input.status==='item_received'){
        check(input.inspection && lines.every(line=>typeof input.inspection[line.order_item_id]==='boolean'),'Đánh giá tình trạng từng dòng hàng');
        for(const line of lines) await rows('UPDATE return_lines SET sellable=? WHERE case_id=? AND order_item_id=?',[input.inspection[line.order_item_id],id,line.order_item_id],db);
      }
      let amount = 0;
      if(input.status==='completed'){
        check(input.refund_confirmed===true,'Xác nhận đã xử lý thanh toán hoặc chênh lệch');
        amount = lines.reduce((sum,line)=>sum+Number(line.refund_amount),0);
        check(Number(order.refund_total)+amount<=Number(order.total),'Khoản hoàn vượt mức thực trả',409);
        const replacementTotal=Number(record.replacement_price||0)*Number(replacementQty||0);
        let replacementOrderId=null;
        if(replacementId) {
          const [product]=await rows('SELECT name,sku FROM products WHERE id=?',[replacementId],db);
          check(product,'Không tìm thấy hàng thay thế',409);
          const updated=await rows(`UPDATE inventory SET quantity=quantity-?,reserved=reserved-?
            WHERE store_id=? AND product_id=? AND reserved>=? AND quantity>=reserved+blocked`,
            [replacementQty,replacementQty,order.store_id,replacementId,replacementQty],db);
          check(updated.affectedRows===1,'Không tìm thấy lượng tồn đã giữ cho hàng thay thế',409);
          const staffId=actor.staff_id || order.staff_id;
          check(staffId,'Cần có nhân viên phụ trách đơn đổi hàng',409);
          const code='EX-'+randomBytes(6).toString('hex').toUpperCase();
          const result=await rows(`INSERT INTO orders(code,user_id,store_id,staff_id,customer_name,phone,address,fulfillment,payment_method,payment_status,status,subtotal,total,channel,stock_state)
            VALUES(?,?,?,?,?,?,?,'pickup',?,'paid','confirmed',?,?,'offline','deducted')`,
            [code,order.user_id,order.store_id,staffId,order.customer_name,order.phone,order.address,order.payment_method,replacementTotal,replacementTotal],db);
          replacementOrderId=result.insertId;
          await rows('INSERT INTO order_items(order_id,product_id,name,quantity,price,sku_snapshot) VALUES(?,?,?,?,?,?)',
            [replacementOrderId,replacementId,product.name,replacementQty,record.replacement_price,product.sku],db);
          await snapshotCosts(db,replacementOrderId);
          await rows("UPDATE orders SET status='completed' WHERE id=?",[replacementOrderId],db);
          await recognizeCommission(db,replacementOrderId);
          await history(db,replacementOrderId,actor.id,'completed','Đơn đổi hàng từ hồ sơ #'+id);
          await rows('UPDATE return_cases SET replacement_order_id=? WHERE id=?',[replacementOrderId,id],db);
          await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',
            [order.store_id,replacementId,actor.id,-replacementQty,'Xuất hàng thay thế #'+id],db);
        }
        for(const line of lines){
          const updated = await rows('UPDATE inventory SET quantity=quantity+?,blocked=blocked+? WHERE store_id=? AND product_id=?',
            [line.quantity,line.sellable?0:line.quantity,order.store_id,line.product_id],db);
          check(updated.affectedRows===1,'Không tìm thấy tồn kho để ghi nhận hàng trả',409);
          await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',
            [order.store_id,line.product_id,actor.id,line.quantity,'Nhận hàng trả #'+id+(line.sellable?'':' · Tồn bị khóa')],db);
        }
        await rows('UPDATE orders SET refund_total=refund_total+? WHERE id=?',[amount,order.id],db);
        const change=replacementTotal-amount;
        if(change!==0) await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',
          [change>0?replacementOrderId:order.id,actor.id,order.payment_method,change<0?'refund':'success',Math.abs(change),'RETURN-'+randomBytes(8).toString('hex')],db);
      }
      await rows("UPDATE return_cases SET status=?,decision_note=IF(?='',decision_note,?),refund_total=?,completed_at=IF(?='completed',NOW(),NULL) WHERE id=?",
        [input.status,note,note,amount,input.status,id],db);
      await history(db,order.id,actor.id,order.status,'Trả hàng #'+id+' · '+input.status+(note?' · '+note:''));
    });
    res.json({ok:true});
  });
}
