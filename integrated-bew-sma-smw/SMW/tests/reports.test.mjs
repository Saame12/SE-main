import test from 'node:test';
import assert from 'node:assert/strict';
import { periodBounds,report,promotionApplicability } from '../data-model.mjs';

test('period boundaries include leap day and roll over year',()=>{
  assert.deepEqual(periodBounds('day','2024-02-29'),['2024-02-29','2024-03-01']);
  assert.deepEqual(periodBounds('month','2024-02'),['2024-02-01','2024-03-01']);
  assert.deepEqual(periodBounds('quarter','2026-12'),['2026-10-01','2027-01-01']);
  assert.deepEqual(periodBounds('year','2026-12'),['2026-01-01','2027-01-01']);
});
test('daily revenue respects Vietnam midnight and excludes incomplete orders',()=>{
  const order=(id,finished,total,status='Finished')=>({id,finished,total,cost:total/2,status,channel:'online'});
  const data={orders:[order('before','2026-11-28T16:59:59Z',100),order('start','2026-11-28T17:00:00Z',200),order('last','2026-11-29T16:59:59Z',300),order('after','2026-11-29T17:00:00Z',400),order('pending','2026-11-29T03:00:00Z',900,'Pending')]};
  const result=report(data,'day','2026-11-29');
  assert.equal(result.revenue,500); assert.equal(result.count,2);
  assert.equal(result.profit,250); assert.equal(result.online,500);
  assert.deepEqual(result.series,{'00':200,'23':300});
  assert.deepEqual(result.orders.map(o=>o.id),['last','start']);
});
test('quarter subcharts cover all four quarters in the selected year',()=>{
  const data={orders:[1,4,7,10].map((m,i)=>({id:String(i),status:'Finished',finished:`2026-${String(m).padStart(2,'0')}-01T03:00:00Z`,total:(i+1)*100,cost:0,channel:'offline'}))};
  const result=report(data,'quarter','2026-05');
  assert.equal(result.revenue,200);
  assert.deepEqual(result.quarters.map(q=>q.revenue),[100,200,300,400]);
  assert.equal(result.quarters.reduce((s,q)=>s+q.revenue,0),report(data,'year','2026-05').revenue);
  assert.equal(report(data,'month','2025-01').revenue,0);
});
test('promotion applicability resolves categories, SKUs, all and legacy records',()=>{
  const products=[{id:'A',name:'A',category:'One'},{id:'B',name:'B',category:'Two'}];
  assert.deepEqual(promotionApplicability({application:'categories',categories:['One']},products).applicableProducts.map(p=>p.id),['A']);
  assert.deepEqual(promotionApplicability({application:'products',productIds:['B']},products).applicableCategories,['Two']);
  assert.equal(promotionApplicability({application:'all'},products).applicableProducts.length,2);
  assert.equal(promotionApplicability({},products).applicableProducts.length,0);
});
