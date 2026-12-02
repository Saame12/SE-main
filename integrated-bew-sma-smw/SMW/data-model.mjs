function date(days) {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() - days);
  return now.toISOString();
}

export function seed() {
  const products = [
    ['KB-104','CPU Intel Core i5-14400F','CPU',24,3,2590000,1690000],
    ['MS-205','VGA ASUS GeForce RTX 4060','VGA / GPU',7,1,2290000,1550000],
    ['MN-316','Mainboard MSI PRO B760M-A','Bo mạch chủ',12,1,8490000,6200000],
    ['SSD-42','SSD Samsung 990 PRO 1TB','Lưu trữ',5,1,2890000,1950000],
    ['HP-507','Tản nhiệt DeepCool AK400','Tản nhiệt',2,0,2490000,1650000],
    ['HB-608','Quạt case Arctic P12 PWM','Tản nhiệt',36,0,1290000,760000],
    ['RV-710','RAM Kingston Fury 16GB','Linh kiện',18,0,1190000,740000],
    ['PS-811','Nguồn Corsair RM750e','Linh kiện',0,0,2590000,1800000]
  ].map(([id, name, category, onHand, reserved, price, cost]) => ({
    id, name, category, onHand, reserved, blocked: 0, price, cost, alert: id === 'PS-811'
  }));
  const employees = [
    { id:'NV-011', name:'Nguyễn Minh Anh', target:36 },
    { id:'NV-012', name:'Trần Hoàng Nam', target:44 },
    { id:'NV-013', name:'Lê Ngọc Linh', target:34 },
    { id:'NV-014', name:'Phạm Gia Huy', target:32 }
  ];
  function order(id, productIndex, qty, employee, options = {}) {
    const item = products[productIndex];
    return {
      id, channel:'online', customer:'Khách hàng mẫu', status:'Finished',
      method:'QR', paid:true, receipt:'pickup', employee, created:date(0), finished:date(0),
      lines:[{ sku:item.id, name:item.name, qty, price:item.price, cost:item.cost }],
      total:item.price*qty, cost:item.cost*qty, reserved:false, ...options
    };
  }
  const orders = [
    order('DH-1048',0,1,null,{customer:'Vũ Hoàng Phúc',status:'Pending',paid:true,finished:null,reserved:true}),
    order('DH-1047',1,1,null,{customer:'Đỗ Thanh Vy',status:'Pending',method:'COD',paid:false,receipt:'manual',finished:null,reserved:true}),
    order('DH-1046',2,1,'NV-011',{customer:'Nguyễn Quang Minh',status:'Confirmed',method:'COD',paid:false,receipt:'manual',finished:null,reserved:true}),
    order('DH-1045',3,1,'NV-012',{customer:'Lê Tuấn Anh',status:'Received',method:'COD',paid:false,receipt:'manual',finished:null,reserved:true}),
    order('DH-1044',0,2,'NV-013',{customer:'Khách tại quầy',channel:'offline',status:'Confirmed',method:'Cash',finished:null,reserved:true}),
    order('DH-1043',5,2,'NV-014',{customer:'Khách tại quầy',channel:'offline',method:'Cash'}),
  ];
  for (let i=0; i<114; i++) {
    const when = date(Math.floor(i*1.26));
    orders.push(order('DH-'+(1042-i), (i*3+2)%products.length, 1+(i%4), employees[(i+Math.floor(i/4))%4].id, {
      customer:i%3===0?'Khách hàng online':'Khách tại quầy', channel:i%3===0?'online':'offline',
      method:i%3===0?'QR':'Cash', created:when, finished:when
    }));
  }
  const day = days => businessDate(date(days));
  return {
    store:{ id:'CH-001', name:'Pegasus Quận 1', manager:'Nguyễn An' }, products, employees, orders,
    requests:[{id:'YC-1000',status:'Applied',date:date(7),reason:'Bổ sung hàng bán tại quầy.',lines:[{sku:'KB-104',qty:10}]},{id:'YC-1001', status:'Rejected', date:date(2), reason:'Bổ sung mặt hàng đã hết.', lines:[{sku:'PS-811',qty:8}], rejected:['PS-811']}],
    promotions:[
      {id:'KM-2001', name:'Ưu đãi tản nhiệt', code:'PEGASUS10', rate:10, scope:'HQ', start:day(8), end:day(-20), stackable:true, description:'Áp dụng cho nhóm tản nhiệt.', application:'categories', categories:['Tản nhiệt'], productIds:[]},
      {id:'KM-2002', name:'Ưu đãi tại Quận 1', code:'Q1STORE', rate:5, scope:'Store', start:day(4), end:day(-10), stackable:false, description:'Ưu đãi tại cửa hàng.', application:'all', categories:[], productIds:[]}
    ],
    audit:[{id:'LOG-1', date:date(2), actor:'Kho tổng (dữ liệu mẫu)', action:'Từ chối cấp hàng', detail:'YC-1001 · PS-811 · không đủ tồn kho tổng.'}]
  };
}

const businessTime = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Ho_Chi_Minh', year:'numeric', month:'2-digit', day:'2-digit'
});

export const businessDate = value => businessTime.format(new Date(value ?? Date.now()));
export const available = p => p.onHand - p.reserved - p.blocked;
export const canSellOffline = (p, qty = 1) => p.onHand>0 && available(p) >= qty;
export const billValue=o=>Math.max(0,(o.netSubtotal ?? o.total-(o.vatAmount||0)-(o.shippingFee||0))-(o.refundAmount||0));
export const billCost=o=>o.netCost??(o.lines?.length?o.lines.reduce((sum,l)=>sum+(l.cost||0)*l.qty,0):(o.cost||0));
export function periodBounds(period, selected) {
  if (period === 'day') {
    const end = new Date(selected+'T00:00:00Z');
    end.setUTCDate(end.getUTCDate()+1);
    return [selected,end.toISOString().slice(0,10)];
  }
  const year = Number(selected.slice(0,4));
  const month = Number(selected.slice(5,7));
  const start = period === 'year' ? 1 : period.startsWith('quarter') ? Math.floor((month-1)/3)*3+1 : month;
  const width = period === 'year' ? 12 : period.startsWith('quarter') ? 3 : 1;
  const fmt = (y,m,d) => [y, String(m).padStart(2,'0'), String(d).padStart(2,'0')].join('-');
  const end = new Date(Date.UTC(year,start-1+width,1));
  return [fmt(year,start,1), fmt(end.getUTCFullYear(),end.getUTCMonth()+1,1)];
}

export function report(data, period, selected) {
  const [start,end] = periodBounds(period,selected);
  const orders = data.orders.filter(order => order.status === 'Finished' && order.finished &&
    businessDate(order.finished) >= start && businessDate(order.finished) < end);
  const revenue = orders.reduce((sum,order) => sum+billValue(order),0);
  const profit = revenue - orders.reduce((sum,order) => sum+billCost(order),0);
  return { period,start,end,revenue,profit,count:orders.length,
    online:orders.filter(o=>o.channel==='online').reduce((sum,o)=>sum+billValue(o),0),
    series:orders.reduce((series,o) => {
      const day=businessDate(o.finished);
      const label=period === 'day' ? new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',hourCycle:'h23'}).format(new Date(o.finished)) : period === 'month' ? day : day.slice(0,7);
      series[label]=(series[label]??0)+billValue(o);
      return series;
    },{}),
    orders:orders.map(o=>({id:o.id,customer:o.customer,channel:o.channel,method:o.method,total:billValue(o),finished:o.finished})).sort((a,b)=>b.finished.localeCompare(a.finished)),
    quarters:period==='quarter'?Array.from({length:4},(_,i)=>({quarter:i+1,...report(data,'quarter-detail',selected.slice(0,4)+'-'+String(i*3+1).padStart(2,'0'))})):[]
  };
}

export function promotionApplicability(promotion, products) {
  const application=promotion.application || 'unspecified';
  const applicable=products.filter(p=>application==='all' ||
    (application==='categories' && promotion.categories?.includes(p.category)) ||
    (application==='products' && promotion.productIds?.includes(p.id)));
  return {...promotion,application,applicableProducts:applicable.map(p=>({id:p.id,name:p.name,category:p.category})),
    applicableCategories:[...new Set(applicable.map(p=>p.category))]};
}

export function staffResults(data, selected) {
  const [start,end] = periodBounds('month',selected);
  const finished = data.orders.filter(o=>o.status==='Finished'&&o.finished && businessDate(o.finished)>=start && businessDate(o.finished)<end);
  const storeRevenue = finished.reduce((sum,o)=>sum+billValue(o),0);
  return [...data.employees, {id:data.store.managerId||'QL-001',name:data.store.manager,manager:true}].map(staff => {
    const own = finished.filter(o=>o.employee===staff.id);
    const actual=own.reduce((sum,o)=>sum+billValue(o),0);
    const target=staff.manager?100000000:150000000;
    const attained=actual/target;
    const base = own.reduce((sum,o)=>sum+billValue(o),0)*.05;
    const commission = staff.manager
      ? attained>=1 ? base+.02*storeRevenue : attained>=.8 ? .5*base+.01*storeRevenue : .75*base
      : attained>=1 ? base : attained>=.8 ? .5*base : 0;
    return {...staff,units:own.reduce((s,o)=>s+o.lines.reduce((n,l)=>n+l.qty,0),0),actual,target,attained,base:Math.round(base),storeRevenue,commission:Math.round(commission)};
  });
}
