import {rows} from './db.js';
import {check,integer} from './domain.js';
import {calculateDiscount} from './promotions.js';
export async function priceOfflineOrder(db,user,input,profile,{lock=false}={}) {
  check(Array.isArray(input.items)&&input.items.length>0&&input.items.length<=30,'Danh sách hàng không hợp lệ');
  const [staff]=await rows("SELECT id FROM staff WHERE id=? AND store_id=? AND active=1 AND kind='sales'"+(lock?' FOR UPDATE':''),[user.staff_id,user.store_id],db);check(staff,'Nhân viên không được bán hàng',403);
  const merged=new Map();for(const item of input.items){const id=integer(item.product_id),qty=integer(item.quantity,1,100);merged.set(id,(merged.get(id)||0)+qty);}
  const lines=[];let subtotal=0;
  for(const [id,q] of [...merged].sort((a,b)=>a[0]-b[0])) {
    integer(q,1,100);const [p]=await rows('SELECT p.*,i.quantity-i.reserved-i.blocked quantity FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.id=? AND p.active=1 AND i.store_id=?'+(lock?' FOR UPDATE':''),[id,user.store_id],db);
    check(p&&p.quantity>=q,'Tạm hết hàng: '+(p?.name||id),409);subtotal+=p.price*q;lines.push({...p,q});
  }
  const promotion=await calculateDiscount(db,{store:user.store_id,channel:'offline',customer:profile,lines,code:input.promo_code?String(input.promo_code).trim().toUpperCase():null,manualEligibility:input.eligibility_confirmed===true});
  return {lines,subtotal,total:subtotal-promotion.discount,...promotion};
}
export async function snapshotCosts(db,orderId) {
  await rows(`UPDATE order_items l LEFT JOIN wm_inventory w ON w.product_id=l.product_id
    SET l.cost_snapshot=w.average_cost WHERE l.order_id=? AND l.cost_snapshot IS NULL`,[orderId],db);
}
