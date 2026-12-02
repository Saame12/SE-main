import {registerSmwApi} from './backend/smw-api.js';
import {snapshotCosts} from './backend/offline-pricing.js';
import {pdf} from './backend/report-pdf.js';
import {priceOnlineOrder} from './backend/online-pricing.js';
import {catalogPromotions} from './backend/promotions.js';
import {registerReturns} from './backend/returns.js';
import {changeReservation,releaseExpiredReservations,reservationMinutes} from './backend/reservations.js';
import express from 'express';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pool,rows,tx} from './backend/db.js';
import {hash,verify,check,integer,canTransition,tier,nextTier} from './backend/domain.js';
import {migrate} from './backend/migrations.js';
import {registerWarehouseRequests} from './backend/warehouse-requests.js';
import {registerAcademicApi,ensureManagerProfiles} from './backend/academic-api.js';
import {canCancelOrder} from './backend/rules.js';
import {recognizeCommission,commissionReport} from './backend/commissions.js';
const app=express(),root=path.dirname(fileURLToPath(import.meta.url));
app.disable('x-powered-by');app.use(express.json({limit:'100kb'}));
app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');if(req.method!=='GET'&&req.headers.origin){try{check(new URL(req.headers.origin).host===req.headers.host,'Origin không hợp lệ',403);}catch(e){return res.status(403).json({error:'Origin không hợp lệ'});}}next();});
const route=(method,url,fn)=>app[method](url,(req,res,next)=>Promise.resolve(fn(req,res)).catch(next));
app.use('/api',async(req,res,next)=>{
  try{
    res.setHeader('Cache-Control','no-store');
    const cookies=Object.fromEntries((req.headers.cookie||'').split(';').map(s=>s.trim().split('=')));
    const scope=req.headers['x-session-scope']||(req.originalUrl.startsWith('/api/smw/')?'manager':undefined);
    check(scope===undefined||['customer','manager','employee'].includes(scope),'Phạm vi đăng nhập không hợp lệ');
    req.sessionScope=scope;
    req.sessionCookie=scope?'v0sid_'+scope:(cookies.v0sid_customer?'v0sid_customer':cookies.v0sid_manager?'v0sid_manager':cookies.v0sid_employee?'v0sid_employee':'v0sid');
    req.sessionToken=cookies[req.sessionCookie]||cookies.v0sid;
    if(!cookies[req.sessionCookie]&&cookies.v0sid)req.sessionCookie='v0sid';
    req.user=req.sessionToken?(await rows('SELECT u.id,u.name,u.email,u.phone,u.role,u.store_id,u.staff_id,u.address,u.dob,u.gender,u.occupation,u.school FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>NOW()',[req.sessionToken]))[0]:null;
    if(req.user?.role==='employee'&&!(await rows("SELECT id FROM staff WHERE id=? AND store_id=? AND active=1 AND kind='sales'",[req.user.staff_id,req.user.store_id])).length)req.user=null;
    // Legacy shared cookies are accepted only for their actual role.
    if(scope&&req.user?.role!==scope)req.user=null;
    next();
  }catch(e){next(e);}
});
const auth=req=>{check(req.user,'Vui lòng đăng nhập',401);return req.user;};
const manager=req=>{const u=auth(req);check(u.role==='manager'&&u.store_id,'Tài khoản cần được phân công cửa hàng',403);return u;};
const text=(v,max=255)=>{check(typeof v==='string'&&v.trim().length>0&&v.trim().length<=max,'Thông tin bắt buộc bị thiếu hoặc quá dài');return v.trim();};
const phone=v=>{v=text(v,20);check(/^[+0-9 ()-]{9,20}$/.test(v),'Số điện thoại không hợp lệ');return v;};
async function session(res,user){const token=randomBytes(32).toString('hex');await rows('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,NOW()+INTERVAL 7 DAY)',[token,user.id]);res.cookie('v0sid_'+user.role,token,{httpOnly:true,sameSite:'lax',maxAge:604800000,secure:process.env.NODE_ENV==='production'});}
registerSmwApi({app,route,manager,orderList,history});
route('get','/api/health',async(req,res)=>{await rows('SELECT 1');res.json({ok:true,database:'mysql'});});
const attempts=new Map();
route('post','/api/auth/login',async(req,res)=>{const key=req.ip,now=Date.now(),old=attempts.get(key);const entry=old&&old.until>now?old:{count:0,until:now+60000};attempts.set(key,entry);check(++entry.count<=15,'Thử lại sau một phút',429);const email=text(req.body.email,160).toLowerCase(),password=text(req.body.password,128);const u=(await rows('SELECT * FROM users WHERE email=?',[email]))[0];check(u&&verify(password,u.password_hash),'Email hoặc mật khẩu không đúng',401);check(!req.sessionScope||u.role===req.sessionScope,req.sessionScope==='manager'?'Hãy dùng tài khoản quản lý tại trang quản lý':'Hãy dùng tài khoản khách hàng tại trang mua hàng',403);if(u.role==='employee')check((await rows("SELECT id FROM staff WHERE id=? AND store_id=? AND active=1 AND kind='sales'",[u.staff_id,u.store_id])).length,'Tài khoản nhân viên đã ngừng hoạt động',403);await session(res,u);delete u.password_hash;res.json(u);});
route('post','/api/auth/register',async(req,res)=>{const b=req.body;const email=text(b.email,160).toLowerCase();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Email không hợp lệ');const password=text(b.password,128);check(password.length>=8,'Mật khẩu tối thiểu 8 ký tự');const r=await rows("INSERT INTO users(email,password_hash,name,phone,role) VALUES(?,?,?,?,'customer')",[email,hash(password),text(b.name,120),phone(b.phone)]);await session(res,{id:r.insertId,role:'customer'});res.status(201).json({id:r.insertId});});
route('post','/api/auth/logout',async(req,res)=>{if(req.user){await rows('DELETE FROM sessions WHERE token=?',[req.sessionToken]);res.clearCookie(req.sessionCookie);}if(req.sessionScope)res.clearCookie('v0sid_'+req.sessionScope);res.json({ok:true});});
route('get','/api/me',async(req,res)=>{if(!req.user)return res.json(null);const [{spend}]=await rows("SELECT COALESCE(SUM(total-refund_total),0) spend FROM orders WHERE user_id=? AND status='completed'",[req.user.id]);res.json({...req.user,spend,tier:tier(spend),next_tier:nextTier(spend)});});
route('get','/api/catalog',async(req,res)=>{const store=integer(req.query.store||1);const products=await rows('SELECT p.*,c.name category,b.name brand,i.quantity-i.reserved-i.blocked AS quantity,i.quantity AS on_hand,i.reserved,i.blocked,i.minimum FROM products p JOIN categories c ON c.id=p.category_id JOIN brands b ON b.id=p.brand_id JOIN inventory i ON i.product_id=p.id AND i.store_id=? WHERE p.active=1 ORDER BY p.id',[store]);res.json({products,stores:await rows('SELECT * FROM stores'),categories:await rows('SELECT * FROM categories'),brands:await rows('SELECT * FROM brands'),promotions:await catalogPromotions(store),paymentMethods:['cash','bank_transfer','card']});});
async function history(db,order,user,status,note){await rows('INSERT INTO order_history(order_id,actor_id,status,note) VALUES(?,?,?,?)',[order,user,status,note],db);}
route('post','/api/orders/quote',async(req,res)=>{
 const u=auth(req);check(u.role==='customer','Cần đăng nhập tài khoản khách hàng',403);
 const store=integer(req.body.store_id);
 const quote=await tx(db=>priceOnlineOrder(db,u,store,req.body));
 const promotions=quote.snapshot.applied.map(({code,amount})=>({code,amount}));
 res.json({subtotal:quote.subtotal,discount:quote.discount,total:quote.total,promotions});
});
route('post','/api/orders',async(req,res)=>{const u=auth(req);check(u.role==='customer','Dùng tài khoản khách hàng để đặt hàng',403);const b=req.body,store=integer(b.store_id);check(b.expected_customer_id===undefined||Number(b.expected_customer_id)===u.id,'Tài khoản khách hàng đã thay đổi. Vui lòng mở lại bước đặt hàng.',409);check(['pickup','delivery'].includes(b.fulfillment),'Hình thức nhận không hợp lệ');check(['cash','bank_transfer','card'].includes(b.payment_method),'Thanh toán không khả dụng');const customer=text(b.customer_name,120),tel=phone(b.phone),address=b.fulfillment==='delivery'?text(b.address):'';const result=await tx(async db=>{
  const [branch]=await rows('SELECT id FROM stores WHERE id=? FOR SHARE',[store],db);
  check(branch,'Cửa hàng không tồn tại',404);
  const {lines,subtotal,discount,total,code:promoCode,snapshot}=await priceOnlineOrder(db,u,store,b,{lockStock:true});
  check(b.expected_total===undefined||Number(b.expected_total)===total,'Tổng tiền đã thay đổi. Hãy tải lại báo giá trước khi đặt hàng.',409);
const code='DH-'+randomBytes(6).toString('hex').toUpperCase();const r=await rows('INSERT INTO orders(code,user_id,store_id,customer_name,phone,address,fulfillment,payment_method,subtotal,discount,total,promo_code,stock_state,reserved_until,promotion_snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,TIMESTAMPADD(MINUTE,?,NOW()),?)',[code,u.id,store,customer,tel,address,b.fulfillment,b.payment_method,subtotal,discount,subtotal-discount,promoCode,'reserved',reservationMinutes,JSON.stringify(snapshot)],db);for(const l of lines){await rows('INSERT INTO order_items(order_id,product_id,name,quantity,price,sku_snapshot) VALUES(?,?,?,?,?,?)',[r.insertId,l.id,l.name,l.qty,l.price,l.sku],db);await rows('UPDATE inventory SET reserved=reserved+? WHERE store_id=? AND product_id=?',[l.qty,store,l.id],db);await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',[store,l.id,u.id,0,'Giữ '+l.qty+' sản phẩm cho '+code],db);}await history(db,r.insertId,u.id,'pending','Khách đặt đơn; đã giữ tồn kho');return {id:r.insertId,code,total:subtotal-discount};});res.status(201).json(result);});
async function orderList(u){const list=await rows(`SELECT o.*,s.name store_name,s.address store_address,f.name staff_name FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN staff f ON f.id=o.staff_id WHERE ${u.role==='manager'?'o.store_id':'o.user_id'}=? ORDER BY o.id DESC`,[u.role==='manager'?u.store_id:u.id]);for(const o of list){o.items=await rows('SELECT * FROM order_items WHERE order_id=?',[o.id]);o.history=await rows('SELECT h.*,u.name actor FROM order_history h JOIN users u ON u.id=h.actor_id WHERE order_id=? ORDER BY h.id',[o.id]);o.requests=await rows('SELECT * FROM service_requests WHERE order_id=?',[o.id]);o.return_cases=await rows('SELECT id,status,reason,decision_note,refund_total,completed_at,replacement_product_id,replacement_quantity,replacement_price,replacement_order_id FROM return_cases WHERE order_id=? ORDER BY id',[o.id]);for(const r of o.return_cases)r.lines=await rows('SELECT l.*,i.name FROM return_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.case_id=? ORDER BY i.id',[r.id]);}return list;}
route('get','/api/orders',async(req,res)=>res.json(await orderList(auth(req))));
async function restoreOrderInventory(db,order,actorId){
 if(order.stock_state) return changeReservation(db,order,'released',actorId);
 const lines=await rows('SELECT * FROM order_items WHERE order_id=? ORDER BY product_id',[order.id],db);
 for(const line of lines){
  await rows('UPDATE inventory SET quantity=quantity+? WHERE store_id=? AND product_id=?',[line.quantity,order.store_id,line.product_id],db);
  await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',[order.store_id,line.product_id,actorId,line.quantity,'Hoàn tồn '+order.code],db);
 }
}
route('post','/api/orders/:id/requests',async(req,res)=>{
 const u=auth(req),id=integer(req.params.id),type=req.body.type,reason=text(req.body.reason);
 check(type==='cancel','Vui lòng mang hàng tới cửa hàng xử lý đơn để tiếp nhận trả hàng');
 const result=await tx(async db=>{
  const order=(await rows('SELECT * FROM orders WHERE id=? AND user_id=? FOR UPDATE',[id,u.id],db))[0];
  check(order&&u.role==='customer','Không tìm thấy đơn',404);
  check(type==='cancel'?canCancelOrder(order):order.status==='completed',type==='cancel'?'Chỉ yêu cầu hủy trước Hoàn tất; COD phải chưa ghi nhận thanh toán':'Đơn không đủ điều kiện trả hàng',409);
  await rows("INSERT INTO service_requests(order_id,type,reason,status,note) VALUES(?,?,?,'pending','')",[id,type,reason],db);
  await history(db,id,u.id,order.status,type==='cancel'?'Khách yêu cầu hủy':'Khách yêu cầu trả hàng');
  return {ok:true,status:order.status,request_status:'pending'};
 });
 res.status(201).json(result);
});
route('get','/api/manager/data',async(req,res)=>{const u=manager(req);const staff=await rows('SELECT * FROM staff WHERE store_id=?',[u.store_id]);const inventory=await rows('SELECT i.quantity-i.reserved-i.blocked AS quantity,i.quantity AS on_hand,i.reserved,i.blocked,i.product_id,i.minimum,p.name,p.sku FROM inventory i JOIN products p ON p.id=i.product_id WHERE i.store_id=?',[u.store_id]);const promotions=await rows('SELECT * FROM promotions WHERE store_id=? OR store_id IS NULL',[u.store_id]);const replenishments=await rows('SELECT r.*,p.name FROM replenishments r JOIN products p ON p.id=r.product_id WHERE store_id=? ORDER BY r.id DESC',[u.store_id]);const movements=await rows('SELECT m.*,p.name,u.name actor FROM inventory_movements m JOIN products p ON p.id=m.product_id JOIN users u ON u.id=m.actor_id WHERE m.store_id=? ORDER BY m.id DESC LIMIT 100',[u.store_id]);res.json({store:(await rows('SELECT * FROM stores WHERE id=?',[u.store_id]))[0],staff,inventory,promotions,replenishments,movements});});
route('patch','/api/manager/orders/:id',async(req,res)=>{const u=manager(req),id=integer(req.params.id),b=req.body;await tx(async db=>{const o=(await rows('SELECT * FROM orders WHERE id=? AND store_id=? FOR UPDATE',[id,u.store_id],db))[0];check(o,'Không tìm thấy đơn',404);check(!['cancelled','returned','completed'].includes(o.status),'Đơn đã kết thúc, chỉ được xem chi tiết',409);check(o.status!=='cancelling','Cửa hàng đã chấp nhận hủy. Mọi thao tác bán hàng bị khóa, chỉ được Hoàn tất hủy.',409);if(b.staff_id!==undefined){const staff=(await rows("SELECT * FROM staff WHERE id=? AND store_id=? AND active=1 AND kind IN ('sales','manager')",[integer(b.staff_id),u.store_id],db))[0];check(staff,'Nhân viên không thuộc cửa hàng hoặc đã nghỉ');await rows('UPDATE orders SET staff_id=?,commission_rate=? WHERE id=?',[staff.id,5,id],db);await history(db,id,u.id,o.status,'Phân công: '+staff.name);}
if(b.payment_status){check(o.payment_method==='cash','Khách hàng phải xác nhận thanh toán trả trước',409);check(o.status==='received','COD chỉ ghi nhận thu tiền sau bước Đã nhận hàng',409);check(b.payment_status==='paid'&&o.payment_status==='unpaid','Trạng thái thanh toán không hợp lệ');await rows("UPDATE orders SET payment_status='paid' WHERE id=?",[id],db);await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',[id,u.id,o.payment_method,'success',o.total,'MANAGER-SIM-'+randomBytes(8).toString('hex')],db);if(o.payment_method==='cash'){await rows("UPDATE service_requests SET status='rejected',note='COD đã thu tiền; không còn đủ điều kiện hủy' WHERE order_id=? AND type='cancel' AND status='pending'",[id],db);}await history(db,id,u.id,o.status,'Quản lý xác nhận đã thu tiền (quy trình mô phỏng)');}
if(b.status){check((o.channel==='offline'&&o.status==='confirmed'&&b.status==='received')||canTransition(o.status,b.status,o.fulfillment),'Chuyển trạng thái không hợp lệ');if(b.status==='confirmed')check(o.payment_method==='cash'||o.payment_status==='paid'||b.payment_status==='paid','Thanh toán trả trước phải thành công trước khi cửa hàng xác nhận',409);const cancel=(await rows("SELECT id FROM service_requests WHERE order_id=? AND type='cancel' AND status='pending' FOR UPDATE",[id],db))[0];if(cancel){const note='Quản lý tiếp tục xử lý đơn, không chấp nhận yêu cầu hủy';await rows("UPDATE service_requests SET status='rejected',note=? WHERE id=?",[note,cancel.id],db);await history(db,id,u.id,o.status,note);}check(o.staff_id||b.staff_id,'Cần phân công nhân viên trước');if(b.status==='completed')check(o.payment_status==='paid'||b.payment_status==='paid','Phải xác nhận đã thanh toán trước khi hoàn tất');if(b.status==='confirmed' && o.stock_state){check(o.stock_state==='reserved','Đơn không còn giữ tồn kho',409);await changeReservation(db,o,'deducted',u.id);await snapshotCosts(db,id);}await rows('UPDATE orders SET status=? WHERE id=?',[b.status,id],db);if(b.status==='completed')await recognizeCommission(db,id);await history(db,id,u.id,b.status,'Cập nhật trạng thái');}});res.json({ok:true});});
route('post','/api/manager/orders/:id/accept-cancel',async(req,res)=>{
 const u=manager(req),id=integer(req.params.id);
 await tx(async db=>{
  const o=(await rows('SELECT * FROM orders WHERE id=? AND store_id=? FOR UPDATE',[id,u.store_id],db))[0];
  check(o,'Không tìm thấy đơn',404);
  check(canCancelOrder(o),'Đơn không còn đủ điều kiện hủy theo thanh toán/trạng thái',409);
  const r=(await rows("SELECT * FROM service_requests WHERE order_id=? AND type='cancel' AND status='pending' FOR UPDATE",[id],db))[0];
  check(r,'Không có yêu cầu hủy đang chờ duyệt',409);
  await rows("UPDATE orders SET status='cancelling' WHERE id=?",[id],db);
  await rows('UPDATE service_requests SET note=? WHERE id=?',['Cửa hàng đã chấp nhận hủy, chờ hoàn tất hủy',r.id],db);
  await history(db,id,u.id,'cancelling','Quản lý chấp nhận hủy; khóa toàn bộ thao tác bán hàng, chờ hoàn tất hủy');
 });res.json({ok:true,status:'cancelling'});
});
route('post','/api/manager/requests/:id/resolve',async(req,res)=>{const u=manager(req),id=integer(req.params.id),b=req.body;check(['approved','rejected'].includes(b.decision),'Quyết định không hợp lệ');await tx(async db=>{const hint=(await rows('SELECT order_id FROM service_requests WHERE id=?',[id],db))[0];check(hint,'Không tìm thấy yêu cầu',404);const o=(await rows('SELECT * FROM orders WHERE id=? AND store_id=? FOR UPDATE',[hint.order_id,u.store_id],db))[0];check(o,'Không tìm thấy yêu cầu',404);const r=(await rows('SELECT * FROM service_requests WHERE id=? FOR UPDATE',[id],db))[0];check(r.status==='pending','Yêu cầu đã được xử lý',409);check(!(r.type==='cancel'&&o.status==='cancelling'&&b.decision==='rejected'),'Đã chấp nhận hủy, không thể tiếp tục xử lý đơn',409);let status=o.status;if(b.decision==='approved'){if(r.type==='return'){const [existing]=await rows("SELECT id FROM return_cases WHERE order_id=? AND status<>'rejected' LIMIT 1",[o.id],db);check(!existing,'Đơn đã có hồ sơ trả hàng',409);}check(r.type==='cancel'?o.status==='cancelling':o.status==='completed',r.type==='cancel'?'Cần Chấp nhận hủy trước khi Hoàn tất hủy':'Đơn không còn đủ điều kiện',409);status=r.type==='cancel'?'cancelled':'returned';await restoreOrderInventory(db,o,u.id);if(o.payment_status==='paid')await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',[o.id,u.id,o.payment_method,'refund',o.total,'REFUND-'+randomBytes(8).toString('hex')],db);await rows("UPDATE orders SET status=?,payment_status=IF(payment_status='paid','refunded',payment_status) WHERE id=?",[status,o.id],db);}await rows('UPDATE service_requests SET status=?,note=? WHERE id=?',[b.decision,text(b.note),id],db);await history(db,o.id,u.id,status,`${r.type==='cancel'?'Hủy':'Trả hàng'}: ${b.decision} — ${b.note}`);});res.json({ok:true});});
route('post','/api/manager/inventory',async(req,res)=>{const u=manager(req),b=req.body,product=integer(b.product_id),qty=integer(b.quantity,0,100000),note=text(b.note);await tx(async db=>{const i=(await rows('SELECT * FROM inventory WHERE store_id=? AND product_id=? FOR UPDATE',[u.store_id,product],db))[0];check(i,'Không tìm thấy tồn kho',404);check(qty>=i.reserved+i.blocked,'Tồn thực tế thấp hơn tồn đang giữ hoặc bị khóa',409);const delta=qty-i.quantity;await rows('UPDATE inventory SET quantity=? WHERE store_id=? AND product_id=?',[qty,u.store_id,product],db);await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',[u.store_id,product,u.id,delta,note],db);});res.json({ok:true});});
route('post','/api/manager/staff',async(req,res)=>{
 const u=manager(req),b=req.body,kind=b.kind||'sales',target=integer(b.monthly_target||10,1,1000000);
 check(['sales','manager','warehouse'].includes(kind),'Loại nhân viên không hợp lệ');
 const values=[text(b.name,120),text(b.email,160),phone(b.phone),text(b.position,80),5,b.active===false?0:1,kind,target];
 check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email),'Email không hợp lệ');
 if(b.id){const r=await rows('UPDATE staff SET name=?,email=?,phone=?,position=?,commission_rate=?,active=?,kind=?,monthly_target=? WHERE id=? AND store_id=?',[...values,integer(b.id),u.store_id]);check(r.affectedRows,'Không tìm thấy nhân viên',404);}
 else await rows('INSERT INTO staff(name,email,phone,position,commission_rate,active,kind,monthly_target,store_id) VALUES(?,?,?,?,?,?,?,?,?)',[...values,u.store_id]);res.json({ok:true});
});
route('post','/api/manager/promotions',async(req,res)=>{
 const u=manager(req),b=req.body,percent=integer(b.percent,1,100),min=integer(b.min_total,0,1000000000),max=integer(b.max_discount,1,1000000000);
 const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 check(validDate(b.starts_at)&&validDate(b.ends_at)&&b.ends_at>=b.starts_at,'Ngày khuyến mãi không hợp lệ');
 const minAge=b.min_age===''||b.min_age==null?null:integer(b.min_age,0,120),maxAge=b.max_age===''||b.max_age==null?null:integer(b.max_age,0,120);
 check(minAge===null||maxAge===null||minAge<=maxAge,'Khoảng tuổi không hợp lệ');
 const gender=b.gender||'',occupation=String(b.occupation||'').trim().slice(0,80),channel=b.channel||'all';
 check(['','male','female','other'].includes(gender)&&['all','online','offline'].includes(channel),'Điều kiện khuyến mãi không hợp lệ');
 const code=text(b.code,40).toUpperCase();
 check(!(await rows('SELECT id FROM bm_campaigns WHERE code=?',[code])).length,'Mã đã dùng cho chương trình doanh nghiệp',409);
 const skus=b.skus||[],categories=b.category_ids||[];
 check(Array.isArray(skus)&&skus.length<=100&&skus.every(x=>typeof x==='string'&&x.length<=40)&&Array.isArray(categories)&&categories.every(x=>Number.isSafeInteger(x)),'Phạm vi sản phẩm không hợp lệ');
 for(const sku of skus)check((await rows('SELECT id FROM products WHERE sku=?',[sku])).length,'SKU không tồn tại');
 for(const id of categories)check((await rows('SELECT id FROM categories WHERE id=?',[id])).length,'Danh mục không tồn tại');
 const school=String(b.school||'').trim().slice(0,160),memberTier=b.member_tier||'';
 check(['','Silver','Gold','Platinum','Diamond'].includes(memberTier),'Hạng thành viên không hợp lệ');
 const values=[code,text(b.name,160),percent,min,max,b.starts_at,b.ends_at,b.active===false?0:1,minAge,maxAge,gender,occupation,channel,b.stackable===true,integer(b.priority_order||0,0,1000000),JSON.stringify(skus),JSON.stringify(categories),school,memberTier];
 if(b.id){const result=await rows('UPDATE promotions SET code=?,name=?,percent=?,min_total=?,max_discount=?,starts_at=?,ends_at=?,active=?,min_age=?,max_age=?,gender=?,occupation=?,channel=?,stackable=?,priority_order=?,skus=?,category_ids=?,school=?,member_tier=?,auto_apply=1 WHERE id=? AND store_id=?',[...values,integer(b.id),u.store_id]);check(result.affectedRows,'Không được sửa khuyến mãi công ty/cửa hàng khác',403);}
 else await rows('INSERT INTO promotions(code,name,percent,min_total,max_discount,starts_at,ends_at,active,min_age,max_age,gender,occupation,channel,stackable,priority_order,skus,category_ids,school,member_tier,store_id,auto_apply) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)',[...values,u.store_id]);res.json({ok:true});
});
async function managerReport(req,res){
 const u=manager(req),from=req.query.from||'2000-01-01',to=req.query.to||'2099-12-31';
 check(/^\d{4}-\d{2}-\d{2}$/.test(from)&&/^\d{4}-\d{2}-\d{2}$/.test(to)&&from<=to,'Khoảng ngày không hợp lệ');
 const summary=(await rows("SELECT COUNT(*) orders_count,SUM(status='pending') pending_count,SUM(status='returned') returned_count FROM orders WHERE store_id=? AND created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY)",[u.store_id,from,to]))[0];
 const sales=(await rows("SELECT COALESCE(SUM(total-refund_total),0) revenue,COALESCE(SUM(IF(channel='online',total-refund_total,0)),0) online_revenue,COALESCE(SUM(IF(channel='offline',total-refund_total,0)),0) offline_revenue FROM orders WHERE store_id=? AND status='completed' AND completed_at>=? AND completed_at<DATE_ADD(?,INTERVAL 1 DAY)",[u.store_id,from,to]))[0];
 const daily=await rows("SELECT DATE_FORMAT(completed_at,'%Y-%m-%d') day,SUM(total-refund_total) revenue FROM orders WHERE store_id=? AND status='completed' AND completed_at>=? AND completed_at<DATE_ADD(?,INTERVAL 1 DAY) GROUP BY day ORDER BY day",[u.store_id,from,to]);
 const commissions=await commissionReport(u.store_id,from,to);
 const result={summary:{...summary,...sales},...commissions,daily};
 if(!req.path.endsWith('/pdf')) return res.json(result);
 const [store]=await rows('SELECT name FROM stores WHERE id=?',[u.store_id]);
 const sections=[['Tổng hợp',[[store.name,from,to],['Doanh thu thuần','Online','Tại quầy'],[sales.revenue,sales.online_revenue,sales.offline_revenue]]],['Doanh thu theo ngày',[['Ngày','Doanh thu'],...daily.map(d=>[d.day,d.revenue])]],['KPI và hoa hồng',[['Kỳ','Nhân viên','Doanh số cá nhân','Mục tiêu','Hoa hồng'],...commissions.details.map(d=>[d.period,d.name,d.actual,d.target,d.commission])]]];
 res.type('pdf').attachment('Pegasus-SMW.pdf').send(await pdf('PEGASUS · BÁO CÁO CỬA HÀNG',sections));
}
route('get','/api/manager/reports',managerReport);
route('get','/api/manager/reports/pdf',managerReport);
registerReturns({route,manager,history,text});
registerWarehouseRequests({route,manager,integer});
registerAcademicApi({route,auth,manager,text,phone,history,orderList});
app.get(['/smw','/smw/','/smw/index.html'],(req,res)=>res.sendFile(path.resolve(root,'../SMW/index.html')));
for(const file of ['app.js','style.css'])app.get('/smw/'+file,(req,res)=>res.sendFile(path.resolve(root,'../SMW',file)));
app.get('/sma',(req,res)=>res.redirect('/employee.html'));
app.get('/portal',(req,res)=>res.type('html').send('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Pegasus</title><style>body{font-family:system-ui;margin:60px;line-height:2}a{display:block}</style><h1>Pegasus — Hệ thống chung</h1><a href="/">BEW — Khách hàng</a><a href="/employee.html">SMA — Bán hàng tại quầy</a><a href="/smw/">SMW — Quản lý cửa hàng</a><p>Ba giao diện sử dụng chung MySQL, tồn kho và đơn hàng.</p></html>'));
app.get([
  '/', '/index.html', '/index3.html', '/tim-kiem', '/san-pham/:id',
  '/gio-hang', '/thanh-toan', '/thanh-toan/:code', '/dat-hang/:code',
  '/tra-cuu', '/don-hang/:code', '/uu-dai', '/dang-nhap', '/dang-ky',
  '/tai-khoan', '/tai-khoan/mat-khau', '/tai-khoan/don-hang'
], (req, res) => res.sendFile(path.join(root, 'index.html')));
app.get('/manager.html',(req,res)=>res.redirect('/smw/'));
for (const file of ['storefront.css','style3.css','storefront-theme.js','client.js','selling-app.js','manager.html','admin.css','manager-app.js','warehouse-requests-ui.js','returns-ui.js','live.css','employee.html','employee-app.js']) {
  app.get('/'+file,(req,res)=>res.sendFile(path.join(root,file)));
}
app.use('/IMG',express.static(path.join(root,'IMG')));
app.use('/api',(req,res)=>res.status(404).json({error:'API không tồn tại'}));
app.use((e,req,res,next)=>{if(!e.status&&e.code!=='ER_DUP_ENTRY')console.error(e.code||e.message);res.status(e.status|| (e.code==='ER_DUP_ENTRY'?409:500)).json({error:e.status?e.message:e.code==='ER_DUP_ENTRY'?'Dữ liệu đã tồn tại hoặc yêu cầu đã được gửi':'Không thể xử lý. Kiểm tra MySQL và nhật ký máy chủ.'});});
await migrate();await ensureManagerProfiles();
await releaseExpiredReservations();
setInterval(()=>releaseExpiredReservations().catch(error=>console.error('Giải phóng tồn:',error.message)),30000).unref();
const port=Number(process.env.PORT)||4318;
const host=process.env.HOST||'127.0.0.1';
const server=app.listen(port,host,()=>console.log(`Pegasus: http://${host}:${port}`));
server.on('error',async error=>{
  if(error.code==='EADDRINUSE'){
    console.error(`Cổng ${port} đang được sử dụng. Nếu dự án đã chạy, mở http://localhost:${port}. Để chạy lại trong terminal này, dừng phiên cũ bằng Ctrl+C rồi chạy npm start.`);
  }else{
    console.error('Không thể khởi động máy chủ:',error.message);
  }
  await pool.end();
  process.exitCode=1;
});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await pool.end();process.exit();}));
