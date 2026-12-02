import {rows, tx} from './db.js';
import {check} from './domain.js';

const configuredMinutes = Number(process.env.BEW_RESERVATION_MINUTES || 30);
export const reservationMinutes = Number.isSafeInteger(configuredMinutes) && configuredMinutes > 0 && configuredMinutes <= 1440 ? configuredMinutes : 30;

export async function changeReservation(db, order, next, actorId = order.user_id) {
  if (!order.stock_state || order.stock_state === next) return;
  const previous = order.stock_state;
  const lines = await rows('SELECT product_id,quantity FROM order_items WHERE order_id=? ORDER BY product_id', [order.id], db);
  for (const line of lines) {
    const [stock] = await rows('SELECT quantity,reserved,blocked FROM inventory WHERE store_id=? AND product_id=? FOR UPDATE', [order.store_id,line.product_id],db);
    check(stock,'Không tìm thấy dòng tồn kho',409);
    const held = (next === 'reserved' ? line.quantity : 0) - (previous === 'reserved' ? line.quantity : 0);
    const consumed = (next === 'deducted' ? line.quantity : 0) - (previous === 'deducted' ? line.quantity : 0);
    check(stock.reserved + held >= 0 && stock.quantity - consumed >= stock.reserved + held + stock.blocked,
      'Tạm hết hàng tại cửa hàng đã chọn',409);
    await rows('UPDATE inventory SET quantity=quantity-?,reserved=reserved+? WHERE store_id=? AND product_id=?',
      [consumed,held,order.store_id,line.product_id],db);
    await rows('INSERT INTO inventory_movements(store_id,product_id,actor_id,delta,note) VALUES(?,?,?,?,?)',
      [order.store_id,line.product_id,actorId,-consumed,'Tồn đơn '+order.code+': '+previous+' → '+next],db);
  }
  await rows("UPDATE orders SET stock_state=?,reserved_until=IF(?='reserved',TIMESTAMPADD(MINUTE,?,NOW()),NULL) WHERE id=?",
    [next,next,reservationMinutes,order.id],db);
}

export async function releaseExpiredReservations() {
  const candidates = await rows("SELECT id FROM orders WHERE status='pending' AND payment_status<>'paid' AND stock_state='reserved' AND reserved_until<=NOW() ORDER BY id LIMIT 100");
  for (const {id} of candidates) await tx(async db => {
    const [order] = await rows("SELECT * FROM orders WHERE id=? AND status='pending' AND payment_status<>'paid' AND stock_state='reserved' AND reserved_until<=NOW() FOR UPDATE",[id],db);
    if (!order) return;
    await changeReservation(db,order,'released');
    if (order.payment_method === 'cash') {
      await rows("UPDATE orders SET status='cancelled' WHERE id=?",[id],db);
      await rows("UPDATE service_requests SET status='rejected',note='Đơn hết thời hạn giữ tồn' WHERE order_id=? AND status='pending'",[id],db);
    }
    await rows('INSERT INTO order_history(order_id,actor_id,status,note) VALUES(?,?,?,?)',
      [id,order.user_id,order.payment_method === 'cash' ? 'cancelled' : 'pending','Đã hết thời hạn giữ tồn'],db);
  });
}
