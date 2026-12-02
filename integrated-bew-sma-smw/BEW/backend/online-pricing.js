import {rows} from './db.js';
import {check,integer,tier} from './domain.js';
import {calculateDiscount} from './promotions.js';

export async function priceOnlineOrder(db,user,store,input,{lockStock=false}={}){
  check(Array.isArray(input.items) && input.items.length>0 && input.items.length<=30,'Giỏ hàng không hợp lệ');
  const merged=new Map();
  for(const item of input.items){
    const id=integer(item.product_id);
    const quantity=integer(item.quantity,1,100);
    merged.set(id,(merged.get(id)||0)+quantity);
  }
  const lines=[];
  let subtotal=0;
  for(const [id,qty] of [...merged].sort((a,b)=>a[0]-b[0])){
    integer(qty,1,100);
    const [product]=await rows(`SELECT p.*,i.quantity-i.reserved-i.blocked AS quantity
      FROM products p JOIN inventory i ON i.product_id=p.id WHERE p.id=? AND i.store_id=? AND p.active=1${lockStock?' FOR UPDATE':''}`,[id,store],db);
    check(product && product.quantity>=qty,'Tạm hết hàng tại cửa hàng đã chọn: '+(product?.name||id),409);
    subtotal+=product.price*qty;
    lines.push({...product,qty});
  }
  const [{spend}]=await rows("SELECT COALESCE(SUM(total-refund_total),0) spend FROM orders WHERE user_id=? AND status='completed'",[user.id],db);
  const code=input.promo_code==null || input.promo_code==='' ? null : String(input.promo_code).trim().toUpperCase();
  check(!code || code.length<=40,'Mã ưu đãi không hợp lệ');
  const promotion=await calculateDiscount(db,{store,channel:'online',customer:{...user,tier:tier(spend)},lines,code});
  return {lines,subtotal,total:subtotal-promotion.discount,...promotion};
}
