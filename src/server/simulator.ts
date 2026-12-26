import { EventEmitter } from 'node:events';
import { getDb } from './db.js';
import { ORDER_LIFECYCLE, type Order, type OrderStatus, type StatusHistoryEntry } from '../shared/types.js';

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and sent to the restaurant.',
  ACCEPTED: 'Restaurant accepted your order and queued it in the kitchen.',
  PREPARING: 'Chef is freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way!',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order cancelled.',
};

const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(200);

const timers = new Map<string, NodeJS.Timeout>();

export const DEFAULT_SIMULATOR_STEP_MS = 25000;

export function getStepMs(): number {
  const parsed = Number(process.env.SIMULATOR_STEP_MS ?? String(DEFAULT_SIMULATOR_STEP_MS));
  return Number.isFinite(parsed) && parsed >= 500 ? parsed : DEFAULT_SIMULATOR_STEP_MS;
}

export function subscribeOrderUpdates(
  orderId: string,
  listener: (order: Order) => void
): () => void {
  const eventName = `order:${orderId}`;
  orderEvents.on(eventName, listener);
  return () => {
    orderEvents.off(eventName, listener);
  };
}

export function emitOrderUpdate(order: Order): void {
  orderEvents.emit(`order:${order.id}`, order);
}

export function rowToOrder(row: Record<string, unknown>): Order {
  const items = JSON.parse(String(row.items_json ?? '[]'));
  const statusHistory = JSON.parse(String(row.status_history_json ?? '[]')) as StatusHistoryEntry[];
  const status = String(row.status) as OrderStatus;
  const etaMinutes = Number(row.eta_minutes ?? 30);
  const idx = ORDER_LIFECYCLE.indexOf(status);

  let remainingMinutes = 0;
  if (status === 'CANCELLED' || status === 'DELIVERED') {
    remainingMinutes = 0;
  } else if (idx >= 0) {
    const fraction = (ORDER_LIFECYCLE.length - 1 - idx) / (ORDER_LIFECYCLE.length - 1);
    remainingMinutes = Math.max(2, Math.round(etaMinutes * fraction));
  }

  return {
    id: String(row.id),
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    status,
    items,
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    eta_minutes: etaMinutes,
    remaining_minutes: remainingMinutes,
    delivery_address: String(row.delivery_address),
    confirmation_id: String(row.confirmation_id),
    status_history: statusHistory,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    next_status_at: row.next_status_at ? String(row.next_status_at) : null,
    can_cancel: status === 'PLACED' || status === 'ACCEPTED' || status === 'PREPARING',
  };
}

export function stopOrderSimulation(orderId: string): void {
  const t = timers.get(orderId);
  if (t) {
    clearTimeout(t);
    timers.delete(orderId);
  }
}

export function advanceOrderStatus(orderId: string): Order | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const currentStatus = String(row.status) as OrderStatus;
  if (currentStatus === 'DELIVERED' || currentStatus === 'CANCELLED') {
    stopOrderSimulation(orderId);
    return rowToOrder(row);
  }

  const idx = ORDER_LIFECYCLE.indexOf(currentStatus);
  if (idx < 0 || idx >= ORDER_LIFECYCLE.length - 1) {
    stopOrderSimulation(orderId);
    return rowToOrder(row);
  }
  const nextStatus = ORDER_LIFECYCLE[idx + 1];
  const now = new Date().toISOString();
  const history = JSON.parse(String(row.status_history_json ?? '[]')) as StatusHistoryEntry[];
  history.push({ status: nextStatus, at: now, note: STAGE_NOTES[nextStatus] });

  const nextStatusAt =
    nextStatus === 'DELIVERED' ? null : new Date(Date.now() + getStepMs()).toISOString();

  db.prepare(`
    UPDATE orders
    SET status = ?, status_history_json = ?, updated_at = ?, next_status_at = ?
    WHERE id = ?
  `).run(nextStatus, JSON.stringify(history), now, nextStatusAt, orderId);

  const updated = rowToOrder(
    db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>
  );
  emitOrderUpdate(updated);

  if (nextStatus !== 'DELIVERED') {
    scheduleOrderTick(orderId, getStepMs());
  } else {
    stopOrderSimulation(orderId);
  }
  return updated;
}

export function scheduleOrderTick(orderId: string, delayMs: number): void {
  stopOrderSimulation(orderId);
  const handle = setTimeout(() => {
    timers.delete(orderId);
    advanceOrderStatus(orderId);
  }, Math.max(250, delayMs));
  handle.unref?.();
  timers.set(orderId, handle);
}

export function startOrderSimulation(orderId: string): void {
  scheduleOrderTick(orderId, getStepMs());
}

/**
 * Re-hydrates active orders on server startup so restarts don't freeze lifecycles.
 */
export function resumeActiveSimulations(): void {
  const db = getDb();
  const active = db
    .prepare(
      `SELECT id, next_status_at FROM orders WHERE status NOT IN ('DELIVERED', 'CANCELLED')`
    )
    .all() as Array<{ id: string; next_status_at: string | null }>;

  for (const row of active) {
    const targetMs = row.next_status_at ? Date.parse(row.next_status_at) : Date.now() + getStepMs();
    const delay = Math.max(500, targetMs - Date.now());
    scheduleOrderTick(row.id, delay);
  }
}
