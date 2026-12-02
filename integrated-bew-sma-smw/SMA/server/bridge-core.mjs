import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';

class RequestError extends Error {
  constructor(status,message) { super(message); this.status = status; }
}

async function readJSON(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32_768) throw new RequestError(413,'Yêu cầu quá lớn.');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error();
    return parsed;
  } catch { throw new RequestError(400,'Dữ liệu không hợp lệ.'); }
}

export function createBridge(base) {
  const sessions = new Map();
  const upstream = new URL(base);
  if (!['http:','https:'].includes(upstream.protocol) || upstream.username || upstream.password) throw Error('SMA_BEW_URL không hợp lệ.');

  async function call(path, {method='GET',body,cookie} = {}) {
    let response;
    try {
      response = await fetch(new URL('/api'+path,upstream),{method,redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{'X-Session-Scope':'employee',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined});
    } catch { throw new RequestError(502,'Không nhận được phản hồi từ BEW. Nếu vừa xác nhận đơn, kiểm tra danh sách đơn trước khi gửi lại.'); }
    const value = await response.json().catch(()=>({}));
    if (!response.ok) throw new RequestError(response.status,value.error || 'BEW không xử lý được yêu cầu.');
    return {value, cookie:response.headers.getSetCookie().map(row=>row.split(';')[0]).find(row=>/^v0sid_employee=[0-9a-f]{64}$/i.test(row))};
  }

  async function handle(req) {
    const {method,url} = req;
    const now = Date.now();
    for (const [id,record] of sessions) if (record.expires<=now) sessions.delete(id);
    if (method==='POST' && url==='/login') {
      const {email,password} = await readJSON(req);
      if (typeof email!=='string' || typeof password!=='string') throw new RequestError(400,'Nhập email và mật khẩu.');
      if (sessions.size>=1000) throw new RequestError(503,'Máy chủ đang bận.');
      const {value,cookie} = await call('/auth/login',{method:'POST',body:{email,password}});
      if (!cookie || value.role!=='employee') throw new RequestError(403,'Cần tài khoản nhân viên bán hàng.');
      const token = randomBytes(32).toString('hex');
      sessions.set(token,{cookie,expires:now+8*60*60*1000});
      return {token};
    }
    if (!((method==='POST' && ['/logout','/orders','/quote'].includes(url)) || (method==='GET' && url==='/workspace'))) {
      throw new RequestError(404,'Không tìm thấy chức năng.');
    }
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    const session = sessions.get(token);
    if (!session) throw new RequestError(401,'Phiên đăng nhập hết hạn.');
    const {cookie} = session;
    if (url==='/logout') {
      sessions.delete(token);
      await call('/auth/logout',{method:'POST',cookie});
      return {ok:true};
    }
    if (url==='/workspace') {
      const {value} = await call('/employee/data',{cookie});
      if (!Number.isSafeInteger(value.store?.id)) throw new RequestError(403,'Nhân viên chưa được phân công cửa hàng.');
      const {value:catalog} = await call('/catalog?store='+value.store.id,{cookie});
      const products = (catalog.products || []).map(({id,sku,name,category,brand,price,quantity,specs})=>({id,sku,name,category,brand,price,quantity,specs}));
      const orders = (value.orders || []).map(({id,code,customer_name,total,status,channel,payment_method,payment_status,created_at,items})=>({
        id,code,customer_name,total,status,channel,payment_method,payment_status,created_at,
        items:(items || []).map(({name,quantity,price})=>({name,quantity,price}))
      }));
      return {staff:value.staff,store:value.store,commission:value.commission,products,orders,
        promotions:(catalog.promotions || []).filter(p=>!p.channel || p.channel==='all' || p.channel==='offline')};
    }
    const {customer_name,phone,payment_method,items,promo_code,dob,gender,occupation,school,member_tier,eligibility_confirmed,simulation,expected_total} = await readJSON(req);
    if (url!=='/quote' && payment_method!=='cash' && simulation!=='success') throw new RequestError(400,'Cần mô phỏng thanh toán thành công.');
    const {value} = await call(url==='/quote'?'/employee/orders/quote':'/employee/orders',{method:'POST',cookie,body:{
      customer_name,phone,payment_method,items,promo_code,dob,gender,occupation,school,member_tier,eligibility_confirmed,expected_total
    }});
    return value;
  }

  return createServer(async (req,res) => {
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    try {
      res.end(JSON.stringify(await handle(req)));
    } catch (error) {
      res.statusCode = error.status || 500;
      res.end(JSON.stringify({error:error.status ? error.message : 'Không thể xử lý yêu cầu SMA.'}));
    }
  });
}
