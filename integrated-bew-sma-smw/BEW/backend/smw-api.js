import {rows,tx} from './db.js';
import {check,integer} from './domain.js';
import {canCancelOrder} from './rules.js';
import {changeReservation} from './reservations.js';
import {commissionReport} from './commissions.js';
import {requests,storeRequestDetails} from './warehouse-store.js';
import {report,periodBounds,promotionApplicability} from '../../SMW/data-model.mjs';
import {revenuePDF,tablePDF} from '../../SMW/revenue-pdf.mjs';
import {reportXLSX,reportRows} from '../../SMW/report-xlsx.mjs';
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const list=v=>Array.isArray(parse(v))?parse(v):[];
const orderStatus={pending:'Created',confirmed:'Confirmed',processing:'Confirmed',ready:'Confirmed',shipping:'Confirmed',received:'Received',completed:'Finished',cancelled:'Cancelled',cancelling:'Cancelling',returned:'Finished'};
const requestStatus={pending:'Pending',under_review:'UnderReview',approved:'Approved',rejected:'Rejected',cancelled:'Cancelled'};
const sqlTime=v=>!v?null:String(v).includes('T')?String(v):String(v).replace(' ','T')+'+07:00';
function mapOrder(o) {
  const cost=o.items.reduce((s,l)=>s+Number(l.cost_snapshot||0)*l.quantity,0);
  const returnedCost=o.return_cases.filter(r=>r.status==='completed').flatMap(r=>r.lines).reduce((s,r)=>s+Number(o.items.find(l=>l.id===r.order_item_id)?.cost_snapshot||0)*r.quantity,0);
  return {id:o.code,dbId:o.id,storeId:String(o.store_id),customer:o.customer_name,status:orderStatus[o.status]||o.status,nativeStatus:o.status,
    channel:o.channel,cancellable:canCancelOrder(o)||o.status==='cancelling',method:o.channel==='offline'&&o.payment_method==='cash'?'Cash':({cash:'COD',card:'Credit',bank_transfer:'QR'})[o.payment_method],paymentMethod:o.payment_method,
    paid:o.payment_status==='paid',paymentStatus:({paid:'Paid',unpaid:'Pending',failed:'Failed',refunded:'Refunded'})[o.payment_status],
    employee:o.staff_id?String(o.staff_id):null,created:sqlTime(o.created_at),finished:sqlTime(o.completed_at),total:Number(o.total),refundAmount:Number(o.refund_total||0),netCost:cost-returnedCost,costComplete:o.items.every(l=>l.cost_snapshot!=null),
    receipt:o.fulfillment,address:o.address,reserved:o.stock_state==='reserved',stockDeducted:o.stock_state==='deducted',returns:o.return_cases,cancelRequests:o.requests,
    lines:o.items.map(l=>({id:l.id,productId:l.product_id,sku:l.sku_snapshot,name:l.name,qty:l.quantity,price:Number(l.price),cost:Number(l.cost_snapshot||0)}))};
}
export async function smwState(actor,orderList) {
  const [store]=await rows('SELECT * FROM stores WHERE id=?',[actor.store_id]);
  const catalog=await rows(`SELECT p.*,c.name category,i.quantity onHand,i.reserved,i.blocked,w.average_cost cost FROM inventory i
    JOIN products p ON p.id=i.product_id JOIN categories c ON c.id=p.category_id LEFT JOIN wm_inventory w ON w.product_id=p.id WHERE i.store_id=? ORDER BY p.id`,[actor.store_id]);
  const products=catalog.map(p=>({id:p.sku,dbId:p.id,name:p.name,category:p.category,categoryId:p.category_id,active:!!p.active,onHand:p.onHand,reserved:p.reserved,blocked:p.blocked,
    available:p.onHand-p.reserved-p.blocked,price:Number(p.price),cost:p.cost==null?null:Number(p.cost),alert:p.onHand===0,canSellOffline:p.active&&p.onHand-p.reserved-p.blocked>0}));
  const staff=await rows('SELECT * FROM staff WHERE store_id=? ORDER BY id',[actor.store_id]);
  const company=await rows('SELECT * FROM bm_campaigns ORDER BY id');
  const local=await rows('SELECT * FROM promotions WHERE store_id=? OR store_id IS NULL ORDER BY id DESC',[actor.store_id]);
  const programs=[...company.map(r=>({...parse(r.config),id:r.id,code:r.code,source:'company'})),...local.filter(r=>!company.some(c=>c.code===r.code)).map(r=>({...r,source:'local'}))]
    .filter(p=>!list(p.store_ids).length||list(p.store_ids).map(Number).includes(actor.store_id));
  const promotions=programs.map(p=>{const skus=list(p.skus),categories=list(p.category_ids);return promotionApplicability({
    id:(p.source==='company'||!p.store_id?'HQ-':'Store-')+p.id,dbId:p.id,name:p.name,code:p.code,rate:Number(p.percent),start:p.starts_at,end:p.ends_at,scope:p.source==='company'||!p.store_id?'HQ':'Store',
    active:!!p.active,stackable:!!p.stackable,priorityOrder:Number(p.priority_order||0),channel:p.channel||'all',minTotal:Number(p.min_total||0),maxDiscount:Number(p.max_discount||1000000000),
    application:skus.length?'products':categories.length?'categories':'all',productIds:skus,categories:[...new Set(products.filter(q=>categories.map(Number).includes(q.categoryId)).map(q=>q.category))],
    conditions:{minAge:p.min_age,maxAge:p.max_age,gender:p.gender||'any',occupation:p.occupation||'',school:p.school||'',memberTier:p.member_tier||''},description:p.description||''},products);});
  const headers=await requests(actor.store_id),details=await Promise.all(headers.map(r=>storeRequestDetails(r.id,actor.store_id)));
  const replenishments=details.map(r=>({id:String(r.id),status:requestStatus[r.status],date:r.created_at,reason:r.reason,createdBy:r.actor_name,rejectedAt:r.status==='rejected'?r.resolved_at:null,
    rejectionReason:r.decision_note,rejected:r.lines.filter(l=>l.available<l.quantity).map(l=>l.sku),lines:r.lines.map(l=>({sku:l.sku,qty:l.quantity})),events:r.events}));
  const [clock]=await rows("SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') today");
  const retry=headers.filter(r=>r.status==='rejected'&&r.retry_at).map(r=>String(r.retry_at)).sort().at(-1);
  const movements=await rows(`SELECT m.*,p.sku,u.name actor FROM inventory_movements m JOIN products p ON p.id=m.product_id JOIN users u ON u.id=m.actor_id WHERE m.store_id=? ORDER BY m.id DESC LIMIT 150`,[actor.store_id]);
  return {shared:true,today:clock.today,store:{id:String(store.id),name:store.name,address:store.address,manager:actor.name,managerId:String(actor.staff_id)},products,
    employees:staff.filter(s=>s.kind==='sales'&&s.active).map(s=>({id:String(s.id),name:s.name})),orders:(await orderList(actor)).map(mapOrder),promotions,requests:replenishments,
    requestRetryAt:retry&&new Date(retry)>new Date()?retry:null,audit:movements.map(m=>({id:String(m.id),date:m.created_at,actor:m.actor,action:'Biến động tồn kho',detail:m.sku+' · '+m.delta+' · '+m.note}))};
}
export function registerSmwApi({app,route,manager,orderList,history}) {
  app.use(async(req,res,next)=>{
    if(!req.path.startsWith('/api/smw/'))return next();
    try {
      const path=req.path.slice(9),b=req.body||{};
      const rewrite=(method,url,body=b)=>{req.method=method;req.url=url;req.body=body;next();};
      if(path==='login')return rewrite('POST','/api/auth/login',{email:b.email||b.username,password:b.password});
      if(path==='logout')return rewrite('POST','/api/auth/logout');
      if(req.method!=='POST')return next();
      const u=manager(req);let match=path.match(/^orders\/([^/]+)\/action$/);
      if(match){
        const [o]=await rows('SELECT * FROM orders WHERE code=? AND store_id=?',[decodeURIComponent(match[1]),u.store_id]);check(o,'Không tìm thấy đơn',404);
        if(b.action==='cancel') {
          await tx(async db=>{
            const [order]=await rows('SELECT * FROM orders WHERE id=? AND store_id=? FOR UPDATE',[o.id,u.store_id],db);
            check(canCancelOrder(order)||order.status==='cancelling','Đơn không đủ điều kiện hủy',409);check(typeof b.reference==='string'&&b.reference.trim(),'Nhập lý do hủy');
            if(order.stock_state)await changeReservation(db,order,'released',u.id);
            else for(const line of await rows('SELECT * FROM order_items WHERE order_id=? ORDER BY product_id',[o.id],db))await rows('UPDATE inventory SET quantity=quantity+? WHERE store_id=? AND product_id=?',[line.quantity,u.store_id,line.product_id],db);
            if(order.payment_status==='paid')await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',[o.id,u.id,order.payment_method,'refund',order.total,'SMW-CANCEL-'+o.id],db);
            await rows("UPDATE orders SET status='cancelled',payment_status=IF(payment_status='paid','refunded',payment_status) WHERE id=?",[o.id],db);
            await rows("UPDATE service_requests SET status='approved',note=? WHERE order_id=? AND type='cancel' AND status='pending'",[b.reference.trim(),o.id],db);
            await history(db,o.id,u.id,'cancelled',b.reference.trim());
          });return res.json({ok:true});
        }
        const body={reference:b.reference};
        if(b.action==='accept'){body.staff_id=integer(b.employee);body.status='confirmed';}
        else if(b.action==='receive')body.status='received';
        else if(b.action==='finish'){body.status='completed';if(o.payment_method==='cash'&&o.payment_status==='unpaid')body.payment_status='paid';}
        else check(false,'Thao tác không hợp lệ');
        return rewrite('PATCH','/api/manager/orders/'+o.id,body);
      }
      match=path.match(/^inventory\/([^/]+)\/adjust$/);
      if(match){const [p]=await rows('SELECT id FROM products WHERE sku=?',[decodeURIComponent(match[1])]);check(p,'SKU không tồn tại',404);return rewrite('POST','/api/manager/inventory',{product_id:p.id,quantity:b.onHand,note:b.reason});}
      if(path==='replenishments'||/^replenishments\/\d+\/action$/.test(path)){
        const lines=[];for(const l of b.lines||[]){const [p]=await rows('SELECT id FROM products WHERE sku=?',[l.sku]);check(p,'SKU không tồn tại',404);lines.push({product_id:p.id,quantity:l.qty});}
        const id=path.split('/')[1];return rewrite(id?(b.action==='cancel'?'DELETE':'PUT'):'POST','/api/manager/warehouse-requests'+(id?'/'+id:''),{reason:b.reason,lines});
      }
      if(path==='promotions'||/^promotions\/Store-\d+\/applicability$/.test(path)) {
        let p=b;
        if(path!=='promotions'){const id=integer(path.split('/')[1].slice(6));const [old]=await rows('SELECT * FROM promotions WHERE id=? AND store_id=?',[id,u.store_id]);check(old,'Không được sửa chương trình khác',403);p={name:old.name,code:old.code,rate:old.percent,start:old.starts_at,end:old.ends_at,minTotal:old.min_total,maxDiscount:old.max_discount,channel:old.channel,active:!!old.active,...b,id};}
        const skus=p.application==='products'?p.productIds:[],category_ids=[];
        if(p.application==='categories')for(const name of p.categories||[]){const [c]=await rows('SELECT id FROM categories WHERE name=?',[name]);check(c,'Danh mục không tồn tại');category_ids.push(c.id);}
        return rewrite('POST','/api/manager/promotions',{id:p.id,name:p.name,code:p.code,percent:p.rate,starts_at:p.start,ends_at:p.end,min_total:p.minTotal??0,max_discount:p.maxDiscount??1000000000,
          active:p.active!==false,stackable:p.stackable===true,priority_order:p.priorityOrder??0,min_age:p.minAge??null,max_age:p.maxAge??null,gender:p.gender==='any'?'':p.gender||'',occupation:p.occupation||'',school:p.school||'',member_tier:p.memberTier||'',skus,category_ids,channel:p.channel||'all'});
      }
      if(path.startsWith('promotions/'))check(false,'Chương trình doanh nghiệp chỉ được xem',403);
      next();
    }catch(error){next(error);}
  });
  route('get','/api/smw/state',async(req,res)=>res.json(await smwState(manager(req),orderList)));
  for(const suffix of ['','/pdf','/xlsx'])route('get','/api/smw/report'+suffix,async(req,res)=>{
    const u=manager(req),period=req.query.period,selected=period==='day'?req.query.date:req.query.month;
    check(['day','month','quarter','year'].includes(period)&&typeof selected==='string'&&/^20\d{2}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/.test(selected),'Kỳ báo cáo không hợp lệ');
    if(period==='day')check(/^20\d{2}-\d{2}-\d{2}$/.test(selected)&&new Date(selected+'T00:00:00Z').toISOString().slice(0,10)===selected,'Ngày không hợp lệ');
    const [start,end]=periodBounds(period,selected),state=await smwState(u,orderList),result=report(state,period,selected),month=req.query.month||start.slice(0,7);
    result.costComplete=state.orders.filter(o=>o.status==='Finished'&&o.finished&&o.finished.slice(0,10)>=start&&o.finished.slice(0,10)<end).every(o=>o.costComplete);
    if(!result.costComplete)result.profit=null;
    check(/^20\d{2}-(0[1-9]|1[0-2])$/.test(month),'Tháng KPI không hợp lệ');
    const after=new Date(month+'-01T00:00:00Z');after.setUTCMonth(after.getUTCMonth()+1);after.setUTCDate(0);
    const kpi=await commissionReport(u.store_id,month+'-01',after.toISOString().slice(0,10));
    const staff=kpi.details.map(s=>({id:String(s.id),name:s.name,manager:s.kind==='manager',actual:s.actual,target:s.target,attained:s.ratio,base:s.base,commission:s.commission,storeRevenue:result.revenue}));
    if(!suffix)return res.json({...result,staff});
    const kind=req.query.kind||'revenue';check(['revenue','inventory','staff'].includes(kind),'Loại báo cáo không hợp lệ');const r=reportRows(state,result,staff,kind);
    const buffer=suffix==='/xlsx'?reportXLSX(state,result,staff,kind,month):kind==='revenue'?await revenuePDF(state.store,result):await tablePDF(state.store,r.title,r.headers,r.rows,kind==='staff'?'Tháng '+month:'Tồn kho hiện tại');
    res.type(suffix==='/xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf').attachment('Pegasus-'+kind+'-'+start+(suffix==='/xlsx'?'.xlsx':'.pdf')).send(buffer);
  });
}
