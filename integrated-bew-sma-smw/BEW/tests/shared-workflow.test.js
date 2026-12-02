import test from 'node:test';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import mysql from 'mysql2/promise';
import {config} from '../backend/db.js';

test('BEW, SMW, SMA, BMW và WMW dùng cùng dữ liệu và phạm vi chi nhánh', {timeout:60000,skip:!['../IMW/server.mjs','../BMW/server.mjs','../SMW/shared-server.mjs'].every(path=>existsSync(path))}, async () => {
  const database='v0_store_test_'+process.pid;
  const env={...process.env,DB_NAME:database,PORT:'44081',BMW_PORT:'44082',WMW_PORT:'44083',SMW_PORT:'44084',SMA_PORT:'44085',
    SMW_BEW_URL:'http://127.0.0.1:44081',SMA_BEW_URL:'http://127.0.0.1:44081'};
  const password='FixtureOnly!2026';
  const children=[];
  let db;
  function command(script,args=[],updates={}) {
    const result=spawnSync(process.execPath,[script,...args],{env:{...env,...updates},encoding:'utf8',timeout:12000});
    assert.equal(result.status,0,result.stderr || result.error?.message);
  }
  async function start(script,port,path) {
    const child=spawn(process.execPath,[script],{env,stdio:['ignore','pipe','pipe']});
    children.push(child);
    let error='';
    child.stderr.on('data',chunk=>{error+=chunk;});
    const url='http://127.0.0.1:'+port;
    for(let attempt=0;attempt<100;attempt++){
      if(child.exitCode!==null)throw Error(script+': '+error);
      try{const r=await fetch(url+path,{signal:AbortSignal.timeout(400)});if(r.status<500)return url;}catch{}
      await delay(50);
    }
    throw Error('Không mở được '+script+': '+error);
  }
  async function call(url,path,{method='GET',body,cookie,token,status=200}={}){
    const response=await fetch(url+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(token?{Authorization:'Bearer '+token}:{})},
      body:body===undefined?undefined:JSON.stringify(body)});
    const value = await response.json();
    assert.equal(response.status,status,JSON.stringify(value));
    return {value,cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  try{
    command('scripts/seed-integration.fixture.mjs');
    command('../IMW/scripts/setup.mjs',['--create-manager'],
      {WMW_MANAGER_EMAIL:'warehouse@fixture.test',WMW_MANAGER_NAME:'Kho thử',WMW_MANAGER_PASSWORD:password});
    command('../BMW/setup.mjs',['--create-account'],
      {BMW_EMAIL:'bmw@fixture.test',BMW_NAME:'BMW thử',BMW_ROLE:'analyst',BMW_PASSWORD:password});
    db=await mysql.createConnection({...config,database});
    const bew=await start('server.js',44081,'/api/health');
    const bmw=await start('../BMW/server.mjs',44082,'/api/health');
    const wmw=await start('../IMW/server.mjs',44083,'/api/session');
    const smw=await start('../SMW/shared-server.mjs',44084,'/');
    const sma=await start('../SMA/server/bridge.mjs',44085,'/workspace');
    const manager=(await call(smw,'/api/auth/login',{method:'POST',body:{email:'manager.q1@v0tech.vn',password:'Demo@12345'}})).cookie;
    const bm=(await call(bmw,'/api/login',{method:'POST',body:{email:'bmw@fixture.test',password}})).cookie;
    const wm=(await call(wmw,'/api/login',{method:'POST',body:{email:'warehouse@fixture.test',password}})).cookie;
    const {value:{token}}=await call(sma,'/login',{method:'POST',body:{email:'staff.q1@v0tech.vn',password:'Demo@12345'}});
    const {value:{id:supplier_id}}=await call(wmw,'/api/suppliers',{cookie:wm,method:'POST',status:201,body:{name:'Nhà cung cấp fixture',contact:''}});
    const {value:{id:product_id}}=await call(bmw,'/api/products',{cookie:bm,method:'POST',status:201,
      body:{sku:'CROSS-001',name:'Sản phẩm tích hợp',category:'Fixture',brand:'Fixture',price:1000000,supplier_ids:[supplier_id]}});
    await call(wmw,'/api/receipts',{cookie:wm,method:'POST',status:201,body:{supplier_id,counted:true,reference:'CROSS-RECEIPT',operation_key:randomUUID(),lines:[{product_id,quantity:12,unit_cost:400000}]}});
    const {value:{id:requestId}}=await call(smw,'/api/manager/warehouse-requests',{cookie:manager,method:'POST',status:201,body:{reason:'Cấp hàng xuyên hệ thống',lines:[{product_id,quantity:8}]}});
    await call(wmw,'/api/requests/'+requestId+'/open',{cookie:wm,method:'POST'});
    await call(wmw,'/api/requests/'+requestId+'/approve',{cookie:wm,method:'POST'});
    const approved=await call(smw,'/api/manager/warehouse-requests/'+requestId,{cookie:manager});
    assert.equal(approved.value.status,'approved');
    const campaign={name:'Cộng dồn xuyên hệ thống',starts_at:'2020-01-01',ends_at:'2098-01-01',percent:10,min_total:0,max_discount:1000000,
      channel:'all',active:true,stackable:true,store_ids:[1],priority_order:20,skus:'CROSS-001'};
    await call(bmw,'/api/campaigns',{cookie:bm,method:'POST',status:201,body:{...campaign,code:'CROSS10'}});
    await call(bmw,'/api/campaigns',{cookie:bm,method:'POST',status:201,body:{...campaign,code:'CROSS05',percent:5,priority_order:10}});
    const customer=(await call(bew,'/api/auth/login',{method:'POST',body:{email:'nam@example.com',password:'Demo@12345'}})).cookie;
    const {value:quote}=await call(bew,'/api/orders/quote',{cookie:customer,method:'POST',body:{store_id:1,items:[{product_id,quantity:1}]}});
    assert.equal(quote.total,855000);
    assert.deepEqual(quote.promotions.map(p=>p.code),['CROSS10','CROSS05']);
    const {value:bill}=await call(sma,'/orders',{token,method:'POST',body:{customer_name:'Khách kiểm thử',phone:'0901234567',payment_method:'cash',items:[{product_id,quantity:1}]}});
    assert.equal(bill.total,855000);
    const {value:managerOrders}=await call(smw,'/api/orders',{cookie:manager});
    const order=managerOrders.find(item=>item.id===bill.id);
    assert.equal(order.items[0].sku_snapshot,'CROSS-001');
    const snapshot=typeof order.promotion_snapshot==='string'?JSON.parse(order.promotion_snapshot):order.promotion_snapshot;
    assert.deepEqual(snapshot.applied.map(item=>item.code),['CROSS10','CROSS05']);
    assert.equal((await call(bew,'/api/catalog?store=1')).value.products.find(item=>item.id===product_id).quantity,7);
    await call(smw,'/api/manager/orders/'+order.id,{cookie:manager,method:'PATCH',body:{status:'received'}});
    await call(smw,'/api/manager/orders/'+order.id,{cookie:manager,method:'PATCH',body:{payment_status:'paid',status:'completed'}});
    const {value:{id:exchangeId}}=await call(smw,'/api/manager/orders/'+order.id+'/returns',{cookie:manager,method:'POST',status:201,
      body:{reason:'Đổi hàng kiểm thử',lines:[{id:order.items[0].id,quantity:1}],replacement_product_id:product_id,replacement_quantity:1}});
    const exchange='/api/manager/returns/'+exchangeId;
    for(const status of ['under_review','approved','item_received','completed']){
      await call(smw,exchange,{cookie:manager,method:'PATCH',
        body:{status,inspection:{[order.items[0].id]:true},refund_confirmed:true}});
    }
    const [changed]=await db.execute('SELECT refund_total,status FROM orders WHERE id=?',[order.id]);
    assert.equal(changed[0].status,'completed');
    assert.equal(Number(changed[0].refund_total),855000);
    const [records]=await db.execute("SELECT amount FROM payment_records WHERE reference LIKE 'RETURN-%'");
    assert.equal(Number(records[0].amount),145000);
    assert.equal((await call(bew,'/api/catalog?store=1')).value.products.find(item=>item.id===product_id).quantity,7);
    assert.ok((await call(bmw,'/api/report',{cookie:bm})).value.orders.some(item=>item.code.startsWith('EX-')));
    const {value:{id:branch}}=await call(bmw,'/api/branches',{cookie:bm,method:'POST',status:201,body:{name:'Chi nhánh kiểm thử xóa',address:'Địa chỉ kiểm thử'}});
    await db.execute('UPDATE inventory SET quantity=1 WHERE store_id=? AND product_id=?',[branch,product_id]);
    await call(bmw,'/api/branches/'+branch,{cookie:bm,method:'DELETE',status:409,body:{confirmation:'XÓA '+branch}});
    await db.execute('UPDATE inventory SET quantity=0 WHERE store_id=? AND product_id=?',[branch,product_id]);
    await call(bmw,'/api/campaigns',{cookie:bm,method:'POST',status:201,body:{...campaign,code:'BLOCK-DELETE',store_ids:[branch]}});
    const checklist=await call(bmw,'/api/branches/'+branch+'/checklist',{cookie:bm});
    assert.equal(Number(checklist.value.counts.promos),1);
    await call(bmw,'/api/branches/'+branch,{cookie:bm,method:'DELETE',status:409,body:{confirmation:'XÓA '+branch}});
    const {value:campaigns}=await call(bmw,'/api/campaigns',{cookie:bm});
    const blocking=campaigns.find(item=>item.code==='BLOCK-DELETE');
    await call(bmw,'/api/campaigns/'+blocking.id,{cookie:bm,method:'PUT',body:{...campaign,code:blocking.code,store_ids:[branch],active:false}});
    const report=await fetch(bmw+'/api/branches/'+branch+'/archive',{headers:{Cookie:bm}});
    assert.equal(report.headers.get('content-type'),'application/pdf');
    await report.arrayBuffer();
    await call(bmw,'/api/branches/'+branch,{cookie:bm,method:'DELETE',body:{confirmation:'XÓA '+branch}});
    assert.ok(!(await call(bew,'/api/catalog?store=1')).value.stores.some(store=>store.id===branch));
  }finally{
    await Promise.all(children.filter(child=>child.exitCode===null).map(child=>new Promise(resolve=>{child.once('exit',resolve);child.kill();})));
    if(db)await db.end();
    const server=await mysql.createConnection({...config,database:undefined});
    try{await server.query('DROP DATABASE IF EXISTS '+server.escapeId(database));}finally{await server.end();}
  }
});
