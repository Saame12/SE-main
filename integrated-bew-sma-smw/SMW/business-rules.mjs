import { randomUUID } from 'node:crypto';
import { available } from './data-model.mjs';

const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const text=(value,max=300)=>{
  if(typeof value!=='string'||!value.trim()||value.trim().length>max) fail('Vui lòng nhập nội dung hợp lệ.',400);
  return value.trim();
};
export const paymentStatus=o=>o.paymentStatus||(o.refunded?'Refunded':o.paid?'Paid':'Pending');
export const ownRecord=(state,item)=>!item.storeId||item.storeId===state.store.id;
export function scopedState(state) {
  return {...state,orders:state.orders.filter(o=>ownRecord(state,o)),requests:state.requests.filter(r=>ownRecord(state,r)),
    employees:state.employees.filter(e=>ownRecord(state,e)),
    promotions:state.promotions.filter(p=>p.scope==='HQ'?(!p.storeIds?.length||p.storeIds.includes(state.store.id)):ownRecord(state,p))};
}
export function normalizeState(input) {
  const state=structuredClone(input);
  state.store.managerId ||= 'QL-001';
  if(state.schemaVersion===6) return state;
  const converted=[];
  for(const order of state.orders) {
    order.storeId ||= state.store.id;
    if(order.status==='Pending') order.status='Created';
    order.paymentStatus=paymentStatus(order);
    if(['Confirmed','Received'].includes(order.status)&&order.reserved) {
      for(const line of order.lines) {
        const p=state.products.find(p=>p.id===line.sku);
        if(!p||p.reserved<line.qty||p.onHand-line.qty<p.reserved-line.qty+p.blocked) fail('Không thể chuyển dữ liệu tồn kho của '+order.id+'. Cần đối soát số lượng giữ chỗ.',503);
        p.onHand-=line.qty;p.reserved-=line.qty;
      }
      order.reserved=false;
      converted.push(order.id);
    }
    order.stockDeducted=['Confirmed','Received','Finished'].includes(order.status);
  }
  for(const r of state.requests) {
    r.storeId ||= state.store.id;
    r.status=({Submitted:'Pending',Applied:'Approved'})[r.status]||r.status;
    if(r.status==='Rejected') r.rejectedAt ||= r.processedAt||r.date;
  }
  for(const p of state.promotions) if(p.scope==='Store') p.storeId ||= state.store.id;
  state.schemaVersion=6;
  state.audit.unshift({id:randomUUID(),date:new Date().toISOString(),actor:'Chuyển đổi dữ liệu v0.6',action:'Cập nhật quy tắc tồn kho',detail:'Chuyển trừ tồn từ Finished sang Confirmed cho đơn cũ: '+(converted.join(', ')||'không có đơn cần điều chỉnh')+'. Giữ nguyên snapshot và lịch sử đơn.'});
  return state;
}
function owned(state,list,id) {
  const record=list.find(item=>item.id===id&&ownRecord(state,item));
  if(!record) fail('Không tìm thấy dữ liệu của cửa hàng.',404);
  return record;
}
export function changeOrder(state,id,input,log) {
  const order=owned(state,state.orders,id),previous=order.status;
  let reference='';
  if(input.action==='accept') {
    if(order.channel!=='online'||previous!=='Created'||(order.method!=='COD'&&paymentStatus(order)!=='Paid')) fail('Đơn chưa đủ điều kiện xác nhận.');
    const staff=[...state.employees,{id:state.store.managerId||'QL-001',storeId:state.store.id}].find(e=>e.id===input.employee&&ownRecord(state,e)&&e.active!==false);
    if(!staff) fail('Nhân sự phụ trách không thuộc cửa hàng hoặc đã ngừng hoạt động.',400);
    if(!order.reserved) fail('Đơn không còn giữ chỗ tồn kho.');
    for(const line of order.lines) {
      const p=state.products.find(p=>p.id===line.sku);
      if(!p||p.reserved<line.qty||p.onHand-line.qty<p.reserved-line.qty+p.blocked) fail('Tồn kho hoặc số giữ chỗ không hợp lệ.');
    }
    for(const line of order.lines) {
      const p=state.products.find(p=>p.id===line.sku),before=p.onHand;
      line.cost=p.cost; p.onHand-=line.qty;p.reserved-=line.qty;
      log(state,'Trừ tồn khi xác nhận',order.id+' · '+p.id+' · '+before+' → '+p.onHand+' · giá vốn '+line.cost);
    }
    order.cost=order.lines.reduce((sum,l)=>sum+l.cost*l.qty,0);
    order.employee=staff.id;order.reserved=false;order.stockDeducted=true;
    order.status='Confirmed';order.confirmed=new Date().toISOString();
  } else if(input.action==='receive') {
    if(previous!=='Confirmed') fail('Chỉ xác nhận đã nhận từ đơn Confirmed.');
    reference=text(input.reference,180);order.status='Received';order.received=new Date().toISOString();
  } else if(input.action==='finish') {
    if(previous!=='Received'||!order.employee||!order.stockDeducted) fail('Cần xác nhận khách đã nhận hàng trước khi hoàn tất.');
    if(order.method!=='COD'&&paymentStatus(order)!=='Paid') fail('Đơn trả trước chưa thanh toán thành công.');
    reference=text(input.reference,180);
    order.paid=true;order.paymentStatus='Paid';order.status='Finished';order.finished=new Date().toISOString();
  } else if(input.action==='cancel') {
    if(!['Created','Confirmed','Received'].includes(previous)||(order.method==='COD'&&previous==='Received')) fail('COD không được hủy từ Received; đơn hoàn tất không được hủy.');
    reference=text(input.reference,180);
    for(const line of order.lines) {
      const p=state.products.find(p=>p.id===line.sku);
      if(!p||(order.reserved&&p.reserved<line.qty)) fail('Không thể hoàn tồn do số lượng giữ chỗ không hợp lệ.');
    }
    for(const line of order.lines) {
      const p=state.products.find(p=>p.id===line.sku),before=p.onHand;
      if(order.reserved) p.reserved-=line.qty;
      if(order.stockDeducted) p.onHand+=line.qty;
      log(state,'Hoàn tồn / giải phóng giữ chỗ',order.id+' · '+p.id+' · '+before+' → '+p.onHand);
    }
    if(paymentStatus(order)==='Paid') {order.refunded=true;order.paid=false;order.paymentStatus='Refunded';}
    order.reserved=false;order.stockDeducted=false;order.status='Cancelled';order.cancelled=new Date().toISOString();
  } else fail('Thao tác đơn hàng không hợp lệ.',400);
  log(state,'Cập nhật đơn hàng',id+' · '+previous+' → '+order.status+' · '+(reference||'Phụ trách '+order.employee));
}
export function retryAfter(state) {
  const times=state.requests.filter(r=>ownRecord(state,r)&&r.status==='Rejected').map(r=>Date.parse(r.rejectedAt||r.processedAt||r.date)).filter(Number.isFinite);
  const until=times.length?Math.max(...times)+30*60*1000:0;
  return until>Date.now()?new Date(until).toISOString():null;
}
export function changeRequest(state,id,input,log) {
  const current=id?owned(state,state.requests,id):null;
  if(current&&current.status!=='Pending') fail('Chỉ sửa hoặc hủy yêu cầu Pending. Kho tổng đã xem thì yêu cầu bị khóa.');
  if(current&&input.action==='cancel') {
    current.status='Cancelled';current.cancelledAt=new Date().toISOString();
    log(state,'Hủy yêu cầu bổ sung',current.id);return;
  }
  if(!current&&retryAfter(state)) fail('Chờ tối thiểu 30 phút từ lần bị từ chối. Có thể gửi lại lúc '+retryAfter(state));
  if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>state.products.length) fail('Chọn ít nhất một sản phẩm.',400);
  const used=new Set();
  const lines=input.lines.map(l=>{
    if(!state.products.some(p=>p.id===l?.sku)||used.has(l.sku)||!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>100000) fail('SKU trùng/không hợp lệ hoặc số lượng không hợp lệ.',400);
    used.add(l.sku);return {sku:l.sku,qty:l.qty};
  });
  const reason=text(input.reason);
  if(current) {Object.assign(current,{lines,reason,updatedAt:new Date().toISOString()});log(state,'Sửa yêu cầu bổ sung',current.id);}
  else {
    const request={id:'YC-'+randomUUID().slice(0,8).toUpperCase(),storeId:state.store.id,status:'Pending',date:new Date().toISOString(),createdBy:state.store.manager,reason,lines};
    state.requests.unshift(request);log(state,'Gửi yêu cầu bổ sung',request.id+' · '+reason);
  }
}
