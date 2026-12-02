const API_BASE=location.pathname.startsWith('/smw')?'/api/smw/':'/api/';
const icons = {
  brand:'<path d="M2 17 12 4l10 3-7 3 3 3-6 2-3 5-1-5Z"/><path d="m6 14 4-3m5-1 1-3"/>',
  home:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  store:'<path d="M3 10h18l-2-6H5l-2 6Zm1 0v10h16V10M9 20v-6h6v6"/>',
  box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10M7 5l10 4"/>',
  order:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h4M9 4V2m6 2V2"/>',
  users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
  tag:'<path d="M3 4h8l10 10-7 7L3 10V4Z"/><circle cx="7.5" cy="8" r="1"/>',
  report:'<path d="M3 3v18h18M8 16v-3m5 3V9m5 7V5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  exit:'<path d="M14 4H5v16h9m-4-8h11m-4-4 4 4-4 4"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  money:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.1m12 0h.1"/>',
  growth:'<path d="m3 17 6-6 4 4 8-9m-5 0h5v6"/>',
  online:'<path d="M3 4h2l3 12h10l3-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  chevron:'<path d="m9 6 6 6-6 6"/>',
  alert:'<path d="M12 3 2.5 20h19L12 3Zm0 6v5m0 3h.01"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>'
};
const icon = n=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+icons[n]+'</svg>';
const html = String.raw;
const esc = value=>String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const money = value=>new Intl.NumberFormat('vi-VN').format(value)+' ₫';
const number = value=>new Intl.NumberFormat('vi-VN').format(value);
const date = (value,time=false)=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh', dateStyle:'short',...(time?{timeStyle:'short'}:{})}).format(new Date(value));
const statuses={Created:'Chờ xác nhận',Confirmed:'Đã xác nhận',Received:'Đã nhận',Finished:'Hoàn tất',Cancelled:'Đã hủy',Rejected:'Đã từ chối',Pending:'Chờ kho tổng',UnderReview:'Kho tổng đang xem',Approved:'Đã cấp hàng'};
const method = {QR:'Chuyển khoản / QR',Credit:'Visa / Credit',COD:'COD',Cash:'Tiền mặt'};
const pageList = [
  ['dashboard','Tổng quan','home'],['orders','Đơn hàng','order'],['inventory','Tồn kho','box'],
  ['returns','Đổi / trả hàng','box'],['requests','Yêu cầu bổ sung','store'],['staff','Nhân viên & KPI','users'],['promotions','Khuyến mãi','tag'],
  ['reports','Báo cáo','report'],['audit','Nhật ký hoạt động','clock']
];
const app=document.querySelector('#app');
const dialog=document.querySelector('#dialog');
const toast=document.querySelector('#toast');
let data;
let view='dashboard';
let selectedMonth='';
let selectedDate='';
let orderChannel='all';
let period='month';
let dashboard;
let search='';
let filter='all';
let promotionFilters={status:'all',scope:'all',application:'any'};
let toastTimer;
let reportEpoch=0;

async function api(path, payload) {
  const result=await fetch(API_BASE+path,payload===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const json=await result.json();
  if (!result.ok) throw Object.assign(new Error(json.error),{status:result.status});
  return json;
}
function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent=message;
  toastTimer=setTimeout(()=>{toast.textContent='';},4000);
}
async function load() {
  data=await api('state');
  selectedMonth ||= data.today.slice(0,7);
  selectedDate ||= data.today;
  await loadReport();
}
async function loadReport() {
  const epoch=++reportEpoch;
  const next=await api('report?'+new URLSearchParams({period,month:selectedMonth,date:selectedDate}));
  if (epoch!==reportEpoch) return false;
  dashboard=next;
  return true;
}
function errorMessage(error) {
  if (error.status===401) {
    if (dialog.open) dialog.close();
    showLogin();
  }
  notify(error.message);
}
const badge=status=>'<span class="badge '+esc(status)+'">'+esc(statuses[status]||status)+'</span>';
const btn=(label,action,{id='',className='',iconName=''}={})=>html`<button type="button" class="btn ${className}" data-action="${action}" data-id="${esc(id)}">${iconName?icon(iconName):''}${esc(label)}</button>`;
const empty=(cols,message)=>html`<tr><td class="empty" colspan="${cols}">${esc(message)}</td></tr>`;
const table=(headers,rows)=>html`<div class="scroll"><table><thead><tr>${headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
const panelHead=(title,action='')=>html`<div class="panel-head"><h2>${esc(title)}</h2>${action}</div>`;
const head=(title,description,controls='')=>html`<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(description)}</p></div>${controls}</div>`;
const logo=html`<div class="brand-mark">${icon('brand')}</div>`;
const employee = id=>id===(data.store.managerId||'QL-001')?data.store.manager:data.employees.find(e=>e.id===id)?.name || '—';

function showLogin() {
  app.innerHTML=html`<main class="login"><section class="panel">${logo}<h1>Quản lý cửa hàng</h1>
  <form class="form" id="login"><label>Email quản lý<input type="email" name="username" autocomplete="username" required></label>
  <label>Mật khẩu<input type="password" name="password" autocomplete="current-password" required></label>
  <button class="btn primary">Đăng nhập</button><div class="form-error" aria-live="polite"></div></form>

  <p class="form-note">Tài khoản quản lý được cấp trong cơ sở dữ liệu chung</p></section></main>`;
  app.querySelector('#login').addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const submit=form.querySelector('button');
    submit.disabled=true;
    try {
      await api('login',Object.fromEntries(new FormData(form)));
      view='dashboard'; search=''; filter='all';
      await load();
      render();
    } catch(error) {
      form.querySelector('.form-error').textContent=error.message;
    } finally {
      submit.disabled=false;
    }
  });
}
function render() {
  const title=pageList.find(p=>p[0]===view)[1];
  app.innerHTML=html`<div class="shell">
  <aside class="sidebar">
    <div class="brand">${logo}<div><strong>Pegasus</strong><small>Quản lý cửa hàng</small></div></div>
    <div class="store-card"><span class="icon">${icon('store')}</span><div><strong>${esc(data.store.name)}</strong><small>${esc(data.store.id)}</small></div></div>
    <nav class="nav" aria-label="Điều hướng chính"><div class="nav-title">Cửa hàng</div>${pageList.map(([key,label,symbol])=>html`<button type="button" class="${key===view?'active':''}" ${key===view?'aria-current="page"':''} data-action="nav" data-id="${key}">${icon(symbol)}${label}</button>`).join('')}</nav>
    <div class="account"><span class="avatar">NA</span><div><strong>${esc(data.store.manager)}</strong><small>Quản lý cửa hàng</small></div><button type="button" data-action="logout" title="Đăng xuất" aria-label="Đăng xuất">${icon('exit')}</button></div>
  </aside>
  <div class="workspace"><header class="topbar"><span class="breadcrumb">Cửa hàng &nbsp; / &nbsp; <b>${title}</b></span><span class="today">${icon('calendar')}${date(data.today)}</span></header>
  <main id="main" class="content"></main></div></div>`;
  renderPage();
}
function renderPage() {
  document.querySelector('#main').innerHTML=({dashboard:overview,orders:ordersPage,inventory:inventoryPage,
    returns:returnsPage,requests:requestsPage,staff:staffPage,promotions:promotionsPage,reports:reportsPage,audit:auditPage})[view]();
}
function setView(next,initialFilter='all') {
  view=next; filter=initialFilter; search=''; orderChannel='all';
  render();
  window.scrollTo({top:0});
}
function timeControls(includePeriod=true) {
  const year=selectedMonth.slice(0,4);
  const quarter=Math.ceil(Number(selectedMonth.slice(5,7))/3);
  const picker=!includePeriod||period==='month'?html`<input type="month" id="report-month" aria-label="Chọn tháng báo cáo" value="${esc(selectedMonth)}" min="2000-01" max="2099-12">`:
    period==='day'?html`<input type="date" id="report-date" aria-label="Chọn ngày báo cáo" value="${esc(selectedDate)}" min="2000-01-01" max="2099-12-31">`:
    html`${period==='quarter'?html`<select id="report-quarter" aria-label="Chọn quý">${[1,2,3,4].map(q=>html`<option value="${q}" ${q===quarter?'selected':''}>Quý ${q}</option>`).join('')}</select>`:''}<input type="number" id="report-year" aria-label="Chọn năm báo cáo" value="${year}" min="2000" max="2099" step="1">`;
  return html`<div class="controls">${includePeriod?html`<div class="period" aria-label="Kỳ báo cáo">${[['day','Ngày'],['month','Tháng'],['quarter','Quý'],['year','Năm']].map(([key,label])=>html`<button type="button" data-action="period" data-id="${key}" aria-pressed="${period===key}">${label}</button>`).join('')}</div>`:''}${picker}</div>`;
}
function periodLabel() {
  if(period==='day') return 'Ngày '+date(dashboard.start);
  if(period==='month') return 'Tháng '+Number(dashboard.start.slice(5,7))+'/'+dashboard.start.slice(0,4);
  if(period==='quarter') return 'Quý '+Math.ceil(Number(dashboard.start.slice(5,7))/3)+'/'+dashboard.start.slice(0,4);
  return 'Năm '+dashboard.start.slice(0,4);
}
const reportNote=()=>html`<div class="report-context"><strong>${periodLabel()}</strong><span>Đơn hoàn tất · Giờ Việt Nam · Chưa trừ chi phí vận hành</span></div>`;
function stats() {
  const margin=dashboard.revenue ? (dashboard.profit/dashboard.revenue*100).toFixed(1).replace('.',',') : '0';
  const metrics=[
    ['Doanh thu thuần',money(dashboard.revenue),'Sau giảm giá/hoàn tiền, không VAT/phí giao hàng','money','amber'],
    ['Lợi nhuận gộp',dashboard.costComplete===false?'Chưa đủ giá vốn':money(dashboard.profit),dashboard.costComplete===false?'Đơn cũ thiếu snapshot giá vốn':'Biên lợi nhuận '+margin+'%','growth','green'],
    ['Đơn hoàn tất',number(dashboard.count),'Online và tại quầy','order','blue'],
    ['Doanh thu online',money(dashboard.online),'Đơn trực tuyến hoàn tất','online','violet']
  ];
  return html`<div class="stats">${metrics.map(([label,value,sub,symbol,color])=>html`<article class="panel metric"><div class="metric-top">${label}<span class="icon ${color}">${icon(symbol)}</span></div><strong>${value}</strong><small>${sub}</small></article>`).join('')}</div>`;
}
function chart(result=dashboard,kind=period,title='Doanh thu theo '+({day:'giờ',month:'ngày',quarter:'tháng',year:'tháng'})[period]) {
  const labels=[];
  const end=new Date(result.end+'T00:00:00Z');
  if(kind==='day') for(let h=0;h<24;h++) labels.push(String(h).padStart(2,'0'));
  for (const cursor=new Date(result.start+'T00:00:00Z');kind!=='day'&&cursor<end;) {
    const key=cursor.toISOString();
    labels.push(kind==='month'?key.slice(0,10):key.slice(0,7));
    if (kind==='month') cursor.setUTCDate(cursor.getUTCDate()+1);
    else cursor.setUTCMonth(cursor.getUTCMonth()+1);
  }
  const values=labels.map(label=>result.series[label]||0);
  const top=Math.max(1000000,Math.ceil(Math.max(...values)/5000000)*5000000);
  const y=value=>168-value/top*129;
  const x=i=>52+i*548/Math.max(1,values.length-1);
  const line=values.map((v,i)=>x(i)+','+y(v)).join(' ');
  const show=labels.map((_,i)=>i).filter(i=>i===labels.length-1||i%(kind==='month'?7:kind==='day'?4:kind==='year'?2:1)===0);
  const axis=[1,.75,.5,.25,0].map(n=>html`<path d="M51 ${y(top*n)}H601" stroke="#e8edf4"/><text x="44" y="${y(top*n)+4}" text-anchor="end">${number(top*n/1e6)} tr</text>`).join('');
  const ticks=show.map(i=>html`<text x="${x(i)}" y="190" text-anchor="middle">${kind==='day'?labels[i]+'h':kind==='month'?labels[i].slice(8):'T'+Number(labels[i].slice(5,7))}</text>`).join('');
  return html`<article class="panel"><div class="panel-head"><div><h2>${esc(title)}</h2><p>${money(result.revenue)} · ${result.count} đơn hoàn tất</p></div><span class="chart-key"><span class="dot"></span> Doanh thu</span></div>
  <div class="chart"><svg viewBox="0 22 625 177" role="img" aria-label="${esc(title)}, tổng ${money(result.revenue)}">
  ${axis}<polygon points="${x(0)},168 ${line} ${x(values.length-1)},168" fill="#f4ba66" fill-opacity=".18"/><polyline points="${line}" fill="none" stroke="#b96d16" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${values.map((v,i)=>html`<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="#b96d16"><title>${labels[i]}: ${money(v)}</title></circle>`).join('')}${ticks}</svg></div>${!result.count?'<p class="chart-empty">Chưa có doanh thu trong kỳ này.</p>':''}</article>`;
}
function quarterCharts() {
  if(period!=='quarter') return '';
  return html`<section class="quarter-section"><div class="section-heading"><h2>Doanh thu từng quý / ${dashboard.start.slice(0,4)}</h2><p>Mỗi biểu đồ thể hiện ba tháng của một quý. Quý đang chọn được đánh dấu.</p></div><div class="quarter-grid">${dashboard.quarters.map(q=>html`<div class="${q.start===dashboard.start?'selected-quarter':''}">${chart(q,'quarter','Quý '+q.quarter+'/'+q.start.slice(0,4))}</div>`).join('')}</div></section>`;
}
function queue() {
  const items=[
    [data.orders.filter(o=>o.status==='Created').length,'Đơn chờ xác nhận','order','blue','orders','Created'],
    [data.products.filter(p=>p.alert).length,'SKU tạm hết hàng','alert','amber','inventory','alert'],
    [data.requests.filter(r=>['Pending','UnderReview'].includes(r.status)).length,'Yêu cầu chờ kho tổng','box','violet','requests','open']
  ];
  return html`<article class="panel">${panelHead('Cần xử lý')}<div class="queue">${items.map(([count,label,symbol,color,page,status])=>html`<button type="button" data-action="queue" data-id="${page}:${status}"><span class="icon ${color}">${icon(symbol)}</span><span>${label}</span><b>${count}</b>${icon('chevron')}</button>`).join('')}</div></article>`;
}
function renderOrders(orders,completed=false) {
  return table(['Mã đơn','Khách hàng','Kênh bán / thanh toán','Trạng thái','Tổng tiền',''],orders.map(order=>html`<tr>
    <td><strong>${esc(order.id)}</strong><small>${completed?'Hoàn tất: ':''}${date(completed?order.finished:order.created)}</small></td><td>${esc(order.customer)}</td>
    <td>${order.channel==='online'?'Online':'Tại quầy'}<small>${esc(method[order.method]||order.method)}</small></td><td>${badge(order.status)}</td>
    <td class="money">${money(order.total)}</td><td>${btn('Chi tiết','order',{id:order.id})}</td>
  </tr>`).join('')||empty(6,'Không có đơn hàng phù hợp.'));
}
function overview() {
  const ids=dashboard.orders.map(o=>o.id);
  const orders=ids.slice(0,5).map(id=>data.orders.find(o=>o.id===id));
  return head('Tổng quan cửa hàng',data.store.name+' · Hoạt động bán hàng và tồn kho',html`<div class="controls">${timeControls()}${btn('Xuất PDF','export-pdf',{iconName:'report',className:'primary'})}</div>`)+
    reportNote()+stats()+'<div class="insights">'+chart()+queue()+'</div>'+quarterCharts()+'<section class="panel">'+
    panelHead('Đơn hoàn tất trong kỳ · '+number(dashboard.count),btn('Xem đơn hàng','nav',{id:'orders',className:'link'}))+renderOrders(orders,true)+'</section><p class="section-note live-note">Mục Cần xử lý hiển thị tình trạng hiện tại của toàn cửa hàng.</p>';
}
const option = ([value,label])=>html`<option value="${esc(value)}" ${value===filter?'selected':''}>${esc(label)}</option>`;
function tools(placeholder,options) {
  return html`<div class="tools">${placeholder?html`<input id="search" type="search" aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}" value="${esc(search)}">`:''}
  ${options.length?html`<select id="filter" aria-label="Lọc trạng thái">${options.map(option).join('')}</select>`:''}</div>`;
}
const matches=(...fields)=>fields.join(' ').toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'));
function ordersPage() {
  const list=data.orders.filter(o=>(filter==='all'||o.status===filter)&&(orderChannel==='all'||o.channel===orderChannel)&&matches(o.id,o.customer,employee(o.employee)));
  return head('Đơn hàng','Tiếp nhận và theo dõi đơn thuộc cửa hàng.')+
    '<section class="panel">'+tools('Tìm mã đơn, khách hàng…',[['all','Tất cả trạng thái'],...Object.entries(statuses).slice(0,5)])+
    html`<div class="channel-filter"><label for="order-channel">Hình thức thanh toán / giao dịch</label><select id="order-channel"><option value="all">Online và tại quầy</option><option value="online" ${orderChannel==='online'?'selected':''}>Online</option><option value="offline" ${orderChannel==='offline'?'selected':''}>Tại quầy</option></select><span id="order-count">${list.length} đơn phù hợp · Phân loại theo kênh đơn hàng</span></div>`+
    '<div id="results">'+renderOrders(list)+'</div></section>';
}
function inventoryPage() {
  const rows=data.products.filter(p=>matches(p.id,p.name,p.category)&&(filter!=='alert'||p.alert)).map(p=>html`<tr>
    <td><strong>${esc(p.name)}</strong><small>${esc(p.id)} · ${esc(p.category)}</small></td>
    <td>${number(p.onHand)}</td><td>${number(p.reserved)}</td><td>${number(p.blocked)}</td><td><strong>${number(p.available)}</strong></td>
    <td>${p.alert?'<span class="badge alert">Tạm hết hàng</span><small>OnHand = 0</small>': '<span class="badge '+(p.canSellOffline?'live':'')+'">'+(p.canSellOffline?'Có thể bán':'Tạm hết hàng')+'</span>'+(!p.canSellOffline?'<small>Tồn đã được giữ chỗ hoặc bị khóa</small>':'')}</td>
    <td>${btn('Điều chỉnh','adjust',{id:p.id})}</td></tr>`).join('');
  return head('Tồn kho','Kiểm tra số lượng và lưu lý do cho mọi điều chỉnh.',html`<div class="actions">${btn('Xuất PDF','export-data',{id:'inventory:pdf'})}${btn('Xuất Excel','export-data',{id:'inventory:xlsx'})}${btn('Yêu cầu bổ sung','request',{className:'primary',iconName:'plus'})}</div>`)+
    '<section class="panel">'+tools('Tìm SKU hoặc sản phẩm…',[['all','Tất cả SKU'],['alert','Tạm hết hàng']])+
    '<div id="results">'+table(['Sản phẩm','Thực tế','Giữ chỗ','Bị khóa','Khả dụng','Trạng thái',''],rows||empty(7,'Không có sản phẩm phù hợp.'))+'</div></section>';
}
async function sharedApi(path,method,body) {
  const response=await fetch('/api/manager/'+path,{method,headers:{'Content-Type':'application/json','X-Session-Scope':'manager'},body:JSON.stringify(body)});
  const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error),{status:response.status});return value;
}
const returnLabels={requested:'Mới tiếp nhận',under_review:'Đang kiểm tra',approved:'Đã duyệt',item_received:'Đã nhận / kiểm hàng',completed:'Đã hoàn tất',rejected:'Đã từ chối'};
function returnsPage() {
  if(!data.shared)return head('Đổi / trả hàng','Chạy chế độ tích hợp để dùng quy trình đổi/trả trên cơ sở dữ liệu chung.');
  const cases=data.orders.flatMap(order=>(order.returns||[]).map(item=>({...item,order})));
  const next={requested:'under_review',under_review:'approved',approved:'item_received',item_received:'completed'};
  return head('Đổi / trả hàng','Tiếp nhận tại cửa hàng gốc, trong 7 ngày lịch sau khi đơn hoàn tất.',btn('Tra cứu đơn gốc','nav',{id:'orders'}))+
    '<p class="section-note">Trình tự: tiếp nhận → kiểm tra → duyệt → thực nhận và kiểm hàng → hoàn tất thu/hoàn chênh lệch. Không sửa lịch sử đơn gốc.</p><section class="panel">'+
    table(['Hồ sơ / đơn gốc','Sản phẩm / lý do','Trạng thái','Loại xử lý','Thao tác'],cases.map(c=>html`<tr><td><strong>#${c.id} · ${esc(c.order.id)}</strong><small>${esc(c.order.customer)}</small></td><td>${c.lines.map(l=>esc(l.name)+' × '+l.quantity).join('<br>')}<small>${esc(c.reason)} ${esc(c.decision_note||'')}</small></td><td>${esc(returnLabels[c.status]||c.status)}</td><td>${c.replacement_product_id?'Đổi sản phẩm':'Trả hàng'}<small>Giá trị nhận lại: ${money(c.lines.reduce((sum,l)=>sum+Number(l.refund_amount),0))}</small></td><td>${next[c.status]?btn(returnLabels[next[c.status]],'return-action',{id:c.id+':'+next[c.status]}):''}${c.status==='under_review'?btn('Từ chối','return-action',{id:c.id+':rejected',className:'danger'}):''}</td></tr>`).join('')||empty(5,'Chưa có hồ sơ đổi / trả. Chọn đơn hoàn tất để tiếp nhận.'))+'</section>';
}
function createReturn(id) {
  const order=data.orders.find(o=>o.id===id);
  const remaining=line=>line.qty-(order.returns||[]).filter(r=>r.status!=='rejected').flatMap(r=>r.lines).filter(l=>l.order_item_id===line.id).reduce((s,l)=>s+l.quantity,0);
  formModal('Tiếp nhận đổi / trả · '+id,html`<p class="form-note">Khách mang hàng đến cửa hàng đã xử lý đơn. Nhập số lượng nhận lại; để 0 ở dòng không trả. Máy chủ kiểm tra thời hạn và số lượng còn đủ điều kiện.</p>
    ${order.lines.map(line=>html`<label>${esc(line.sku)} · ${esc(line.name)} (còn tối đa ${remaining(line)})<input name="return-${line.id}" type="number" min="0" max="${remaining(line)}" value="0" required></label>`).join('')}
    <label>Lý do<textarea name="reason" maxlength="255" required></textarea></label><label>SKU thay thế (để trống nếu trả hàng)<select name="replacement"><option value="">Trả hàng / hoàn tiền</option>${data.products.filter(p=>p.active&&p.available>0).map(p=>html`<option value="${p.dbId}">${esc(p.id)} · ${esc(p.name)} · ${money(p.price)}</option>`).join('')}</select></label><label>Số lượng thay thế<input type="number" name="replacementQty" min="1" max="100" value="1"></label>`,'Tiếp nhận',f=>{
    const lines=order.lines.map(l=>({id:l.id,quantity:Number(f.get('return-'+l.id))})).filter(l=>l.quantity>0);
    return sharedApi('orders/'+order.dbId+'/returns','POST',{reason:f.get('reason'),lines,...(f.get('replacement')?{replacement_product_id:Number(f.get('replacement')),replacement_quantity:Number(f.get('replacementQty'))}:{})});
  });
}
function updateReturn(key) {
  const [id,status]=key.split(':');const record=data.orders.flatMap(o=>o.returns||[]).find(r=>String(r.id)===id);
  const inspection=status==='item_received'?record.lines.map(l=>html`<label class="check-option"><input type="checkbox" name="sellable-${l.order_item_id}" checked>${esc(l.name)}: đủ điều kiện bán lại (bỏ chọn nếu lỗi/hỏng, đưa vào Blocked)</label>`).join('')+'<label class="check-option"><input type="checkbox" name="received" required>Đã thực nhận và kiểm tra vật lý tất cả dòng hàng.</label>':'';
  const payment=status==='completed'?'<label class="check-option"><input type="checkbox" name="payment" required>Đã xử lý thu bù / hoàn tiền chênh lệch (COD thủ công, Visa/QR mô phỏng).</label>':'';
  formModal(returnLabels[status]+' · #'+id,html`${inspection}${payment}<label>${status==='rejected'?'Lý do từ chối':'Ghi chú xác minh'}<textarea name="note" maxlength="255" ${status==='rejected'?'required':''}></textarea></label>`,'Lưu xử lý',f=>sharedApi('returns/'+id,'PATCH',{status,note:f.get('note'),inspection:Object.fromEntries(record.lines.map(l=>[l.order_item_id,f.has('sellable-'+l.order_item_id)])),refund_confirmed:f.has('payment')}));
}
function requestsPage() {
  const rows=data.requests.filter(r=>filter==='all'||r.status===filter||(filter==='open'&&['Pending','UnderReview'].includes(r.status))).map(r=>html`<tr><td><strong>${esc(r.id)}</strong><small>${date(r.date,true)}</small></td>
    <td>${r.lines.map(l=>esc(l.sku)+' × '+number(l.qty)).join('<br>')}</td><td>${esc(r.reason)}${r.rejectionReason?'<small>Từ chối: '+esc(r.rejectionReason)+'</small>':''}</td><td>${badge(r.status)}</td><td>${btn('Chi tiết','request-details',{id:r.id})}${r.status==='Pending'?btn('Sửa','request-edit',{id:r.id})+btn('Hủy','request-cancel',{id:r.id}):''}</td></tr>`).join('');
  return head('Yêu cầu bổ sung','Theo dõi cấp hàng toàn bộ từ kho tổng; chỉ sửa/hủy khi còn chờ.',btn('Tạo yêu cầu','request',{className:'primary',iconName:'plus'}))+
    (data.requestRetryAt?html`<p class="section-note">Có thể gửi yêu cầu mới từ ${date(data.requestRetryAt,true)} (30 phút sau lần từ chối gần nhất).</p>`:'')+
    '<section class="panel">'+tools('',[['all','Tất cả trạng thái'],['open','Đang chờ xử lý'],['Pending','Chờ kho tổng'],['UnderReview','Kho tổng đang xem'],['Approved','Đã cấp hàng'],['Rejected','Đã từ chối'],['Cancelled','Đã hủy']])+
    table(['Yêu cầu','SKU / số lượng','Lý do','Trạng thái','Thao tác'],rows||empty(5,'Không có yêu cầu phù hợp.'))+'</section>';
}
function requestDetails(id) {
  const r=data.requests.find(r=>r.id===id);
  const retry=r.status==='Rejected'&&r.rejectedAt?new Date(Date.parse(r.rejectedAt)+1800000).toISOString():null;
  modal('Yêu cầu '+r.id,html`<dl><dt>Trạng thái</dt><dd>${badge(r.status)}</dd><dt>Người tạo</dt><dd>${esc(r.createdBy||data.store.manager)}</dd><dt>Thời điểm tạo</dt><dd>${date(r.date,true)}</dd></dl><p class="form-note">${esc(r.reason)}</p>
    ${table(['SKU','Sản phẩm','Số lượng'],r.lines.map(l=>html`<tr><td>${esc(l.sku)}</td><td>${esc(data.products.find(p=>p.id===l.sku)?.name||'—')}</td><td>${l.qty}</td></tr>`).join(''))}
    ${r.status==='UnderReview'?'<p class="section-note">Kho tổng đã mở yêu cầu. Yêu cầu bị khóa sửa/hủy.</p>':''}
    ${r.status==='Approved'?'<p class="section-note">Đã cấp đủ các dòng hàng và cập nhật tồn cửa hàng.</p>':''}
    ${r.status==='Rejected'?html`<p class="form-note">Lý do từ chối: ${esc(r.rejectionReason||'Chưa có ghi chú từ kho tổng.')}<br>SKU thiếu: ${esc(r.rejected?.join(', ')||'Chưa ghi nhận')}<br>${retry?'Có thể gửi lại từ '+date(retry,true):'Chưa có thời điểm từ chối.'}</p>`:''}
    <div class="actions">${r.status==='Pending'?btn('Sửa yêu cầu','request-edit',{id:r.id})+btn('Hủy yêu cầu','request-cancel',{id:r.id}):''}${btn('Đóng','close')}</div>`);
}
function cancelRequest(id) {
  formModal('Hủy yêu cầu '+id,'<p class="form-note">Hủy yêu cầu đang chờ kho tổng. Yêu cầu đã được kho xem sẽ không thể hủy.</p>','Hủy yêu cầu',()=>api('replenishments/'+id+'/action',{action:'cancel'}));
}
function staffPage() {
  const rows=dashboard.staff.map(e=>html`<tr><td><strong>${esc(e.name)}</strong><small>${esc(e.manager?'Quản lý cửa hàng':e.id)}</small></td><td class="money">${money(e.actual)}<small>Mục tiêu: ${money(e.target)}</small></td><td><strong>${number(Math.round(e.attained*100))}%</strong><div class="progress" aria-hidden="true"><span style="width:${Math.min(100,e.attained*100)}%"></span></div></td><td class="money">${money(e.base)}</td><td class="money"><strong>${money(e.commission)}</strong></td></tr>`).join('');
  return head('Nhân viên & KPI','KPI cá nhân theo doanh thu bill hoàn tất trong tháng.',html`<div class="actions">${timeControls(false)}${btn('Xuất PDF','export-data',{id:'staff:pdf'})}${btn('Xuất Excel','export-data',{id:'staff:xlsx'})}</div>`)+
    '<p class="section-note">Nhân viên: 150 triệu/tháng; quản lý: 100 triệu/tháng. Chỉ tính bill Finished được gán riêng, sau giảm giá, trước VAT/phí giao hàng. Doanh thu toàn cửa hàng chỉ dùng cho phần thưởng quản lý.</p><section class="panel">'+
    table(['Nhân sự','Doanh thu cá nhân / mục tiêu','Hoàn thành','Hoa hồng cơ sở 5%','Hoa hồng được nhận'],rows)+'</section>'+html`<details class="panel policy-note"><summary>Cách tính hoa hồng</summary><p>Nhân viên: dưới 80% KPI nhận 0; từ 80% đến dưới 100% nhận 50% mức cơ sở; từ 100% nhận 100% mức cơ sở.</p><p>Quản lý: dưới 80% nhận 75% mức cơ sở; từ 80% đến dưới 100% nhận 50% mức cơ sở + 1% doanh thu cửa hàng; từ 100% nhận mức cơ sở + 2% doanh thu cửa hàng. Các mức thay thế nhau.</p></details>`;
}
function promotionsPage() {
  const list=data.promotions.filter(p=>
    (promotionFilters.status==='all'||promotionStatus(p)===promotionFilters.status)&&
    (promotionFilters.scope==='all'||p.scope===promotionFilters.scope)&&
    (promotionFilters.application==='any'||(p.application||'unspecified')===promotionFilters.application)&&
    matches(p.name,p.code,p.description,...(p.categories||[]),...(p.applicableCategories||[]),...(p.applicableProducts||[]).flatMap(product=>[product.id,product.name])));
  const select=(id,label,value,options)=>html`<label>${label}<select id="${id}" data-promotion-filter="${id.replace('promo-','')}">${options.map(([key,text])=>html`<option value="${key}" ${key===value?'selected':''}>${text}</option>`).join('')}</select></label>`;
  return head('Khuyến mãi','Theo dõi chương trình HQ và tạo ưu đãi riêng của cửa hàng.',btn('Tạo khuyến mãi','promotion',{className:'primary',iconName:'plus'}))+
    html`<section class="panel promotion-tools" aria-label="Tìm kiếm và lọc khuyến mãi"><div class="promotion-filters"><label class="promotion-search">Tìm kiếm<input id="search" type="search" placeholder="Tên, mã, nội dung, danh mục hoặc sản phẩm…" value="${esc(search)}"></label>
    ${select('promo-status','Trạng thái',promotionFilters.status,[['all','Tất cả trạng thái'],['Đang áp dụng','Đang áp dụng'],['Sắp diễn ra','Sắp diễn ra'],['Đã hết hạn','Đã hết hạn'],['Ngừng áp dụng','Ngừng áp dụng']])}
    ${select('promo-scope','Đơn vị ban hành',promotionFilters.scope,[['all','Tất cả đơn vị'],['HQ','Trụ sở chính'],['Store','Cửa hàng']])}
    ${select('promo-application','Phạm vi sản phẩm',promotionFilters.application,[['any','Tất cả phạm vi'],['all','Tất cả sản phẩm'],['categories','Theo danh mục / loại'],['products','Sản phẩm cụ thể'],['unspecified','Chưa cấu hình']])}
    ${btn('Xóa bộ lọc','promotion-reset')}</div><p id="promotion-count" role="status" aria-live="polite">Hiển thị ${list.length} / ${data.promotions.length} khuyến mãi</p></section>`+
    '<div id="results" class="promo-grid">'+list.map(p=>{
      const state=promotionStatus(p);
      return html`<article class="panel promo"><div class="controls"><span class="badge">${p.scope==='HQ'?'Trụ sở chính':'Cửa hàng'}</span><span class="badge ${state==='Đang áp dụng'?'live':''}">${state}</span></div>
      <h2>${esc(p.name)}</h2><strong>${esc(p.code)} · Giảm ${p.rate}%</strong><p>${date(p.start)} – ${date(p.end)}</p><p><b>Phạm vi:</b> ${p.scope==='HQ'?'Chương trình trụ sở chính':esc(data.store.name)}<br>${esc(promotionScope(p))}</p>${btn('Xem chi tiết','promotion-details',{id:p.id,iconName:'chevron'})}</article>`;
    }).join('')+(list.length?'':html`<div class="panel promotion-empty"><h2>Không tìm thấy khuyến mãi phù hợp</h2><p>Thử từ khóa khác hoặc xóa bộ lọc để xem tất cả chương trình.</p>${btn('Xóa bộ lọc','promotion-reset')}</div>`)+'</div>';
}
const promotionStatus=p=>p.active===false?'Ngừng áp dụng':p.start>data.today?'Sắp diễn ra':p.end<data.today?'Đã hết hạn':'Đang áp dụng';
function promotionScope(p) {
  if(p.application==='all') return 'Tất cả sản phẩm · '+p.applicableProducts.length+' SKU';
  if(p.application==='categories') return 'Danh mục: '+p.categories.join(', ')+' · '+p.applicableProducts.length+' SKU';
  if(p.application==='products') return p.applicableProducts.length+' sản phẩm được chọn';
  return 'Chưa cấu hình danh mục / sản phẩm áp dụng';
}
async function promotionDetails(id) {
  if(data.shared)data=await api('state');
  const p=data.promotions.find(p=>p.id===id);
  modal('Chi tiết khuyến mãi',html`<div class="promotion-title"><span class="badge ${promotionStatus(p)==='Đang áp dụng'?'live':''}">${promotionStatus(p)}</span><h3>${esc(p.name)}</h3><strong>${esc(p.code)} · Giảm ${p.rate}%</strong></div>
    <dl><dt>Đơn vị ban hành</dt><dd>${p.scope==='HQ'?'Trụ sở chính':esc(data.store.name)}</dd><dt>Thời hạn (hết ngày)</dt><dd>${date(p.start)} – ${date(p.end)}</dd></dl>
    <h3>Cộng dồn và đối tượng khách hàng</h3><p class="form-note">${p.stackable===undefined?'Chưa cấu hình cộng dồn':p.stackable?'Cho phép cộng dồn':'Không cho phép cộng dồn'}<br>${esc(conditionSummary(p))}</p><p class="form-note">Doanh nghiệp áp dụng trước cửa hàng; giảm tiếp trên giá trị còn lại. Online kiểm tra hồ sơ, tại quầy nhân viên xác minh giấy tờ.</p><h3>Điều kiện áp dụng</h3><p class="form-note">${esc(p.description||'Chưa có điều kiện bổ sung.')}</p>
    <h3>Danh mục / loại sản phẩm</h3><p class="form-note">${esc(promotionScope(p))}</p><div class="controls">${p.applicableCategories.map(c=>html`<span class="badge">${esc(c)}</span>`).join('')}</div>
    <h3>Sản phẩm áp dụng mã ${esc(p.code)}</h3>${table(['SKU / sản phẩm','Danh mục','Mã áp dụng'],p.applicableProducts.map(product=>html`<tr><td><strong>${esc(product.name)}</strong><small>${esc(product.id)}</small></td><td>${esc(product.category)}</td><td>${esc(p.code)}</td></tr>`).join('')||empty(3,p.application==='unspecified'?'Dữ liệu cũ chưa lưu danh mục/SKU. Cần cập nhật phạm vi để xem sản phẩm áp dụng.':'Không có sản phẩm phù hợp.'))}
    <div class="actions">${p.scope==='Store'?btn('Sửa phạm vi / điều kiện','promotion-scope',{id:p.id}):'<span class="form-note">Chương trình doanh nghiệp chỉ xem tại cửa hàng.</span>'}${btn('Đóng','close')}</div>`);
}
function applicabilityFields(p={application:'all'}) {
  return html`<fieldset class="applicability"><legend>Phạm vi sản phẩm</legend><label>Áp dụng cho<select name="application" id="promotion-application" required><option value="">Chọn phạm vi</option>${[['all','Tất cả sản phẩm'],['categories','Theo danh mục / loại'],['products','Sản phẩm cụ thể']].map(([value,label])=>html`<option value="${value}" ${p.application===value?'selected':''}>${label}</option>`).join('')}</select></label>
    <div id="scope-categories" ${p.application!=='categories'?'hidden':''}><p class="form-note">Chọn danh mục (bao gồm các sản phẩm thuộc danh mục).</p>${[...new Set(data.products.map(item=>item.category))].map(c=>html`<label class="check-option"><input type="checkbox" name="categories" value="${esc(c)}" ${p.categories?.includes(c)?'checked':''}>${esc(c)}</label>`).join('')}</div>
    <div id="scope-products" ${p.application!=='products'?'hidden':''}><p class="form-note">Chọn các sản phẩm được sử dụng mã.</p>${data.products.map(item=>html`<label class="check-option"><input type="checkbox" name="productIds" value="${esc(item.id)}" ${p.productIds?.includes(item.id)?'checked':''}>${esc(item.id)} · ${esc(item.name)}</label>`).join('')}</div></fieldset>`;
}
const applicabilityInput=f=>({application:f.get('application'),categories:f.getAll('categories'),productIds:f.getAll('productIds')});
function editPromotionScope(id) {
  const p=data.promotions.find(p=>p.id===id);
  formModal('Phạm vi và điều kiện · '+p.code,applicabilityFields(p)+conditionFields(p),'Lưu thay đổi',f=>api('promotions/'+id+'/applicability',{...applicabilityInput(f),...conditionInput(f)}));
}
function reportsPage() {
  return head('Báo cáo cửa hàng','Doanh thu và lợi nhuận gộp của các đơn đã hoàn tất.',('<div class="controls">'+timeControls()+btn('Xuất PDF','export-pdf',{className:'primary',iconName:'report'})+btn('Xuất Excel','export-data',{id:'revenue:xlsx'})+btn('Xuất CSV','export')+'</div>'))+reportNote()+stats()+chart()+quarterCharts();
}
function auditPage() {
  const rows=data.audit.filter(a=>matches(a.actor,a.action,a.detail)).map(a=>html`<tr><td>${date(a.date,true)}</td><td>${esc(a.actor)}</td><td><strong>${esc(a.action)}</strong></td><td>${esc(a.detail)}</td></tr>`).join('');
  return head('Nhật ký hoạt động','Tra cứu thay đổi tồn kho, đơn hàng và khuyến mãi.')+
    '<section class="panel">'+tools('Tìm thao tác hoặc mã…',[])+'<div id="results">'+
    table(['Thời gian','Người thực hiện','Thao tác','Chi tiết'],rows||empty(4,'Không có sự kiện phù hợp.'))+'</div></section>';
}


function modal(title,content) {
  dialog.innerHTML=html`<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>
    <button type="button" class="btn" data-action="close" aria-label="Đóng">${icon('close')}</button></div>
    <div class="dialog-body">${content}</div>`;
  if (!dialog.open) dialog.showModal();
}
function formModal(title,fields,label,handler) {
  modal(title,html`<form class="form" id="edit-form">${fields}
    <div class="form-error" aria-live="polite"></div><div class="actions"><button class="btn primary">${esc(label)}</button>
    ${btn('Quay lại','close')}</div></form>`);
  const form=dialog.querySelector('#edit-form');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=event.submitter;
    submit.disabled=true;
    const output=form.querySelector('.form-error');
    output.textContent='';
    try {
      await handler(new FormData(form));
      dialog.close();
      await load();
      renderPage();
      notify('Đã lưu thay đổi.');
    } catch(error) {
      if (error.status===401 || !dialog.open) errorMessage(error);
      else output.textContent=error.message;
    } finally {
      submit.disabled=false;
    }
  });
}
function editStock(id) {
  const p=data.products.find(p=>p.id===id);
  formModal('Điều chỉnh tồn kho',html`<p class="form-note">${esc(p.id)} · ${esc(p.name)}. Giữ chỗ: ${p.reserved}, bị khóa: ${p.blocked}.</p>
    <label>Số lượng thực tế<input name="onHand" type="number" min="${p.reserved+p.blocked}" max="100000" step="1" value="${p.onHand}" required></label>
    <label>Lý do điều chỉnh<textarea name="reason" maxlength="300" required></textarea></label>`,'Lưu điều chỉnh',
    f=>api('inventory/'+id+'/adjust',{onHand:Number(f.get('onHand')),reason:f.get('reason')}));
}
function requestLine(line={}) {
  return html`<div class="form-row"><label>Sản phẩm<select name="sku" required><option value="">Chọn SKU</option>
    ${data.products.map(p=>html`<option value="${esc(p.id)}" ${line.sku===p.id?'selected':''}>${esc(p.id)} · ${esc(p.name)}</option>`).join('')}</select></label>
    <label>Số lượng<input type="number" name="qty" min="1" max="100000" step="1" value="${line.qty||1}" required></label>
    ${btn('Xóa dòng','remove-line')}</div>`;
}
function newRequest(id='') {
  const request=id?data.requests.find(r=>r.id===id):null;
  if(!request&&data.requestRetryAt&&Date.parse(data.requestRetryAt)>Date.now()) {notify('Có thể gửi lại từ '+date(data.requestRetryAt,true));return;}
  formModal(request?'Sửa yêu cầu '+id:'Tạo yêu cầu bổ sung',html`<p class="form-note">Kho tổng cấp toàn bộ nếu đủ tất cả SKU. Khi kho mở yêu cầu, hệ thống khóa sửa/hủy.</p>
    <div><div id="lines">${(request?.lines||[{}]).map(requestLine).join('')}</div>${btn('Thêm dòng','add-line',{iconName:'plus'})}</div>
    <label>Lý do bổ sung<textarea maxlength="300" name="reason" required>${esc(request?.reason||'')}</textarea></label>`,request?'Lưu yêu cầu':'Gửi kho tổng',f=>{
    const lines=f.getAll('sku').map((sku,index)=>({sku,qty:Number(f.getAll('qty')[index])}));
    return api(request?'replenishments/'+id+'/action':'replenishments',{action:'edit',lines,reason:f.get('reason')});
  });
}
function conditionSummary(p) {
  const c=p.conditions||{};
  return [(c.minAge!=null||c.maxAge!=null)?'Tuổi: '+(c.minAge??0)+' – '+(c.maxAge??'không giới hạn'):'Không giới hạn tuổi',({male:'Nam',female:'Nữ',other:'Khác'})[c.gender]||'Mọi giới tính',c.occupation?'Nghề nghiệp: '+c.occupation:'Mọi nghề nghiệp'].join(' · ');
}
function conditionFields(p={}) {
  const c=p.conditions||{};
  return html`<label>Ưu tiên (số lớn áp dụng trước)<input name="priorityOrder" type="number" min="0" max="1000000" value="${p.priorityOrder||0}"></label><label>Giá trị đơn tối thiểu<input name="minTotal" type="number" min="0" max="1000000000" value="${p.minTotal||0}"></label><label>Giảm tối đa (VND)<input name="maxDiscount" type="number" min="1" max="1000000000" value="${p.maxDiscount||1000000000}"></label><fieldset class="applicability"><legend>Đối tượng và cộng dồn</legend><label>Cộng dồn<select name="stackable" required><option value="false" ${p.stackable!==true?'selected':''}>Không cho phép cộng dồn</option><option value="true" ${p.stackable===true?'selected':''}>Cho phép cộng dồn</option></select></label><div class="split"><label>Tuổi từ (không bắt buộc)<input type="number" name="minAge" min="0" max="120" value="${c.minAge??''}"></label><label>Tuổi đến (không bắt buộc)<input type="number" name="maxAge" min="0" max="120" value="${c.maxAge??''}"></label></div><label>Giới tính<select name="gender">${[['any','Tất cả'],['male','Nam'],['female','Nữ'],['other','Khác']].map(([key,label])=>html`<option value="${key}" ${(c.gender||'any')===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Nghề nghiệp (để trống nếu không giới hạn)<input name="occupation" maxlength="100" value="${esc(c.occupation||'')}" placeholder="Ví dụ: Sinh viên"></label><label>Trường học (không bắt buộc)<input name="school" maxlength="160" value="${esc(c.school||'')}"></label><label>Hạng thành viên<select name="memberTier">${['','Silver','Gold','Platinum','Diamond'].map(t=>html`<option value="${t}" ${(c.memberTier||'')===t?'selected':''}>${t||'Không giới hạn'}</option>`).join('')}</select></label></fieldset>`;
}
const conditionInput=f=>({stackable:f.get('stackable')==='true',minAge:f.get('minAge')===''?null:Number(f.get('minAge')),maxAge:f.get('maxAge')===''?null:Number(f.get('maxAge')),gender:f.get('gender'),occupation:f.get('occupation'),priorityOrder:Number(f.get('priorityOrder')||0),minTotal:Number(f.get('minTotal')||0),maxDiscount:Number(f.get('maxDiscount')||1000000000),school:f.get('school')||'',memberTier:f.get('memberTier')||''});
function newPromotion() {
  formModal('Tạo khuyến mãi cửa hàng',html`<p class="form-note">Chỉ áp dụng tại ${esc(data.store.name)}. Chọn phạm vi, đối tượng và cấu hình cộng dồn.</p>
    <label>Tên chương trình<input name="name" maxlength="100" required></label><div class="split">
    <label>Mã khuyến mãi<input name="code" maxlength="32" required></label>
    <label>Giảm giá (%)<input name="rate" type="number" min="1" max="100" required></label></div><div class="split">
    <label>Bắt đầu<input name="start" type="date" value="${esc(data.today)}" required></label>
    <label>Kết thúc<input name="end" type="date" min="${esc(data.today)}" required></label></div>
    <label>Điều kiện áp dụng<textarea name="description" maxlength="500"></textarea></label>${applicabilityFields()}${conditionFields()}`,'Lưu khuyến mãi',f=>{
    const input=Object.fromEntries(f);
    return api('promotions',{...input,rate:Number(input.rate),...applicabilityInput(f),...conditionInput(f)});
  });
}
function orderDetails(id) {
  const o=data.orders.find(o=>o.id===id),buttons=[];
  if(data.shared&&o.status==='Finished')buttons.push(btn('Tiếp nhận đổi / trả','return-create',{id:o.id}));
  const action=(label,key,className='primary')=>btn(label,'order-action',{id:id+':'+key,className});
  if(o.channel==='online'&&o.status==='Created'&&(o.paymentStatus==='Paid'||o.method==='COD')) buttons.push(action('Xác nhận và phân công','accept'));
  if(o.status==='Confirmed') buttons.push(action('Xác nhận khách đã nhận','receive'));
  if(o.status==='Received'&&(o.method==='COD'||o.method==='Cash'||o.paymentStatus==='Paid')) buttons.push(action('Xác nhận hoàn tất','finish'));
  if(o.cancellable!==false&&['Created','Confirmed','Received','Cancelling'].includes(o.status)&&!((o.method==='COD'||o.method==='Cash')&&o.status==='Received')) buttons.push(action('Hủy đơn','cancel','danger'));
  const pay={Pending:'Chờ thanh toán',Paid:'Đã thanh toán',Failed:'Thất bại',Refunded:'Đã hoàn tiền (mô phỏng)'};
  modal('Đơn hàng '+id,html`<dl><dt>Khách hàng</dt><dd>${esc(o.customer)}</dd><dt>Cửa hàng</dt><dd>${esc(o.storeId)}</dd><dt>Trạng thái đơn</dt><dd>${badge(o.status)}</dd><dt>Phụ trách</dt><dd>${esc(employee(o.employee))}</dd><dt>Thanh toán</dt><dd>${esc(method[o.method])}<br>${esc(pay[o.paymentStatus]||o.paymentStatus)}</dd><dt>Hình thức nhận</dt><dd>${o.channel==='offline'||o.receipt==='pickup'?'Nhận tại cửa hàng':'Giao đến địa chỉ'}</dd>${o.channel==='online'&&o.receipt!=='pickup'?html`<dt>Địa chỉ nhận</dt><dd>${esc(o.address||'Chưa lưu trong dữ liệu cũ')}</dd>`:''}<dt>Phí giao hàng</dt><dd>0 ₫</dd><dt>Tổng thanh toán</dt><dd>${money(o.total)}</dd><dt>Ghi nhận doanh thu</dt><dd>${o.finished?date(o.finished,true):'Khi đơn hoàn tất'}</dd></dl>
    ${table(['SKU / sản phẩm','SL','Thành tiền'],o.lines.map(l=>html`<tr><td>${esc(l.name)}<small>${esc(l.sku)}</small></td><td>${l.qty}</td><td class="money">${money(l.qty*l.price)}</td></tr>`).join(''))}
    <p class="form-note">Chờ xác nhận → Đã xác nhận (trừ tồn) → Đã nhận → Hoàn tất (doanh thu/KPI). COD không được hủy từ bước Đã nhận.</p><div class="actions">${buttons.join('')}${btn('Đóng','close')}</div>`);
}
function updateOrder(id,key) {
  const o=data.orders.find(o=>o.id===id);
  const titles={accept:'Xác nhận và phân công',receive:'Xác nhận khách đã nhận',finish:'Xác nhận hoàn tất',cancel:'Hủy đơn'};
  const notes={accept:'Xác nhận sẽ trừ tồn và giải phóng giữ chỗ; chốt giá vốn cho từng SKU.',receive:o.channel==='offline'||o.receipt==='pickup'?'Khách đã thực nhận và ký biên bản ngoài hệ thống. Ghi tham chiếu xác minh.':'Quản lý xác minh hàng đã đến địa chỉ nhận. Ghi tham chiếu xác minh.',finish:(o.method==='COD'||o.method==='Cash')?'Xác nhận đã thu tiền COD / tiền mặt thủ công và hoàn tất.':'Xác nhận hoàn tất sau khi khách đã nhận; ghi nhận doanh thu và KPI.',cancel:'Đơn hủy sẽ hoàn tồn đã trừ hoặc giải phóng giữ chỗ. Khoản trả trước được đánh dấu hoàn tiền mô phỏng.'};
  const fields=html`<p class="form-note">${notes[key]}</p>`+(key==='accept'?html`<label>Nhân sự phụ trách<select name="employee" required><option value="">Chọn người phụ trách</option>${[...data.employees,{id:data.store.managerId||'QL-001',name:data.store.manager+' (Quản lý)'}].map(e=>html`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label>`:html`<label>Tham chiếu / ghi chú xác minh<input name="reference" maxlength="180" required></label>`);
  formModal(titles[key]+' · '+id,fields,'Lưu xác nhận',f=>api('orders/'+id+'/action',{action:key,...Object.fromEntries(f)}));
}
function exportReport() {
  const rows=[['Kỳ bắt đầu','Trước ngày','Doanh thu (VND)','Lợi nhuận gộp (VND)','Đơn hoàn tất','Doanh thu online (VND)'],
    [dashboard.start,dashboard.end,dashboard.revenue,dashboard.profit,dashboard.count,dashboard.online]];
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  link.download='Pegasus-'+dashboard.period+'-'+dashboard.start+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
async function exportPDF(kind='revenue',format='pdf') {
  const snapshot=dashboard;
  const response=await fetch(API_BASE+'report/'+format+'?'+new URLSearchParams({period:kind==='staff'?'month':snapshot.period,month:kind==='staff'?selectedMonth:snapshot.start.slice(0,7),date:snapshot.start,kind}));
  if(!response.ok) {
    const result=await response.json();
    throw Object.assign(new Error(result.error),{status:response.status});
  }
  const url=URL.createObjectURL(await response.blob());
  const link=document.createElement('a'); link.href=url;
  link.download='Pegasus-'+kind+'-'+(kind==='staff'?selectedMonth:snapshot.start)+'.'+format; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  notify('Đã xuất báo cáo '+(format==='pdf'?'PDF':'Excel')+' theo phạm vi đã chọn.');
}
async function changePeriod(next,month=selectedMonth,day=selectedDate) {
  const previous={period,selectedMonth,selectedDate};
  period=next;
  selectedMonth=month;
  selectedDate=day;
  try {
    if (await loadReport()) renderPage();
  } catch(error) {
    if (period===next && selectedMonth===month && selectedDate===day) ({period,selectedMonth,selectedDate}=previous);
    errorMessage(error);
  }
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('button[data-action]');
  if (!button) return;
  const {action,id}=button.dataset;
  try {
    switch(action) {
      case 'demo': {
        const login=app.querySelector('#login');
        login.elements.username.value='manager';
        login.elements.password.value='Pegasus123';
        login.requestSubmit(login.querySelector('button'));
        break;
      }
      case 'logout': await api('logout',{}); showLogin(); break;
      case 'nav': if(data?.shared)await load(); setView(id); break;
      case 'queue': setView(...id.split(':')); break;
      case 'period': await changePeriod(id); break;
      case 'order': orderDetails(id); break;
      case 'order-action': updateOrder(...id.split(':')); break;
      case 'adjust': editStock(id); break;
      case 'request': newRequest(); break;
      case 'return-create': createReturn(id); break;
      case 'return-action': updateReturn(id); break;
      case 'request-details': requestDetails(id); break;
      case 'request-edit': newRequest(id); break;
      case 'request-cancel': cancelRequest(id); break;
      case 'export-data': button.disabled=true; try { await exportPDF(...id.split(':')); } finally { button.disabled=false; } break;
      case 'promotion': newPromotion(); break;
      case 'promotion-reset': search=''; promotionFilters={status:'all',scope:'all',application:'any'}; renderPage(); document.querySelector('#search').focus(); break;
      case 'promotion-details': await promotionDetails(id); break;
      case 'promotion-scope': editPromotionScope(id); break;
      case 'export': exportReport(); break;
      case 'export-pdf': button.disabled=true; try { await exportPDF(); } finally { button.disabled=false; } break;
      case 'close': dialog.close(); break;
      case 'add-line': {
        const lines=dialog.querySelector('#lines');
        if (lines.children.length<data.products.length) {
          lines.insertAdjacentHTML('beforeend',requestLine());
          lines.lastElementChild.querySelector('select').focus();
        } else notify('Đã đạt số dòng tối đa.');
        break;
      }
      case 'remove-line': {
        const line=button.closest('.form-row');
        if (line.parentElement.children.length>1) line.remove();
        else notify('Yêu cầu phải có ít nhất một dòng.');
        break;
      }
    }
  } catch(error) {
    errorMessage(error);
  }
});
app.addEventListener('change',event=>{
  if (event.target.dataset.promotionFilter) {
    promotionFilters[event.target.dataset.promotionFilter]=event.target.value;
    const id=event.target.id; renderPage(); document.getElementById(id).focus();
  } else if (event.target.id==='filter') {
    filter=event.target.value;
    renderPage();
    document.querySelector('#filter').focus();
  } else if (event.target.id==='report-month' && event.target.value && event.target.validity.valid) {
    changePeriod(period,event.target.value);
  } else if(event.target.id==='order-channel') {
    orderChannel=event.target.value; renderPage(); document.querySelector('#order-channel').focus();
  } else if(event.target.id==='report-date'&&event.target.value&&event.target.validity.valid) {
    changePeriod(period,event.target.value.slice(0,7),event.target.value);
  } else if(['report-year','report-quarter'].includes(event.target.id)&&event.target.value&&event.target.validity.valid) {
    const year=document.querySelector('#report-year').value;
    const quarter=Number(document.querySelector('#report-quarter')?.value||1);
    changePeriod(period,year+'-'+String((quarter-1)*3+1).padStart(2,'0'));
  }
});
dialog.addEventListener('change',event=>{
  if(event.target.id==='promotion-application') {
    dialog.querySelector('#scope-categories').hidden=event.target.value!=='categories';
    dialog.querySelector('#scope-products').hidden=event.target.value!=='products';
  }
});
app.addEventListener('input',event=>{
  if (event.target.id!=='search') return;
  search=event.target.value;
  const template=document.createElement('template');
  template.innerHTML=({orders:ordersPage,inventory:inventoryPage,audit:auditPage,promotions:promotionsPage})[view]();
  document.querySelector('#results').replaceChildren(...template.content.querySelector('#results').childNodes);
  if(view==='orders') document.querySelector('#order-count').textContent=template.content.querySelector('#order-count').textContent;
  if(view==='promotions') document.querySelector('#promotion-count').textContent=template.content.querySelector('#promotion-count').textContent;
});
try {
  await load();
  render();
} catch(error) {
  showLogin();
  if (error.status!==401) notify(error.message);
}
