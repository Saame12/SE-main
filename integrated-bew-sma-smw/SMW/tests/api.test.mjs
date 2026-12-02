import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('report, PDF and promotion APIs',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pegasus-test-'));
  const entry=new URL('../server.mjs',import.meta.url).href;
  const source=`const {server}=await import(${JSON.stringify(entry)}); const ready=()=>console.log('TEST_PORT:'+server.address().port); if(server.listening) ready(); else server.once('listening',ready);`;
  const child=spawn(process.execPath,['--input-type=module','-e',source],{env:{...process.env,SMW_PORT:'0',SMW_DATA_DIR:dir},windowsHide:true,stdio:['ignore','pipe','pipe']});
  try {
    const port=await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timed out')),15000);
      let output='';
      child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/TEST_PORT:(\d+)/);if(match){clearTimeout(timeout);resolve(Number(match[1]));}});
      child.once('error',error=>{clearTimeout(timeout);reject(error);});
      child.once('exit',code=>{clearTimeout(timeout);reject(new Error('Server exited: '+code));});
    });
    const base='http://127.0.0.1:'+port+'/api/';
    const login=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'manager',password:process.env.SMW_PASSWORD||'Pegasus123'})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const api=(path,body)=>fetch(base+path,{headers:{Cookie:cookie,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    await t.test('all four periods generate downloadable PDFs with embedded Unicode fonts',async()=>{
      for(const period of ['day','month','quarter','year']) {
        const query=new URLSearchParams({period,month:'2026-11',date:'2026-11-29'});
        const response=await api('report?'+query); assert.equal(response.status,200);
        const report=await response.json();
        assert.equal(Object.values(report.series).reduce((s,n)=>s+n,0),report.revenue);
        const pdf=await api('report/pdf?'+query); assert.equal(pdf.status,200);
        assert.equal(pdf.headers.get('content-type'),'application/pdf');
        assert.match(pdf.headers.get('content-disposition'),/attachment/);
        const bytes=Buffer.from(await pdf.arrayBuffer());
        assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
        assert.ok(bytes.includes(Buffer.from('/FontFile2')));
      }
    });
    await t.test('invalid periods, invalid dates and anonymous PDF requests fail',async()=>{
      assert.equal((await api('report?period=day&date=2026-02-30')).status,400);
      assert.equal((await api('report?period=month&month=2026-13')).status,400);
      assert.equal((await fetch(base+'report/pdf?period=year&month=2026-01')).status,401);
    });
    await t.test('promotion selection is validated and persisted as SKU/code pairs',async()=>{
      const initial=await (await api('state')).json();
      const input={name:'Test',code:'TESTSKU',rate:10,start:'2026-01-01',end:'2026-12-31',stackable:false,application:'products',productIds:['missing']};
      assert.equal((await api('promotions',input)).status,400);
      assert.equal((await api('promotions',{...input,productIds:[]})).status,400);
      assert.equal((await api('promotions',{...input,productIds:[initial.products[0].id]})).status,200);
      const p=(await (await api('state')).json()).promotions.find(p=>p.code==='TESTSKU');
      assert.equal(p.applicableProducts.length,1); assert.equal(p.applicableProducts[0].id,initial.products[0].id);
      assert.equal((await api('promotions/'+p.id+'/applicability',{application:'all'})).status,200);
      const updated=(await (await api('state')).json()).promotions.find(item=>item.id===p.id);
      assert.equal(updated.applicableProducts.length,initial.products.length);
    });
    await t.test('staff month is independent from the daily revenue selection',async()=>{
      const daily=await (await api('report?period=day&date=2026-11-29&month=2026-10')).json();
      const monthly=await (await api('report?period=month&month=2026-10')).json();
      assert.deepEqual(daily.staff,monthly.staff);
    });
    await t.test('order confirmation deducts once, Received is mandatory and prepaid cancellation restores stock',async()=>{
      const initial=await (await api('state')).json();
      const before=initial.products.find(p=>p.id==='KB-104');
      assert.equal((await api('orders/DH-1048/action',{action:'accept',employee:'QL-001'})).status,200);
      let state=await (await api('state')).json();
      assert.equal(state.products.find(p=>p.id===before.id).onHand,before.onHand-1);
      assert.equal(state.products.find(p=>p.id===before.id).reserved,before.reserved-1);
      assert.equal((await api('orders/DH-1048/action',{action:'finish',reference:'too early'})).status,409);
      assert.equal((await api('orders/DH-1048/action',{action:'receive',reference:'Signed pickup'})).status,200);
      assert.equal((await api('orders/DH-1048/action',{action:'cancel',reference:'Customer cancelled'})).status,200);
      assert.equal((await api('orders/DH-1048/action',{action:'cancel',reference:'duplicate'})).status,409);
      state=await (await api('state')).json();
      assert.equal(state.products.find(p=>p.id===before.id).onHand,before.onHand);
      assert.equal(state.orders.find(o=>o.id==='DH-1048').paymentStatus,'Refunded');
      assert.equal((await api('orders/DH-1045/action',{action:'cancel',reference:'COD received'})).status,409);
      const stock=state.products.find(p=>p.id==='SSD-42').onHand;
      assert.equal((await api('orders/DH-1045/action',{action:'finish',reference:'COD collected manually'})).status,200);
      state=await (await api('state')).json();
      assert.equal(state.products.find(p=>p.id==='SSD-42').onHand,stock);
      assert.equal(state.orders.find(o=>o.id==='DH-1045').paymentStatus,'Paid');
    });
    await t.test('pending requests can be edited/cancelled; HQ promotions are read only',async()=>{
      assert.equal((await api('replenishments',{lines:[{sku:'KB-104',qty:2}],reason:'Need stock'})).status,200);
      let state=await (await api('state')).json();const id=state.requests[0].id;
      assert.equal(state.requests[0].status,'Pending');
      assert.equal((await api('replenishments/'+id+'/action',{action:'edit',lines:[{sku:'KB-104',qty:3}],reason:'Revised'})).status,200);
      assert.equal((await api('replenishments/'+id+'/action',{action:'cancel'})).status,200);
      assert.equal((await api('replenishments/'+id+'/action',{action:'edit',lines:[{sku:'KB-104',qty:5}],reason:'Locked'})).status,409);
      assert.equal((await api('promotions/KM-2001/applicability',{application:'all'})).status,403);
    });
    await t.test('Excel and PDF exports support revenue, inventory and personal KPI',async()=>{
      for(const kind of ['revenue','inventory','staff']) {
        const response=await api('report/xlsx?period=month&month=2026-11&kind='+kind);
        assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/spreadsheetml/);
        const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,2).toString(),'PK');
        assert.ok(bytes.includes(Buffer.from('xl/workbook.xml')));
        if(kind!=='revenue') {const pdf=await api('report/pdf?period=month&month=2026-11&kind='+kind);assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');}
      }
    });
  } finally {
    if(child.exitCode===null) {const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;}
    await rm(dir,{recursive:true,force:true});
  }
});
