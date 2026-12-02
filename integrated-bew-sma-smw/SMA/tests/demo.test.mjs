import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo,demoEmail,demoPassword} from './demo-fixture.mjs';

const form = {customer_name:'Khách thử',phone:'0900000000',payment_method:'cash'};

test('staff demo checks stock all-or-nothing and records confirmed POS bills',async()=>{
  const app = createDemo();
  await assert.rejects(app.login(demoEmail,'invalid'));
  await app.login(demoEmail,demoPassword);
  const before = await app.load();
  assert.equal(before.promotions.some(p=>p.channel==='online'),false);
  await assert.rejects(app.submit({cart:{1:1,4:1},form,promoCode:''}),/Tạm hết hàng/);
  assert.deepEqual((await app.load()).products,before.products);
  const result = await app.submit({cart:{1:1},form,promoCode:'TAIQUAY10'});
  const after = await app.load();
  assert.equal(result.total,13490000);
  assert.equal(after.products[0].quantity,before.products[0].quantity-1);
  assert.equal(after.orders[0].status,'confirmed');
  assert.equal(after.orders[0].payment_status,'unpaid');
  assert.deepEqual(after.commission,before.commission);
});

test('restricted promotions and electronic payments require explicit confirmation',async()=>{
  const app = createDemo();
  const electronic = {...form,payment_method:'card',simulation:'failure'};
  await assert.rejects(app.submit({cart:{3:1},form:electronic,promoCode:''}),/thành công/);
  await assert.rejects(app.submit({cart:{3:1},form,promoCode:'SINHVIEN5'}),/đối chiếu/);
  await assert.rejects(app.submit({cart:{3:1},form:{...form,eligibility_confirmed:true,occupation:'Kỹ thuật'},promoCode:'SINHVIEN5'}),/Nghề nghiệp/);
  const verified = {...electronic,simulation:'success',eligibility_confirmed:true,occupation:'Sinh viên'};
  const result = await app.submit({cart:{3:1},form:verified,promoCode:'SINHVIEN5'});
  assert.equal(result.total,3125500);
  assert.equal((await app.load()).orders[0].payment_status,'paid');
});
