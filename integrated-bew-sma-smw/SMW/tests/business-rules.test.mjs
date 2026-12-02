import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,staffResults,businessDate,report,canSellOffline} from '../data-model.mjs';
import {normalizeState,changeRequest,retryAfter,scopedState,changeOrder} from '../business-rules.mjs';
const log=()=>{};
test('v0.6 conversion preserves source, adjusts confirmed stock once and is idempotent',()=>{
  const source=seed(),copy=structuredClone(source),next=normalizeState(source);
  assert.deepEqual(source,copy);
  assert.equal(next.orders.find(o=>o.id==='DH-1048').status,'Created');
  assert.equal(next.products.find(p=>p.id==='MN-316').onHand,11);
  assert.equal(next.products.find(p=>p.id==='MN-316').reserved,0);
  assert.equal(next.requests[0].status,'Approved');
  assert.deepEqual(normalizeState(next),next);
});
test('KPI targets and 80/100 percent thresholds use personal Finished bills',()=>{
  const d=normalizeState(seed()),when=new Date().toISOString(),month=businessDate(when).slice(0,7);
  const order=(employee,total,status='Finished')=>({id:employee,status,employee,total,cost:0,finished:when,channel:'offline',lines:[{qty:1,cost:0}]});
  for(const [actual,staffRate,managerRate,bonus] of [[79999999,0,.75,0],[80000000,0,.5,.01],[100000000,0,1,.02],[120000000,.5,1,.02],[150000000,1,1,.02]]) {
    d.orders=[order('NV-011',actual),order('QL-001',actual),order('NV-012',900000000,'Cancelled')];
    const rows=staffResults(d,month),staff=rows.find(e=>e.id==='NV-011'),manager=rows.find(e=>e.manager);
    assert.equal(staff.target,150000000);assert.equal(manager.target,100000000);
    assert.equal(manager.actual,actual);assert.equal(staff.actual,actual);
    assert.equal(staff.commission,Math.round(actual*.05*staffRate));
    assert.equal(manager.commission,Math.round(actual*.05*managerRate+2*actual*bonus));
  }
});
test('net revenue excludes VAT/shipping/refund and uses cost snapshots',()=>{
  const d=normalizeState(seed());
  d.orders=[{id:'net',status:'Finished',finished:'2026-11-01T03:00:00Z',total:1200,vatAmount:100,shippingFee:50,refundAmount:100,cost:999,lines:[{qty:2,cost:200}],channel:'online'}];
  const result=report(d,'month','2026-11');
  assert.equal(result.revenue,950);assert.equal(result.profit,550);
});
test('cooldown is 30 minutes and UnderReview requests are locked',()=>{
  const d=normalizeState(seed());d.requests=[{id:'R',storeId:d.store.id,status:'Rejected',date:new Date().toISOString(),rejectedAt:new Date().toISOString()}];
  assert.ok(retryAfter(d));
  const input={reason:'Stock',lines:[{sku:d.products[0].id,qty:2}]};
  assert.throws(()=>changeRequest(d,null,input,log),{status:409});
  d.requests[0].rejectedAt=new Date(Date.now()-1800001).toISOString();assert.equal(retryAfter(d),null);
  changeRequest(d,null,input,log);const id=d.requests[0].id;
  d.requests[0].status='UnderReview';
  assert.throws(()=>changeRequest(d,id,input,log),{status:409});
  assert.throws(()=>changeRequest(d,id,{action:'cancel'},log),{status:409});
});
test('store scope blocks foreign records and availability is independent from legacy alert',()=>{
  const d=normalizeState(seed());d.orders[0].storeId='OTHER';
  assert.throws(()=>changeOrder(d,'DH-1048',{action:'accept',employee:'NV-011'},log),{status:404});
  assert.ok(!scopedState(d).orders.some(o=>o.id==='DH-1048'));
  assert.equal(canSellOffline({onHand:1,reserved:0,blocked:0,alert:true}),true);
  assert.equal(canSellOffline({onHand:2,reserved:2,blocked:0}),false);
});
