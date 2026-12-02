import {rows} from './db.js';
import {check} from './domain.js';
import {promotionEligibility} from './rules.js';

const config = row => typeof row.config === 'string' ? JSON.parse(row.config) : row.config;
const orderByPriority = (a,b) => Number(b.priority_order||0)-Number(a.priority_order||0) || a.id-b.id;
const list = value => {if(typeof value==='string'){try{value=JSON.parse(value);}catch{return [];}}return Array.isArray(value)?value:[];};

export async function catalogPromotions(store) {
  const [day] = await rows("SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') AS date");
  const company = await rows('SELECT * FROM bm_campaigns ORDER BY id');
  const local = await rows('SELECT * FROM promotions WHERE active=1 AND (store_id IS NULL OR store_id=?) AND CURDATE() BETWEEN starts_at AND ends_at',[store]);
  const active = company.map(row=>({...config(row),code:row.code,scope:'company',auto_apply:true})).filter(p=>
    p.active && p.starts_at<=day.date && p.ends_at>=day.date && (!list(p.store_ids).length || p.store_ids.map(Number).includes(store)));
  return [...active,...local.filter(row=>!company.some(campaign=>campaign.code===row.code))].map(p=>({...p,skus:list(p.skus),category_ids:list(p.category_ids)}));
}

export async function calculateDiscount(db,{store,channel,customer,lines,code,manualEligibility}) {
  const [day] = await rows("SELECT DATE_FORMAT(CURDATE(),'%Y-%m-%d') AS date",[],db);
  const company = await rows('SELECT * FROM bm_campaigns ORDER BY id FOR UPDATE',[],db);
  const local = await rows('SELECT * FROM promotions WHERE (code=? OR auto_apply=1) AND (store_id IS NULL OR store_id=?) FOR UPDATE',[code,store],db);
  const promotions = [
    ...company.map(row=>({...config(row),id:row.id,code:row.code,scope:'company',source:'bm_campaigns'})),
    ...local.filter(row=>!company.some(campaign=>campaign.code===row.code)).map(row=>({...row,scope:row.store_id?'store':'company',source:'promotions'}))
  ];
  check(!code || promotions.some(p=>p.code===code),'Mã ưu đãi không hợp lệ');
  const remaining = lines.map(line=>({id:line.id,sku:line.sku,category:line.category_id,gross:line.price*(line.qty??line.q),discount:0}));
  const eligibleLines = p => remaining.filter(line=>
    (!list(p.skus).length || p.skus.includes(line.sku)) &&
    (!list(p.category_ids).length || p.category_ids.map(Number).includes(line.category)));
  const available = [];
  for(const p of promotions){
    let error = promotionEligibility(p,customer,channel);
    if(!p.active || p.starts_at>day.date || p.ends_at<day.date || (list(p.store_ids).length&&!p.store_ids.map(Number).includes(store))) error='Mã ưu đãi không áp dụng tại cửa hàng hoặc thời điểm này';
    if(!error && p.school && p.school.trim().toLocaleLowerCase('vi-VN')!==(customer.school||'').trim().toLocaleLowerCase('vi-VN')) error='Trường học không đáp ứng điều kiện';
    if(!error && p.member_tier && p.member_tier!==customer.tier) error='Hạng thành viên không đáp ứng điều kiện';
    if(!error && channel==='offline' && (p.min_age!=null||p.max_age!=null||p.gender||p.occupation||p.school||p.member_tier) && !manualEligibility) error='Nhân viên cần xác nhận đã kiểm tra điều kiện khuyến mãi';
    if(!error && p.usage_limit){
      const [{used}] = await rows("SELECT COUNT(*) AS used FROM orders WHERE status NOT IN ('cancelled','returned') AND JSON_CONTAINS(promotion_snapshot,CAST(? AS JSON),'$.applied')",[JSON.stringify({source:p.source,id:p.id})],db);
      if(used>=p.usage_limit)error='Mã ưu đãi đã hết lượt';
    }
    const base=eligibleLines(p).reduce((sum,line)=>sum+line.gross,0);
    if(!error && (!base||base<p.min_total)) error='Giỏ hàng chưa đạt điều kiện tối thiểu';
    if(p.code===code)check(!error,error);
    if(!error)available.push(p);
  }
  const amount = p => {
    const left=eligibleLines(p).reduce((sum,line)=>sum+line.gross-line.discount,0);
    return Math.min(left,Math.floor(left*Number(p.percent)/100),Number(p.max_discount));
  };
  const best = list => list.sort((a,b)=>amount(b)-amount(a)||orderByPriority(a,b))[0];
  const applied=[];
  function apply(p){
    const value=amount(p);
    if(!value)return;
    const items=eligibleLines(p);
    const base=items.reduce((sum,line)=>sum+line.gross-line.discount,0);
    let cumulative=0, assigned=0;
    for (const line of items){
      cumulative+=line.gross-line.discount;
      const next=Number(BigInt(cumulative)*BigInt(value)/BigInt(base));
      line.discount+=next-assigned;
      assigned=next;
    }
    applied.push({id:p.id,source:p.source,code:p.code,priority_order:Number(p.priority_order||0),sequence:applied.length+1,amount:value,conditions:p});
  }
  const headquarters=available.filter(p=>p.scope==='company');
  const exclusive=best(headquarters.filter(p=>!p.stackable));
  if(exclusive)apply(exclusive);
  else {
    for(const p of headquarters.sort(orderByPriority))apply(p);
    const branch=best(available.filter(p=>p.scope==='store'&&(!applied.length||p.stackable)));
    if(branch) apply(branch);
  }
  return {
    discount:applied.reduce((sum,p)=>sum+p.amount,0),code:applied[0]?.code||null,
    snapshot:{applied,lines:remaining.map(({id,discount})=>({product_id:id,discount}))}
  };
}
