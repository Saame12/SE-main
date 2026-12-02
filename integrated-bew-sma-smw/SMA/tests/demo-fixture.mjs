import {cartLines, offlinePromos, totals, validateSale} from '../src/domain.mjs';

export const demoEmail = 'nhanvien@pegasus.demo';
export const demoPassword = 'PegasusDemo2026';

export function createDemo() {
  const staff = {name:'Nguyễn Minh An', position:'Nhân viên bán hàng',email:demoEmail};
  const store = {id:1,name:'Pegasus Quận 1',address:'TP. Hồ Chí Minh'};
  const products = [
    {id:1,sku:'CPU-I9K',name:'Intel Core i9-13900K',category:'CPU',brand:'Intel',price:13990000,quantity:9,photo:'cpu',specs:'24 nhân · LGA1700'},
    {id:2,sku:'VGA-4080',name:'MSI RTX 4080 Gaming X Trio',category:'VGA',brand:'MSI',price:28900000,quantity:2,photo:'vga',specs:'16GB GDDR6X · PCIe 4.0'},
    {id:3,sku:'RAM-C32',name:'Corsair Vengeance DDR5 32GB',category:'RAM',brand:'Corsair',price:3290000,quantity:16,photo:'ram',specs:'DDR5 · 6000 MHz'},
    {id:4,sku:'SSD-KC3',name:'Kingston KC3000 NVMe 2TB',category:'SSD',brand:'Kingston',price:3990000,quantity:0,photo:'ssd',specs:'PCIe 4.0 · 2 TB'},
    {id:5,sku:'RAM-C16',name:'Corsair Vengeance DDR5 16GB',category:'RAM',brand:'Corsair',price:1790000,quantity:12,photo:'ram',specs:'DDR5 · 5600 MHz'}
  ];
  const promotions = [
    {code:'TAIQUAY10',name:'Ưu đãi mua tại quầy',percent:10,min_total:1000000,max_discount:500000,channel:'offline'},
    {code:'SINHVIEN5',name:'Ưu đãi sinh viên',percent:5,min_total:1000000,max_discount:300000,channel:'offline',occupation:'Sinh viên'},
    {code:'WEBONLY',name:'Ưu đãi online',percent:10,min_total:0,max_discount:500000,channel:'online'}
  ];
  const orders = [
    {id:1,code:'POS-DEMO-0101',customer_name:'Khách mẫu tại quầy',total:3290000,status:'completed',channel:'offline',payment_method:'cash',payment_status:'paid',created_at:new Date().toISOString(),items:[{name:products[2].name,quantity:1,price:3290000}]},
    {id:2,code:'POS-DEMO-0102',customer_name:'Khách mẫu tại quầy',total:1790000,status:'confirmed',channel:'offline',payment_method:'cash',payment_status:'unpaid',created_at:new Date().toISOString(),items:[{name:products[4].name,quantity:1,price:1790000}]}
  ];
  const month = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const commission = [{period:month.slice(0,7)+'-01',target:25,units:21,revenue:30760000,base:1538000,factor:.5,commission:769000,ratio:.84,orders_count:15}];
  return {
    async login(email,password) {
      if (email.trim().toLowerCase()!==demoEmail || password!==demoPassword) throw Error('Email hoặc mật khẩu mẫu không đúng.');
    },
    async logout() {},
    async load() { return {staff:{...staff},store:{...store},products:products.map(p=>({...p})),
      promotions:offlinePromos(promotions),orders:[...orders].reverse(),commission}; },
    async submit({cart, form, promoCode}) {
      const lines = cartLines(cart,products);
      const promo = offlinePromos(promotions).find(p=>p.code===promoCode);
      if (promoCode && !promo) throw Error('Mã ưu đãi không áp dụng tại quầy.');
      const error = validateSale(lines,promo,form);
      if (error) throw Error(error);
      const total = totals(lines,promo).total;
      const id = orders.length+1;
      const code = 'POS-DEMO-' + String(100+id).padStart(4,'0');
      for (const line of lines) line.product.quantity -= line.quantity;
      orders.push({id,code,total,status:'confirmed',channel:'offline',customer_name:form.customer_name.trim(),
        payment_method:form.payment_method,payment_status:form.payment_method==='cash'?'unpaid':'paid',created_at:new Date().toISOString(),
        items:lines.map(l=>({name:l.product.name,quantity:l.quantity,price:l.product.price}))});
      return {id,code,total};
    }
  };
}
