import http from 'node:http';
import {normalizeState,scopedState,ownRecord,paymentStatus,changeOrder,changeRequest,retryAfter} from './business-rules.mjs';
import {reportXLSX,reportRows} from './report-xlsx.mjs';
import { revenuePDF, tablePDF } from './revenue-pdf.mjs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { available, businessDate, canSellOffline, report, seed, staffResults, promotionApplicability } from './data-model.mjs';

const host = '127.0.0.1';
const port = Number(process.env.SMW_PORT || 4317);
const username = 'manager';
const password = process.env.SMW_PASSWORD || 'Pegasus123';
const dir = process.env.SMW_DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url));
const statePath = dir + '/store.json';
const sessions = new Map();
mkdirSync(dir, { recursive:true });
let data = normalizeState(existsSync(statePath) ? JSON.parse(readFileSync(statePath,'utf8')) : seed());

function fail(status,message) {
  throw Object.assign(new Error(message), {status});
}
function save(next) {
  if(existsSync(statePath)&&!existsSync(statePath+'.pre-v06.bak')&&JSON.parse(readFileSync(statePath,'utf8')).schemaVersion!==6) writeFileSync(statePath+'.pre-v06.bak',readFileSync(statePath));
  const temporary = statePath + '.tmp';
  writeFileSync(temporary, JSON.stringify(next,null,2), 'utf8');
  renameSync(temporary, statePath);
  data = next;
}
function log(state,action,detail) {
  state.audit.unshift({id:randomUUID(),date:new Date().toISOString(),actor:state.store.manager,action,detail});
}
function nextId(prefix) {
  return prefix + '-' + randomUUID().slice(0,8).toUpperCase();
}
function find(list,id) {
  return list.find(x=>x.id===id) ?? fail(404,'Không tìm thấy dữ liệu của cửa hàng.');
}
function checkedText(value,max,required=true) {
  const message = typeof value==='string' ? value.trim() : '';
  if ((required && !message) || message.length>max) fail(400,'Vui lòng kiểm tra nội dung nhập.');
  return message;
}
function checkedDate(value) {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400,'Ngày không hợp lệ.');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0,10)!==value) fail(400,'Ngày không hợp lệ.');
  return value;
}
function checkedMonth(value) {
  if (typeof value!=='string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(value)) fail(400,'Kỳ báo cáo không hợp lệ.');
  return value;
}
function integer(value,min,max) {
  if (!Number.isSafeInteger(value) || value<min || value>max) fail(400,'Số lượng không hợp lệ.');
  return value;
}
function adjust(state,id,input) {
  const p=find(state.products,id);
  const count=integer(input.onHand,0,100000);
  if (count<p.reserved+p.blocked) fail(409,'Tồn thực tế phải đủ cho số lượng đã giữ chỗ và bị khóa.');
  const reason=checkedText(input.reason,300);
  const previous=p.onHand;
  p.onHand=count;
  log(state,'Điều chỉnh tồn kho',p.id+' · '+previous+' → '+count+' · '+reason);
}
function promo(state,input) {
  const name=checkedText(input.name,100);
  const code=checkedText(input.code,32).toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(code) || state.promotions.some(p=>p.code===code)) fail(409,'Mã khuyến mãi không hợp lệ hoặc đã tồn tại.');
  const rate=integer(input.rate,1,100);
  const start=checkedDate(input.start);
  const end=checkedDate(input.end);
  if (end<start) fail(400,'Ngày kết thúc phải từ ngày bắt đầu trở đi.');

  const description=checkedText(input.description,500,false);
  const applicability=checkedApplicability(state,input);
  const conditions=checkedConditions(input);
  if(input.scope&&input.scope!=='Store'||input.storeId&&input.storeId!==state.store.id) fail(403,'Chỉ tạo khuyến mãi của cửa hàng đang quản lý.');
  state.promotions.unshift({id:nextId('KM'),name,code,rate,start,end,description,scope:'Store',storeId:state.store.id,...applicability,...conditions});
  log(state,'Tạo khuyến mãi cửa hàng',code+' · '+name);
}
function checkedConditions(input) {
  if(typeof input.stackable!=='boolean') fail(400,'Chọn cấu hình cộng dồn.');
  const age=value=>value===null||value===undefined||value===''?null:integer(value,0,120);
  const minAge=age(input.minAge),maxAge=age(input.maxAge);
  if(minAge!==null&&maxAge!==null&&minAge>maxAge) fail(400,'Khoảng tuổi không hợp lệ.');
  const gender=input.gender||'any';
  if(!['any','male','female','other'].includes(gender)) fail(400,'Giới tính không hợp lệ.');
  return {stackable:input.stackable,conditions:{minAge,maxAge,gender,occupation:checkedText(input.occupation||'',100,false)}};
}
function checkedApplicability(state,input) {
  const application=input.application;
  if (!['all','categories','products'].includes(application)) fail(400,'Vui lòng chọn phạm vi áp dụng.');
  const list=(value,allowed)=>{
    if (!Array.isArray(value)||value.some(x=>typeof x!=='string'||!allowed.includes(x))) fail(400,'Danh mục hoặc sản phẩm không hợp lệ.');
    return [...new Set(value)];
  };
  const categories=application==='categories'?list(input.categories,[...new Set(state.products.map(p=>p.category))]):[];
  const productIds=application==='products'?list(input.productIds,state.products.map(p=>p.id)):[];
  if ((application==='categories'&&!categories.length)||(application==='products'&&!productIds.length)) fail(400,'Chọn ít nhất một danh mục hoặc sản phẩm.');
  return {application,categories,productIds};
}
function session(req) {
  const token = (req.headers.cookie || '').match(/(?:^|;\s*)smw=([a-f0-9-]+)(?:;|$)/)?.[1];
  if (token && sessions.get(token)>Date.now()) return token;
  if (token) sessions.delete(token);
  return null;
}
const fixedHash = value => createHash('sha256').update(value).digest();
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415,'Yêu cầu phải ở định dạng JSON.');
  let size=0;
  const chunks=[];
  for await(const chunk of req) {
    size+=chunk.length;
    if (size>32768) fail(413,'Yêu cầu vượt giới hạn.');
    chunks.push(chunk);
  }
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400,'Dữ liệu yêu cầu không hợp lệ.');
  }
}
function reply(res,status,result,headers={}) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});
  res.end(JSON.stringify(result));
}
const staticFiles = new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ['/app.js',['app.js','text/javascript; charset=utf-8']],
  ['/style.css',['style.css','text/css; charset=utf-8']]
]);

const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'");
  try {
    const origin='http://'+req.headers.host;
    const url=new URL(req.url,origin);
    const path=url.pathname;
    if (req.method==='GET' && staticFiles.has(path)) {
      const [file,type]=staticFiles.get(path);
      res.writeHead(200,{'Content-Type':type});
      res.end(readFileSync(new URL('./'+file,import.meta.url)));
      return;
    }
    if (req.method==='POST' && req.headers.origin && req.headers.origin!==origin) fail(403,'Nguồn yêu cầu không hợp lệ.');
    if (req.method==='POST' && path==='/api/login') {
      const input=await body(req);
      if (input.username!==username || typeof input.password!=='string' ||
        !timingSafeEqual(fixedHash(input.password),fixedHash(password))) fail(401,'Tên đăng nhập hoặc mật khẩu không đúng.');
      const login= randomUUID();
      const now=Date.now();
      for (const [key, expiry] of sessions) if (expiry<=now) sessions.delete(key);
      sessions.set(login,now+8*3600000);
      reply(res,200,{store:data.store},{'Set-Cookie':'smw='+login+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'});
      return;
    }
    const token=session(req);
    if (!token) fail(401,'Vui lòng đăng nhập.');
    if (req.method==='POST' && path==='/api/logout') {
      sessions.delete(token);
      return reply(res,200,{ok:true},{'Set-Cookie':'smw=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'});
    }
    if (req.method==='GET' && path==='/api/state') {
      const state=scopedState(data);
      return reply(res,200,{...state,today:businessDate(),requestRetryAt:retryAfter(state),
        orders:state.orders.map(o=>({...o,paymentStatus:paymentStatus(o)})),
        promotions:state.promotions.map(p=>promotionApplicability(p,state.products)),
        products:state.products.map(p=>({...p,alert:p.onHand===0,available:available(p),canSellOffline:canSellOffline(p)}))});
    }
    if (req.method==='GET' && ['/api/report','/api/report/pdf','/api/report/xlsx'].includes(path)) {
      const period=url.searchParams.get('period');
      if (!['day','month','quarter','year'].includes(period)) fail(400,'Kỳ báo cáo không hợp lệ.');
      const selected=period==='day'?checkedDate(url.searchParams.get('date')):checkedMonth(url.searchParams.get('month'));
      if (!/^20\d\d-/.test(selected)) fail(400,'Kỳ báo cáo không hợp lệ.');
      const state=scopedState(data);
      const result=report(state,period,selected);
      const staffMonth=url.searchParams.has('month')?checkedMonth(url.searchParams.get('month')):selected.slice(0,7);
      const staff=staffResults(state,staffMonth);
      const kind=url.searchParams.get('kind')||'revenue';
      if(!['revenue','inventory','staff'].includes(kind)) fail(400,'Loại báo cáo không hợp lệ.');
      if(path.endsWith('/xlsx')) {
        const buffer=reportXLSX(state,result,staff,kind,staffMonth);
        res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="Pegasus-'+kind+'-'+result.start+'.xlsx"','Cache-Control':'no-store'});
        return res.end(buffer);
      }
      if (path.endsWith('/pdf')) {
        const rows=reportRows(state,result,staff,kind);
        const pdf=kind==='revenue'?await revenuePDF(state.store,result):await tablePDF(state.store,rows.title,rows.headers,rows.rows,kind==='staff'?'Tháng '+staffMonth:'Tồn kho tại thời điểm xuất');
        res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="Pegasus-'+period+'-'+result.start+'.pdf"','Cache-Control':'no-store'});
        return res.end(pdf);
      }
      return reply(res,200,{...result,staff});
    }
    if (req.method==='POST') {
      const input=await body(req);
      if (!sessions.has(token)) fail(401,'Vui lòng đăng nhập.');
      const next=structuredClone(data);
      const stock=path.match(/^\/api\/inventory\/([A-Z0-9-]+)\/adjust$/);
      const order=path.match(/^\/api\/orders\/([A-Z0-9-]+)\/action$/);
      const request=path.match(/^\/api\/replenishments\/([A-Z0-9-]+)\/action$/);
      const promotion=path.match(/^\/api\/promotions\/([A-Z0-9-]+)\/applicability$/);
      if (stock) adjust(next,stock[1],input);
      else if (order) changeOrder(next,order[1],input,log);
      else if (path==='/api/replenishments') changeRequest(next,null,input,log);
      else if (request) changeRequest(next,request[1],input,log);
      else if (path==='/api/promotions') promo(next,input);
      else if (promotion) {
        const p=find(next.promotions,promotion[1]);
        if(p.scope!=='Store'||!ownRecord(next,p)) fail(403,'Chỉ được chỉnh chương trình của cửa hàng mình.');
        Object.assign(p,checkedApplicability(next,input),input.stackable===undefined?{}:checkedConditions(input));
        log(next,'Cập nhật phạm vi khuyến mãi',p.code+' · '+p.application);
      }
      else fail(404,'Không tìm thấy chức năng.');
      save(next);
      return reply(res,200,{ok:true});
    }
    fail(404,'Không tìm thấy chức năng.');
  } catch(error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) reply(res,error.status||500,{error:error.status?error.message:'Không thể xử lý yêu cầu.'});
  }
});
server.listen(port,host,()=>console.log('Pegasus SMW — http://'+host+':'+port));

export { server };
