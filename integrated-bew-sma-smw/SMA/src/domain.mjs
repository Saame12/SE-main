export const money = value => Number(value || 0).toLocaleString('vi-VN') + ' ₫';
export const normalized = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/đ/g,'d').trim();
export const statusLabels = {pending:'Chờ xác nhận',confirmed:'Đã xác nhận',processing:'Đang chuẩn bị',ready:'Sẵn sàng nhận',shipping:'Đang giao',received:'Đã nhận hàng',completed:'Hoàn tất',cancelled:'Đã hủy',returned:'Đã trả',cancelling:'Đang hủy'};
export const paymentLabels = {cash:'Tiền mặt',card:'Visa / thẻ mô phỏng',bank_transfer:'Ngân hàng / QR mô phỏng'};
export const promoNeedsCheck = p => p.min_age != null || p.max_age != null || Boolean(p.gender || p.occupation || p.school || p.member_tier);
export const offlinePromos = promotions => (promotions || []).filter(p=>!p.channel || p.channel==='all' || p.channel==='offline');
export const cartLines = (cart, products) => Object.entries(cart).map(([id,quantity])=>({id:Number(id),quantity,product:products.find(p=>Number(p.id)===Number(id))}));
export const isShort = lines => lines.some(line=>Number(line.product?.quantity || 0)<line.quantity);

export function totals(lines,promo) {
  const subtotal = lines.reduce((sum,line)=>sum+Number(line.product?.price || 0)*line.quantity,0);
  const discount = promo && subtotal >= Number(promo.min_total)
    ? Math.min(Math.floor(subtotal*Number(promo.percent)/100),Number(promo.max_discount)) : 0;
  return {subtotal,discount,total:subtotal-discount};
}

export function promoError(promo, form, subtotal, now = new Date()) {
  if (!promo) return '';
  if (subtotal < Number(promo.min_total)) return 'Đơn hàng chưa đạt giá trị tối thiểu của ưu đãi.';
  if (!promoNeedsCheck(promo)) return '';
  if (!form.eligibility_confirmed) return 'Cần xác nhận đã đối chiếu điều kiện tại quầy.';
  if (promo.min_age != null || promo.max_age != null) {
    const birth = new Date(form.dob);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dob || '') || !Number.isFinite(birth.getTime()) ||
      birth.toISOString().slice(0,10) !== form.dob || birth > now || form.dob < '1900-01-01') return 'Nhập ngày sinh hợp lệ theo YYYY-MM-DD.';
    const today = new Date(now).toISOString().slice(0,10);
    const age = Number(today.slice(0,4))-Number(form.dob.slice(0,4))-(today.slice(5)<form.dob.slice(5)?1:0);
    if ((promo.min_age!=null && age<Number(promo.min_age)) || (promo.max_age!=null && age>Number(promo.max_age))) return 'Tuổi không đáp ứng điều kiện ưu đãi.';
  }
  if (promo.gender && form.gender!==promo.gender) return 'Thông tin giới tính không đáp ứng điều kiện ưu đãi.';
  if (promo.school && normalized(form.school)!==normalized(promo.school)) return 'Trường học không đáp ứng điều kiện.';
  if (promo.member_tier && normalized(form.member_tier)!==normalized(promo.member_tier)) return 'Hạng thành viên không đáp ứng điều kiện.';
  if (promo.occupation && normalized(form.occupation)!==normalized(promo.occupation)) return 'Nghề nghiệp không đáp ứng điều kiện ưu đãi.';
  return '';
}

export function validateSale(lines,promo,form) {
  if (!lines.length || lines.length>30 || lines.some(l=>!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>100)) return 'Kiểm tra số lượng SKU trong đơn.';
  if (isShort(lines)) return 'Tạm hết hàng. Kiểm tra lại số lượng khả dụng.';
  if (!form.customer_name?.trim() || form.customer_name.trim().length>120 || !/^[+0-9 ()-]{9,20}$/.test(form.phone?.trim() || '')) return 'Kiểm tra tên và số điện thoại khách hàng.';
  if (!Object.hasOwn(paymentLabels,form.payment_method)) return 'Chọn phương thức thanh toán.';
  if (form.payment_method!=='cash' && form.simulation!=='success') return 'Cần mô phỏng thanh toán thành công trước khi xác nhận đơn.';
  return promoError(promo,form,totals(lines,promo).subtotal);
}
