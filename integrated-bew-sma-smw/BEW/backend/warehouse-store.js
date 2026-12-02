import {pool,rows,tx} from './db.js';
const sql=(db,statement,values)=>rows(statement,values,db);
const transaction=tx;

export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {status});
}

export function text(value, max, required = true) {
  check(typeof value === 'string' && value.trim().length <= max && (!required || value.trim().length > 0), 'Thông tin bắt buộc bị thiếu hoặc quá dài.');
  return value.trim();
}

export function integer(value, min = 1, max = 2147483647) {
  const number = Number(value);
  const numeric = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value));
  check(numeric && Number.isSafeInteger(number) && number >= min && number <= max, 'Mã hoặc số lượng không hợp lệ.');
  return number;
}

function linesFrom(source, costing = false) {
  check(Array.isArray(source) && source.length > 0 && source.length <= 50, 'Chọn từ 1 đến 50 mã SKU.');
  const seen = new Set();
  return source.map(line => {
    check(line && typeof line === 'object', 'Dòng hàng không hợp lệ.');
    const product = integer(line.product_id);
    check(!seen.has(product), 'Mỗi SKU chỉ xuất hiện một lần.');
    seen.add(product);
    return {product, quantity: integer(line.quantity,1,1000000), cost: costing ? integer(line.unit_cost,0,99999999999) : null};
  }).sort((a,b) => a.product-b.product);
}

async function validProduct(db, id, activeOnly = true) {
  const [product] = await sql(db, 'SELECT id,active FROM products WHERE id=? FOR SHARE', [id]);
  check(product && (!activeOnly || product.active), 'SKU không tồn tại hoặc đã ngừng kinh doanh.', 409);
}

const requestHeader = `SELECT r.*,s.name AS store_name,
  CASE WHEN r.status='rejected' THEN TIMESTAMPADD(MINUTE,30,r.resolved_at) END AS retry_at
  FROM wm_requests r JOIN stores s ON s.id=r.store_id`;
export function requests(store = null) {
  return store === null
    ? sql(pool, requestHeader + ' ORDER BY r.id DESC')
    : sql(pool, requestHeader + ' WHERE r.store_id=? ORDER BY r.id DESC', [store]);
}

async function requestDetails(db, id, store = null) {
  const [request] = await sql(db, requestHeader + ' WHERE r.id=?' + (store === null ? '' : ' AND r.store_id=?'), store === null ? [id] : [id,store]);
  check(request, 'Không tìm thấy yêu cầu.', 404);
  request.lines = await sql(db, `SELECT l.*,p.sku,p.name,COALESCE(i.on_hand-i.reserved-i.blocked,0) AS available FROM wm_request_lines l
    JOIN products p ON p.id=l.product_id LEFT JOIN wm_inventory i ON i.product_id=p.id WHERE l.request_id=? ORDER BY l.product_id`, [id]);
  request.events = await sql(db, 'SELECT * FROM wm_request_events WHERE request_id=? ORDER BY id', [id]);
  return request;
}

function event(db, id, actor, name, note = '') {
  return sql(db, 'INSERT INTO wm_request_events(request_id,actor_id,actor_name,event,note) VALUES (?,?,?,?,?)', [id,actor.id,actor.name,name,note]);
}

async function lockStore(db, store) {
  const [branch] = await sql(db, 'SELECT id FROM stores WHERE id=? FOR UPDATE', [store]);
  check(branch, 'Không tìm thấy cửa hàng.', 404);
}

async function lockRequest(db, id, store) {
  const [request] = await sql(db, 'SELECT * FROM wm_requests WHERE id=? AND store_id=? FOR UPDATE', [id,store]);
  check(request, 'Không tìm thấy yêu cầu.', 404);
  return request;
}

export const storeRequestDetails = (id, store) => requestDetails(pool,id,store);

export function storeRequest(actor, id, operation, input) {
  const store = actor.store_id;
  const cancel = operation === 'cancel';
  const reason = cancel ? '' : text(input.reason,255);
  const lines = cancel ? [] : linesFrom(input.lines);
  return transaction(async db => {
    await lockStore(db, store);
    if (id) {
      const request = await lockRequest(db, id, store);
      check(request.status === 'pending', 'Yêu cầu chỉ được sửa hoặc hủy khi đang chờ.', 409);
      if (cancel) {
        await sql(db, "UPDATE wm_requests SET status='cancelled',resolved_at=NOW() WHERE id=?", [id]);
        await event(db,id,actor,'cancelled');
        return id;
      }
      await sql(db, 'UPDATE wm_requests SET reason=? WHERE id=?', [reason,id]);
      await sql(db, 'DELETE FROM wm_request_lines WHERE request_id=?', [id]);
    } else {
      const [recent] = await sql(db, `SELECT id FROM wm_requests WHERE store_id=? AND status='rejected'
        AND resolved_at>NOW()-INTERVAL 30 MINUTE ORDER BY resolved_at DESC LIMIT 1`, [store]);
      check(!recent,'Cần chờ tối thiểu 30 phút sau khi yêu cầu bị từ chối.',409);
      const result = await sql(db, 'INSERT INTO wm_requests(store_id,actor_id,actor_name,reason) VALUES (?,?,?,?)', [store,actor.id,actor.name,reason]);
      id = result.insertId;
    }
    for (const line of lines) {
      await validProduct(db,line.product);
      await sql(db,'INSERT INTO wm_request_lines(request_id,product_id,quantity) VALUES (?,?,?)',[id,line.product,line.quantity]);
    }
    await event(db,id,actor,operation === 'create' ? 'pending' : 'edited',reason);
    return id;
  });
}
