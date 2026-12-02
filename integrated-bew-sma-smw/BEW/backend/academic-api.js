import {priceOfflineOrder,snapshotCosts} from './offline-pricing.js';
import {calculateDiscount} from './promotions.js';
import {changeReservation} from './reservations.js';
import {randomBytes} from 'node:crypto';
import {rows,tx,pool} from './db.js';
import {hash,verify,check,integer} from './domain.js';
import {validPeriod} from './rules.js';
import {commissionReport} from './commissions.js';

export async function ensureManagerProfiles(db=pool){
 const managers=await rows("SELECT * FROM users WHERE role='manager' AND staff_id IS NULL",[],db);
 for(const u of managers){
  const result=await rows("INSERT INTO staff(store_id,name,email,phone,position,kind,monthly_target,kpi_basis,commission_rate) VALUES(?,?,?,?,'Quản lý cửa hàng','manager',100000000,'personal_revenue',5)",[u.store_id,u.name,u.email,u.phone],db);
  await rows('UPDATE users SET staff_id=? WHERE id=?',[result.insertId,u.id],db);
 }

}
export function registerAcademicApi({route,auth,manager,text,phone,history,orderList}){
 const employee=req=>{const u=auth(req);check(u.role==='employee','Chỉ nhân viên cửa hàng được phép',403);return u;};
 const customer=req=>{const u=auth(req);check(u.role==='customer','Chỉ khách hàng được phép',403);return u;};
 const profileInput=b=>{
  const dob=b.dob?text(b.dob,10):null;
  if(dob){const d=new Date(dob);check(/^\d{4}-\d{2}-\d{2}$/.test(dob)&&!Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===dob&&dob>='1900-01-01'&&d<=new Date(),'Ngày sinh không hợp lệ');}
  const gender=b.gender||'';check(['','male','female','other'].includes(gender),'Giới tính không hợp lệ');
  return {dob,gender,school:typeof b.school==='string'?b.school.trim().slice(0,160):'',occupation:typeof b.occupation==='string'?b.occupation.trim().slice(0,80):'',address:typeof b.address==='string'?b.address.trim().slice(0,255):''};
 };
 route('put','/api/me',async(req,res)=>{
  const u=customer(req),b=req.body,p=profileInput(b),email=text(b.email,160).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Email không hợp lệ');
  await rows('UPDATE users SET name=?,email=?,phone=?,address=?,dob=?,gender=?,occupation=?,school=? WHERE id=?',[text(b.name,120),email,phone(b.phone),p.address,p.dob,p.gender,p.occupation,p.school,u.id]);res.json({ok:true});
 });
 route('post','/api/me/password',async(req,res)=>{
  const u=customer(req),b=req.body,newPassword=text(b.new_password,128);check(newPassword.length>=8,'Mật khẩu tối thiểu 8 ký tự');
  await tx(async db=>{
   const [record]=await rows('SELECT password_hash FROM users WHERE id=? FOR UPDATE',[u.id],db);
   check(typeof b.current_password==='string'&&verify(b.current_password,record.password_hash),'Mật khẩu hiện tại không đúng',400);
   await rows('UPDATE users SET password_hash=? WHERE id=?',[hash(newPassword),u.id],db);
   await rows('DELETE FROM sessions WHERE user_id=? AND token<>?',[u.id,req.sessionToken],db);
  });res.json({ok:true});
 });
 route('post','/api/orders/:id/pay-simulate',async(req,res)=>{
  const u=customer(req),id=integer(req.params.id),outcome=req.body.outcome;check(['success','failure'].includes(outcome),'Kết quả mô phỏng không hợp lệ');
  const result=await tx(async db=>{
   const [o]=await rows('SELECT * FROM orders WHERE id=? AND user_id=? FOR UPDATE',[id,u.id],db);
   check(o,'Không tìm thấy đơn',404);check(o.payment_method!=='cash','COD không dùng mô phỏng trả trước');check(o.status==='pending'&&['unpaid','failed'].includes(o.payment_status),'Đơn không còn chờ thanh toán',409);
   if(o.stock_state)await changeReservation(db,o,outcome==='success'?'reserved':'released');
   const reference='SIM-'+randomBytes(10).toString('hex');
   await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',[id,u.id,o.payment_method,outcome,o.total,reference],db);
   const paymentStatus=outcome==='success'?'paid':'failed';
   await rows('UPDATE orders SET payment_status=? WHERE id=?',[paymentStatus,id],db);
   await history(db,id,u.id,o.status,outcome==='success'?'Thanh toán mô phỏng thành công (không thu tiền thật)':'Thanh toán mô phỏng thất bại, chưa thu tiền');
   return {ok:true,reference,payment_status:paymentStatus};
  });res.json(result);
 });
 route('post','/api/manager/staff/:id/target',async(req,res)=>{
  const u=manager(req),id=integer(req.params.id),b=req.body,period=validPeriod(b.period),target=integer(b.target,1,99999999999999);
  const [s]=await rows('SELECT * FROM staff WHERE id=? AND store_id=?',[id,u.store_id]);check(s,'Không tìm thấy nhân viên',404);
  await rows('INSERT INTO bm_targets(staff_id,period,amount) VALUES(?,?,?) ON DUPLICATE KEY UPDATE amount=VALUES(amount)',[id,period,target]);res.json({ok:true});
 });
 route('post','/api/manager/staff/:id/account',async(req,res)=>{
  const u=manager(req),id=integer(req.params.id),b=req.body;
  const [s]=await rows('SELECT * FROM staff WHERE id=? AND store_id=? AND active=1',[id,u.store_id]);check(s&&s.kind==='sales','Chỉ cấp tài khoản bán hàng cho nhân viên bán hàng đang làm việc',404);
  const existing=await rows('SELECT id FROM users WHERE staff_id=?',[id]);check(!existing.length,'Nhân viên đã có tài khoản',409);
  const email=text(b.email,160).toLowerCase(),password=text(b.password,128);check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Email không hợp lệ');check(password.length>=8,'Mật khẩu tối thiểu 8 ký tự');
  await rows("INSERT INTO users(email,password_hash,name,phone,role,store_id,staff_id) VALUES(?,?,?,?,'employee',?,?)",[email,hash(password),s.name,s.phone,u.store_id,id]);res.status(201).json({ok:true});
 });
 route('get','/api/employee/data',async(req,res)=>{
  const u=employee(req),period=new Date().toLocaleDateString('en-CA').slice(0,7)+'-01';
  const now=new Date(),end=new Date(now.getFullYear(),now.getMonth()+1,0).toLocaleDateString('en-CA');const report=await commissionReport(u.store_id,period,end);
  const [person]=await rows('SELECT * FROM staff WHERE id=? AND store_id=?',[u.staff_id,u.store_id]);
  const assigned=(await orderList({...u,role:'manager'})).filter(o=>o.staff_id===u.staff_id);
  res.json({staff:person,orders:assigned,commission:report.details.filter(s=>s.id===u.staff_id),store:(await rows('SELECT * FROM stores WHERE id=?',[u.store_id]))[0]});
 });
 route('post','/api/employee/orders/quote',async(req,res)=>{
  const u=employee(req),b=req.body,profile={...profileInput(b),tier:b.member_tier||''};
  const quote=await tx(db=>priceOfflineOrder(db,u,b,profile));
  res.json({subtotal:quote.subtotal,discount:quote.discount,total:quote.total,promotions:quote.snapshot.applied.map(p=>({code:p.code,amount:p.amount}))});
 });
 route('post','/api/employee/orders',async(req,res)=>{
  const u=employee(req),b=req.body,items=b.items;
  check(Array.isArray(items)&&items.length>0&&items.length<=30,'Danh sách hàng không hợp lệ');check(['cash','card','bank_transfer'].includes(b.payment_method),'Thanh toán không khả dụng');
  const name=text(b.customer_name,120),tel=phone(b.phone),profile={...profileInput(b),tier:['Silver','Gold','Platinum','Diamond'].includes(b.member_tier)?b.member_tier:''};
  const result=await tx(async db=>{
   const {lines,subtotal,discount,total,code:promoCode,snapshot}=await priceOfflineOrder(db,u,b,profile,{lock:true});
   check(b.expected_total===undefined||Number(b.expected_total)===total,'Giá đã thay đổi. Hãy tải lại báo giá trước khi xác nhận.',409);
   let [guest]=await rows("SELECT id FROM users WHERE email='walkin@v0tech.local'",[],db);
   if(!guest){
    const result=await rows("INSERT INTO users(email,password_hash,name,phone,role) VALUES(?,?,?,?,'customer') ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)",['walkin@v0tech.local',hash(randomBytes(32).toString('hex')),'Khách mua trực tiếp','0000000000'],db);
    guest={id:result.insertId};
   }
   const code='POS-'+randomBytes(6).toString('hex').toUpperCase();
   const paid=b.payment_method==='cash'?'unpaid':'paid';
   const r=await rows("INSERT INTO orders(code,user_id,store_id,staff_id,customer_name,phone,fulfillment,payment_method,payment_status,status,subtotal,discount,total,promo_code,commission_rate,channel,promotion_snapshot) VALUES(?,?,?,?,?,?,'pickup',?,?,'confirmed',?,?,?,?,5,'offline',?)",[code,guest.id,u.store_id,u.staff_id,name,tel,b.payment_method,paid,subtotal,discount,subtotal-discount,promoCode,JSON.stringify(snapshot)],db);
   for(const l of lines){await rows('INSERT INTO order_items(order_id,product_id,name,quantity,price,sku_snapshot) VALUES(?,?,?,?,?,?)',[r.insertId,l.id,l.name,l.q,l.price,l.sku],db);await rows('UPDATE inventory SET quantity=quantity-? WHERE store_id=? AND product_id=?',[l.q,u.store_id,l.id],db);await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',[u.store_id,l.id,u.id,-l.q,'Giữ hàng bill '+code],db);}
   await rows("UPDATE orders SET stock_state='deducted' WHERE id=?",[r.insertId],db);
   await snapshotCosts(db,r.insertId);
   if(paid==='paid')await rows('INSERT INTO payment_records(order_id,actor_id,method,result,amount,reference) VALUES(?,?,?,?,?,?)',[r.insertId,u.id,b.payment_method,'success',subtotal-discount,'POS-SIM-'+randomBytes(8).toString('hex')],db);
   await history(db,r.insertId,u.id,'confirmed','Nhân viên tạo và xác nhận bill offline; thanh toán điện tử là mô phỏng');return {id:r.insertId,code,total:subtotal-discount};
  });res.status(201).json(result);
 });
 route('post','/api/employee/orders/:id/received',async(req,res)=>{employee(req);check(false,'Quản lý cửa hàng xác nhận khách đã nhận trên SMW.',403);});
}
