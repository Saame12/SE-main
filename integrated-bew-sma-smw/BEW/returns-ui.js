import {api, button, esc, field, formDialog, money, select, table} from './client.js';

const statusNames = {requested:'Đã tiếp nhận',under_review:'Đang kiểm tra',approved:'Đã duyệt',item_received:'Đã nhận hàng',completed:'Hoàn tất',rejected:'Từ chối'};
const actions = {
  requested:[['under_review','Kiểm tra yêu cầu']],
  under_review:[['approved','Duyệt'],['rejected','Từ chối']],
  approved:[['item_received','Kiểm nhận hàng']],
  item_received:[['completed','Hoàn tất và hoàn tiền']]
};
export function returnControls(order) {
  if (order.status !== 'completed') return '';
  const cases = order.return_cases || [];
  return '<h3>Đổi / Trả hàng</h3>' +
    button('Tiếp nhận đổi hoặc trả hàng','return-create',order.id) +
    table(['Mã', 'Lý do', 'Trạng thái', 'Tiền hoàn', 'Thao tác'], cases.map(record=>[
      '#'+record.id+(record.replacement_product_id?' · Đổi hàng':' · Trả hàng'), esc(record.reason), esc(statusNames[record.status]), money(record.refund_total),
      (actions[record.status] || []).map(([status,title])=>button(title,'return-'+status,order.id+':'+record.id)).join(' ')
    ]));
}
export function returnAction(order, action, caseId, inventory, refreshOrder) {
  if (action === 'create') {
    return formDialog('Tiếp nhận đổi / trả · '+order.code,
      order.items.map(item=>field('qty_'+item.id,item.name+' (đã mua '+item.quantity+')','0','number','min="0" max="'+item.quantity+'"')).join('') +
      select('replacement_product_id','Hàng thay thế',[['','Trả hàng, không chọn SKU thay thế'],...inventory.map(item=>[item.product_id,item.sku+' · '+item.name])]) +
      field('replacement_quantity','Số lượng hàng thay thế','1','number','min="1" max="100"') +
      field('reason','Lý do','','text','maxlength="255"'),async values=>{
        const lines=order.items.map(item=>({id:item.id,quantity:Number(values['qty_'+item.id])})).filter(line=>line.quantity>0);
        await api('/manager/orders/'+order.id+'/returns','POST',{reason:values.reason,lines,
          replacement_product_id:values.replacement_product_id,replacement_quantity:values.replacement_quantity});
        await refreshOrder();
      });
  }
  const record = order.return_cases.find(item=>item.id===caseId);
  const title = actions[record?.status]?.find(([status])=>status===action)?.[1];
  if (!title) return;
  let fields = '';
  if (action==='item_received') fields=record.lines.map(line=>'<label class="live-field">'+esc(line.name)+' · '+line.quantity+
    '<select name="sellable_'+line.order_item_id+'"><option value="yes">Có thể bán lại</option><option value="no">Khóa tồn</option></select></label>').join('');
  if (action==='completed') {
    const replacement=Number(record.replacement_price||0)*Number(record.replacement_quantity||0);
    const difference=replacement-record.lines.reduce((total,line)=>total+Number(line.refund_amount),0);
    fields='<p>'+(difference>0?'Thu bù: ':difference<0?'Hoàn tiền: ':'Chênh lệch: ')+money(Math.abs(difference))+'</p>'+
      '<label><input type="checkbox" name="refund" required> Đã xử lý chênh lệch theo phương thức của đơn</label>';
  }
  if (action==='rejected') fields=field('note','Lý do từ chối','','text','maxlength="255"');
  return formDialog(title,fields || '<p>Xác nhận chuyển bước xử lý.</p>',async values=>{
    const inspection=Object.fromEntries(record.lines.map(line=>[line.order_item_id,values['sellable_'+line.order_item_id]==='yes']));
    await api('/manager/returns/'+record.id,'PATCH',{status:action,note:values.note,inspection,refund_confirmed:values.refund==='on'});
    await refreshOrder();
  });
}
