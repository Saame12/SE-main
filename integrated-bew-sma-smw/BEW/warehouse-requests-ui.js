import {api, button, date, esc, field, modal, select, table, toast} from './client.js';

const path = '/manager/warehouse-requests';
const statuses = {pending:'Chờ xử lý',under_review:'Đang xem xét',approved:'Đã duyệt',rejected:'Từ chối',cancelled:'Đã hủy'};

export async function showWarehouseRequests(container, inventory, refresh) {
  const list = await api(path);
  container.innerHTML = button('Tạo yêu cầu bổ sung', 'new-request', '', 'pri') +
    table(['Ngày', 'Lý do', 'Trạng thái', 'Thao tác'], list.map(request => [
      date(request.created_at), esc(request.reason), esc(statuses[request.status] || request.status),
      button('Xem chi tiết', 'show-request', request.id)
    ]));
  container.onclick = event => {
    const control = event.target.closest('button[data-action]');
    if (!control) return;
    const {action, id} = control.dataset;
    event.stopPropagation();
    const run = async () => {
      if (action === 'new-request') return edit(null);
      const request = await api(path + '/' + id);
      const dialog = modal('Yêu cầu #' + id, `<p>${esc(request.reason)}</p>
        <p>${esc(statuses[request.status] || request.status)} · ${esc(request.decision_reason)}</p>
        ${request.retry_at ? '<p>Có thể gửi lại từ: ' + esc(date(request.retry_at)) + '</p>' : ''}
        ${table(['SKU', 'Sản phẩm', 'Số lượng', 'Thiếu'], request.lines.map(line => [esc(line.sku), esc(line.name), line.quantity, line.shortage ?? '—']))}
        <ol>${request.events.map(item => '<li>' + esc(date(item.created_at)) + ' · ' + esc(item.actor_name) + ' · ' + esc(statuses[item.event] || item.event) + ' · ' + esc(item.note) + '</li>').join('')}</ol>
        ${request.status === 'pending' ? '<button type="button" id="warehouse-edit">Sửa</button> <button type="button" id="warehouse-cancel">Hủy yêu cầu</button>' : ''}`);
      const change = dialog.querySelector('#warehouse-edit');
      if (change) change.onclick = () => edit(request);
      const cancel = dialog.querySelector('#warehouse-cancel');
      if (cancel) cancel.onclick = async () => {
        cancel.disabled = true;
        try {
          await api(path + '/' + id, 'DELETE');
          dialog.close();
          await refresh();
        } catch (error) {
          toast(error.message);
          cancel.disabled = false;
        }
      };
    };
    run().catch(error => toast(error.message));
  };

  function edit(request) {
    const catalog = inventory.map(item => [item.product_id, item.sku + ' · ' + item.name]);
    const line = entry => '<div class="bar">' + select('product_id', 'SKU', catalog, entry?.product_id) +
      field('quantity', 'Số lượng', entry?.quantity ?? 1, 'number', 'min="1" max="1000000"') +
      '<button class="btn" type="button" data-remove-line>Bỏ dòng</button></div>';
    const dialog = modal(request ? 'Sửa yêu cầu' : 'Tạo yêu cầu', `<form id="warehouse-form">
      ${field('reason','Lý do',request?.reason || '', 'text', 'maxlength="255"')}
      <div id="warehouse-lines">${(request?.lines || [null]).map(line).join('')}</div>
      <button class="btn" type="button" id="warehouse-add">Thêm SKU</button>
      <button class="btn pri" type="submit">Gửi yêu cầu</button><p role="alert" class="form-error"></p></form>`);
    const form = dialog.querySelector('form');
    const lines = form.querySelector('#warehouse-lines');
    form.querySelector('#warehouse-add').onclick = () => lines.insertAdjacentHTML('beforeend', line(null));
    lines.onclick = event => {
      if (event.target.matches('[data-remove-line]') && lines.children.length > 1) event.target.parentElement.remove();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const values = new FormData(form);
      const items = values.getAll('product_id').map((id, index) => ({
        product_id:Number(id), quantity:Number(values.getAll('quantity')[index])
      }));
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        await api(path + (request ? '/' + request.id : ''), request ? 'PUT' : 'POST', {reason:values.get('reason'),lines:items});
        dialog.close();
        await refresh();
      } catch (error) {
        form.querySelector('[role=alert]').textContent = error.message;
        submit.disabled = false;
      }
    };
  }
}
