import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import mysql from 'mysql2/promise';
import {config} from '../backend/db.js';
const database='v0_store_test_'+process.pid;
test('BEW ↔ SMW ↔ SMA: shared orders, promotions, stock, returns, membership and KPI',{timeout:90000},async()=>{
 const env={...process.env,DB_NAME:database,PORT:'44318',SMW_PORT:'44317',SMA_PORT:'44320',SMW_BEW_URL:'http://127.0.0.1:44318',SMA_BEW_URL:'http://127.0.0.1:44318',TZ:'Asia/Ho_Chi_Minh'};
 const children=[];let db;
 async function start(script,port){
  const child=spawn(process.execPath,[script],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);let errors='';child.stderr.on('data',s=>errors+=s);
  for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(errors);try{await fetch('http://127.0.0.1:'+port+'/api/health',{signal:AbortSignal.timeout(200)});return;}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('Startup failed: '+script+errors);
 }
 async function call(port,path,method='GET',body,auth,status=200){
  const r=await fetch('http://127.0.0.1:'+port+path,{method,headers:{'Content-Type':'application/json',...(auth?auth:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await r.json();assert.equal(r.status,status,path+': '+JSON.stringify(value));return {value,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 try {
  for(const script of ['scripts/seed-integration.fixture.mjs','scripts/setup-db.js']){const r=spawnSync(process.execPath,[script],{env,encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
  db=await mysql.createConnection({...config,database});
  await db.query('INSERT INTO wm_inventory(product_id,on_hand,average_cost) SELECT id,100,price/2 FROM products ON DUPLICATE KEY UPDATE average_cost=VALUES(average_cost)');
  await start('server.js',44318);await start('../SMW/shared-server.mjs',44317);await start('../SMA/server/bridge.mjs',44320);
  const {cookie:customer}=await call(44318,'/api/auth/login','POST',{email:'nam@example.com',password:'Demo@12345'}, {'X-Session-Scope':'customer'});
  const {cookie:manager}=await call(44317,'/api/login','POST',{username:'manager.q1@v0tech.vn',password:'Demo@12345'});
  const {value:{token}}=await call(44320,'/login','POST',{email:'staff.q1@v0tech.vn',password:'Demo@12345'});
  const C={Cookie:customer,'X-Session-Scope':'customer'},M={Cookie:manager},S={Authorization:'Bearer '+token};
  let state=(await call(44317,'/api/state','GET',undefined,M)).value;assert.equal(state.shared,true);
  await call(44317,'/api/state','GET',undefined,C,401);
  const staff=state.employees.find(e=>e.id==='2');assert.ok(staff);
  await call(44317,'/api/promotions','POST',{name:'Ưu đãi CPU chung',code:'SHAREDCPU',rate:20,start:'2026-01-01',end:'2099-12-31',application:'products',productIds:['CPU-I9K'],stackable:true},M);
  assert.ok((await call(44318,'/api/catalog?store=1')).value.promotions.some(p=>p.code==='SHAREDCPU'));
  const body={store_id:1,customer_name:'Khách tích hợp',phone:'0903112233',fulfillment:'pickup',payment_method:'card',items:[{product_id:1,quantity:3}]};
  const quote=(await call(44318,'/api/orders/quote','POST',body,C)).value;assert.equal(quote.discount,8394000);
  const order=(await call(44318,'/api/orders','POST',{...body,expected_total:quote.total},C,201)).value;
  await call(44318,'/api/orders/'+order.id+'/pay-simulate','POST',{outcome:'success'},C);
  state=(await call(44317,'/api/state','GET',undefined,M)).value;assert.equal(state.orders.find(o=>o.id===order.code).status,'Created');
  const initial=state.products.find(p=>p.id==='CPU-I9K').onHand;
  await call(44317,'/api/orders/'+order.code+'/action','POST',{action:'accept',employee:staff.id},M);
  let workspace=(await call(44320,'/workspace','GET',undefined,S)).value;assert.ok(workspace.orders.some(o=>o.code===order.code&&o.status==='confirmed'));
  for(const action of ['receive','finish'])await call(44317,'/api/orders/'+order.code+'/action','POST',{action,reference:'Đã kiểm tra'},M);
  state=(await call(44317,'/api/state','GET',undefined,M)).value;
  assert.equal(state.products.find(p=>p.id==='CPU-I9K').onHand,initial-3);
  assert.equal((await call(44318,'/api/me','GET',undefined,C)).value.tier,'Gold');
  const original=state.orders.find(o=>o.id===order.code);
  const {value:{id:returnId}}=await call(44317,'/api/manager/orders/'+order.id+'/returns','POST',{reason:'Kiểm tra trả hai sản phẩm',lines:[{id:original.lines[0].id,quantity:2}]},M,201);
  for(const status of ['under_review','approved','item_received','completed'])await call(44317,'/api/manager/returns/'+returnId,'PATCH',{status,inspection:{[original.lines[0].id]:false},refund_confirmed:true},M);
  assert.equal((await call(44318,'/api/me','GET',undefined,C)).value.tier,'Silver');
  state=(await call(44317,'/api/state','GET',undefined,M)).value;
  assert.equal(state.products.find(p=>p.id==='CPU-I9K').blocked,2);
  assert.equal(state.orders.find(o=>o.id===order.code).status,'Finished');
  const pos={customer_name:'Khách tại quầy',phone:'0903112233',payment_method:'cash',items:[{product_id:3,quantity:1}]};
  const price=(await call(44320,'/quote','POST',pos,S)).value;assert.equal(price.total,3290000);
  await call(44320,'/orders','POST',{...pos,expected_total:1},S,409);
  const bill=(await call(44320,'/orders','POST',{...pos,expected_total:price.total},S)).value;
  for(const action of ['receive','finish'])await call(44317,'/api/orders/'+bill.code+'/action','POST',{action,reference:'Thu tiền và giao tại quầy'},M);
  workspace=(await call(44320,'/workspace','GET',undefined,S)).value;assert.ok(workspace.orders.some(o=>o.code===bill.code&&o.status==='completed'));
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit'}).format(new Date());
  const report=(await call(44317,'/api/report?period=month&month='+month,'GET',undefined,M)).value;
  assert.ok(report.staff.find(e=>e.id===staff.id).actual>=quote.total+price.total);
  assert.ok(report.revenue>0);
  // Exchange completes a separate replacement bill, preserving the original order.
  const {value:posOrder}=await call(44317,'/api/state','GET',undefined,M);
  const source=posOrder.orders.find(o=>o.id===bill.code);
  const {value:{id:exchangeId}}=await call(44317,'/api/manager/orders/'+bill.id+'/returns','POST',{reason:'Đổi RAM lấy mainboard',lines:[{id:source.lines[0].id,quantity:1}],replacement_product_id:2,replacement_quantity:1},M,201);
  for(const status of ['under_review','approved','item_received','completed'])await call(44317,'/api/manager/returns/'+exchangeId,'PATCH',{status,inspection:{[source.lines[0].id]:true},refund_confirmed:true},M);
  const [[ex]]=await db.query('SELECT replacement_order_id FROM return_cases WHERE id=?',[exchangeId]);assert.ok(ex.replacement_order_id);
  const [[replacement]]=await db.query('SELECT status,total FROM orders WHERE id=?',[ex.replacement_order_id]);assert.equal(replacement.status,'completed');assert.equal(Number(replacement.total),10490000);
  const [payments]=await db.query("SELECT amount FROM payment_records WHERE order_id=? AND reference LIKE 'RETURN-%'",[ex.replacement_order_id]);assert.equal(Number(payments[0].amount),7200000);
  await call(44317,'/api/manager/orders/'+order.id+'/returns','POST',{reason:'Vượt số lượng còn lại',lines:[{id:original.lines[0].id,quantity:2}]},M,409);
  await db.query('UPDATE orders SET completed_at=NOW()-INTERVAL 8 DAY WHERE id=?',[order.id]);
  await call(44317,'/api/manager/orders/'+order.id+'/returns','POST',{reason:'Quá hạn 7 ngày',lines:[{id:original.lines[0].id,quantity:1}]},M,409);
  for(const [format,type] of [['pdf','application/pdf'],['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']]){
    const response=await fetch('http://127.0.0.1:44317/api/report/'+format+'?period=month&month='+month,{headers:M});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),type);const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,format==='pdf'?5:2).toString(),format==='pdf'?'%PDF-':'PK');
  }
  // Company programs precede one store program; exclusive company programs win alone.
  const campaign=(name,percent,stackable,priority_order)=>({name,percent,stackable,priority_order,active:true,starts_at:'2020-01-01',ends_at:'2099-12-31',min_total:0,max_discount:1000000000,channel:'all'});
  for(const [code,percent,stack,priority] of [['HQ5',5,true,100],['HQ10',10,true,50]])await db.execute('INSERT INTO bm_campaigns(code,config) VALUES(?,?)',[code,JSON.stringify(campaign(code,percent,stack,priority))]);
  const stacked=(await call(44318,'/api/orders/quote','POST',body,C)).value;assert.deepEqual(stacked.promotions.map(p=>p.code),['HQ5','HQ10','SHAREDCPU']);
  let remaining=13990000*3;for(const rate of [.05,.10,.20])remaining-=Math.floor(remaining*rate);assert.equal(stacked.total,remaining);
  for(const [code,priority] of [['EXCL_LOW',1],['EXCL_HIGH',20]])await db.execute('INSERT INTO bm_campaigns(code,config) VALUES(?,?)',[code,JSON.stringify(campaign(code,40,false,priority))]);
  const exclusive=(await call(44318,'/api/orders/quote','POST',body,C)).value;assert.deepEqual(exclusive.promotions.map(p=>p.code),['EXCL_HIGH']);
  // Final available unit is shared by online checkout and the SMA POS transaction.
  await db.query('UPDATE inventory SET quantity=1,reserved=0,blocked=0 WHERE store_id=1 AND product_id=8');
  const attempts=await Promise.all([
    fetch('http://127.0.0.1:44318/api/orders',{method:'POST',headers:{...C,'Content-Type':'application/json'},body:JSON.stringify({...body,payment_method:'cash',items:[{product_id:8,quantity:1}]})}),
    fetch('http://127.0.0.1:44320/orders',{method:'POST',headers:{...S,'Content-Type':'application/json'},body:JSON.stringify({...pos,items:[{product_id:8,quantity:1}]})})
  ]);assert.equal(attempts.filter(r=>r.status===200||r.status===201).length,1);assert.equal(attempts.filter(r=>r.status===409).length,1);
  const [[stock]]=await db.query('SELECT quantity,reserved,blocked FROM inventory WHERE store_id=1 AND product_id=8');assert.equal(stock.quantity-stock.reserved-stock.blocked,0);
 } finally {
  for(const c of children)c.kill();await Promise.all(children.map(c=>c.exitCode!==null?null:new Promise(r=>c.once('exit',r))));
  if(db){await db.query('DROP DATABASE IF EXISTS `'+database+'`');await db.end();}
 }
});
