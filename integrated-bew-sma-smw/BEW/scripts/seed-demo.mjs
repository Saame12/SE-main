import {pool,tx,rows} from '../backend/db.js';
import {hash} from '../backend/domain.js';
import {recognizeCommission} from '../backend/commissions.js';

const password='Demo@12345';
try {
  await tx(async db=>{
    for(const table of ['users','stores','products','orders']) {
      const [{n}]=await rows('SELECT COUNT(*) n FROM '+table,[],db);
      if(n)throw Error('Chỉ nạp mẫu vào CSDL trống. Đã có dữ liệu trong bảng '+table+'; không thay đổi dữ liệu hiện tại.');
    }
    const stores=[];
    for(const [name,address] of [['Pegasus Quận 1 — Mẫu','Cửa hàng mô phỏng Quận 1'],['Pegasus Thủ Đức — Mẫu','Cửa hàng mô phỏng Thủ Đức']]) {
      const r=await rows('INSERT INTO stores(name,address) VALUES(?,?)',[name,address],db);stores.push(r.insertId);
    }
    const people=[];
    for(const [branch,name,email,kind] of [[0,'Quản lý Quận 1','manager.q1@pegasus.test','manager'],[0,'Nhân viên Quận 1 A','staff.q1@pegasus.test','sales'],[0,'Nhân viên Quận 1 B','staff.q1b@pegasus.test','sales'],[1,'Quản lý Thủ Đức','manager.td@pegasus.test','manager'],[1,'Nhân viên Thủ Đức','staff.td@pegasus.test','sales']]) {
      const r=await rows('INSERT INTO staff(store_id,name,email,phone,position,kind,monthly_target,kpi_basis,commission_rate) VALUES(?,?,?,?,?,?,?,?,5)',[stores[branch],name,email,'0900000000',kind==='manager'?'Quản lý cửa hàng':'Nhân viên bán hàng',kind,kind==='manager'?100000000:150000000,'personal_revenue'],db);
      const u=await rows('INSERT INTO users(email,password_hash,name,phone,role,store_id,staff_id) VALUES(?,?,?,?,?,?,?)',[email,hash(password),name,'0900000000',kind==='manager'?'manager':'employee',stores[branch],r.insertId],db);
      people.push({staff:r.insertId,user:u.insertId,branch,email});
    }
    const customers=[];
    for(const [email,name] of [['customer@pegasus.test','Khách hàng mẫu'],['customer2@pegasus.test','Khách hàng mới mẫu']]) {
      const r=await rows("INSERT INTO users(email,password_hash,name,phone,role,dob,gender,occupation,school) VALUES(?,?,?,?,'customer','2003-01-01','other','Sinh viên','Trường mô phỏng')",[email,hash(password),name,'0900000000'],db);customers.push(r.insertId);
    }
    const definitions=[
      ['CPU-I5','CPU Intel Core i5-14400F','CPU','Intel',5490000,3800000,'LGA1700; 10 nhân; linh kiện CPU'],
      ['CPU-R7','CPU AMD Ryzen 7 7700','CPU','AMD',7490000,5500000,'AM5; 8 nhân; linh kiện CPU'],
      ['MB-B760','Mainboard MSI PRO B760M-A','Mainboard','MSI',3590000,2400000,'DDR5; LGA1700; Micro ATX'],
      ['RAM-D32','RAM Corsair Vengeance DDR5 32GB','RAM','Corsair',2890000,1800000,'2 x 16GB; DDR5; 6000MHz'],
      ['SSD-990','SSD Samsung 990 PRO 1TB','SSD','Samsung',2790000,1900000,'M.2; NVMe; PCIe 4.0'],
      ['GPU-4070','VGA ASUS GeForce RTX 4070 SUPER','VGA / GPU','ASUS',18990000,14500000,'12GB GDDR6X; PCIe 4.0'],
      ['PSU-750','Nguồn Corsair RM750e','Nguồn','Corsair',2690000,1850000,'750W; 80 Plus Gold'],
      ['COOL-AK','Tản nhiệt DeepCool AK400','Tản nhiệt','DeepCool',790000,480000,'LGA1700; AM5; tản nhiệt khí']
    ];
    const categories=new Map(),brands=new Map(),products=[];
    for(const [sku,name,category,brand,price,cost,specs] of definitions) {
      if(!categories.has(category)){const r=await rows('INSERT INTO categories(name) VALUES(?)',[category],db);categories.set(category,r.insertId);}
      if(!brands.has(brand)){const r=await rows('INSERT INTO brands(name) VALUES(?)',[brand],db);brands.set(brand,r.insertId);}
      const p=await rows('INSERT INTO products(sku,name,category_id,brand_id,price,image,specs,unit) VALUES(?,?,?,?,?,?,?,?)',[sku,name,categories.get(category),brands.get(brand),price,'IMG/placeholder.svg',specs,'Cái'],db);
      products.push({id:p.insertId,sku,name,price,cost});
      for(const store of stores)await rows('INSERT INTO inventory(store_id,product_id,quantity,minimum,reserved,blocked) VALUES(?,?,150,5,0,0)',[store,p.insertId],db);
      await rows('INSERT INTO wm_inventory(product_id,on_hand,average_cost) VALUES(?,300,?)',[p.insertId,cost],db);
    }
    await rows('UPDATE inventory SET quantity=0 WHERE store_id=? AND product_id=?',[stores[0],products[7].id],db);
    await rows('UPDATE inventory SET blocked=2 WHERE store_id=? AND product_id=?',[stores[1],products[6].id],db);
    const [clock]=await rows("SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') today,DATE_FORMAT(CURDATE()+INTERVAL 90 DAY,'%Y-%m-%d') ends",[],db);
    const config={name:'Ưu đãi doanh nghiệp mẫu',percent:5,min_total:0,max_discount:500000,starts_at:clock.today,ends_at:clock.ends,active:true,stackable:true,priority_order:100,channel:'all',store_ids:[]};
    await rows('INSERT INTO bm_campaigns(code,config) VALUES(?,?)',['CHAIN5',JSON.stringify(config)],db);
    await rows('INSERT INTO promotions(store_id,code,name,percent,min_total,max_discount,starts_at,ends_at,active,stackable,priority_order,auto_apply,skus) VALUES(?,?,?,?,?,?,?,?,1,1,10,1,?)',[stores[0],'RAM10','Ưu đãi RAM Quận 1 mẫu',10,0,800000,clock.today,clock.ends,JSON.stringify(['RAM-D32'])],db);
    // Historical snapshots are demonstration sales, independent of today's campaigns.
    async function order(code,person,product,qty,{days=1,status='completed',method='card',customer=customers[0],channel='online'}={}) {
      const value=product.price*qty;
      const r=await rows(`INSERT INTO orders(code,user_id,store_id,staff_id,customer_name,phone,fulfillment,payment_method,payment_status,status,subtotal,total,channel,stock_state,created_at,completed_at)
        VALUES(?,?,?,?,?,'0900000000','pickup',?,?,?,?,?,?,?,NOW()-INTERVAL ? DAY,IF(?='completed',NOW()-INTERVAL ? DAY,NULL))`,
        [code,customer,stores[person.branch],status==='pending'?null:person.staff,'Khách hàng mô phỏng',method,method==='cash'&&status!=='completed'?'unpaid':'paid',status,value,value,channel,status==='pending'?'reserved':'deducted',days,status,days],db);
      await rows('INSERT INTO order_items(order_id,product_id,name,quantity,price,sku_snapshot,cost_snapshot) VALUES(?,?,?,?,?,?,?)',[r.insertId,product.id,product.name,qty,product.price,product.sku,product.cost],db);
      if(status==='pending')await rows('UPDATE inventory SET reserved=reserved+? WHERE store_id=? AND product_id=?',[qty,stores[person.branch],product.id],db);
      else await rows('UPDATE inventory SET quantity=quantity-? WHERE store_id=? AND product_id=?',[qty,stores[person.branch],product.id],db);
      await rows('INSERT INTO order_history(order_id,actor_id,status,note,created_at) VALUES(?,?,?,?,NOW()-INTERVAL ? DAY)',[r.insertId,person.user,status,'Đơn mô phỏng để thực hành đồ án',days],db);
      if(status==='completed')await recognizeCommission(db,r.insertId);
      return r.insertId;
    }
    await order('DEMO-FINISHED-001',people[1],products[5],8);
    await order('DEMO-FINISHED-002',people[0],products[5],6);
    await order('DEMO-FINISHED-003',people[2],products[3],3);
    await order('DEMO-TD-001',people[4],products[1],2);
    for(let i=0;i<12;i++)await order('DEMO-HISTORY-'+String(i+1).padStart(2,'0'),people[i%2?1:4],products[i%5],1+i%3,{days:8+i*6,channel:i%2?'online':'offline'});
    await order('DEMO-ONLINE-QR',people[1],products[0],1,{status:'pending',days:0});
    const cod=await order('DEMO-ONLINE-COD',people[1],products[2],1,{status:'pending',method:'cash',days:0,customer:customers[1]});
    await rows('UPDATE orders SET reserved_until=NOW()+INTERVAL 30 MINUTE WHERE id=?',[cod],db);
    await order('DEMO-POS-WAIT',people[1],products[4],1,{status:'confirmed',method:'cash',days:0,channel:'offline',customer:customers[1]});
    const req=await rows('INSERT INTO wm_requests(store_id,actor_id,actor_name,reason) VALUES(?,?,?,?)',[stores[0],people[0].user,'Quản lý Quận 1','Bổ sung tản nhiệt mẫu'],db);
    await rows('INSERT INTO wm_request_lines(request_id,product_id,quantity) VALUES(?,?,?)',[req.insertId,products[7].id,5],db);
    await rows('INSERT INTO wm_request_events(request_id,actor_id,actor_name,event,note) VALUES(?,?,?,?,?)',[req.insertId,people[0].user,'Quản lý Quận 1','pending','Yêu cầu mô phỏng'],db);
  });
  console.log('Đã nạp dữ liệu mẫu: 2 cửa hàng, 8 SKU linh kiện, 7 tài khoản, 19 đơn và khuyến mãi/tồn kho chung.');
  console.log('Mật khẩu mẫu: '+password+'; chi tiết tài khoản trong README ở thư mục SE.');
} catch(error) {console.error(error.message);process.exitCode=1;} finally {await pool.end();}
