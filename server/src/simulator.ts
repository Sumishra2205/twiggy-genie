import { EventEmitter } from 'node:events';
import { CONFIG } from './config.js';
import { OrderModel } from './models.js';
import { ORDER_STATUS_SEQUENCE, type OrderStatus, type OrderView } from './types.js';

const STATUS_NOTES: Record<Exclude<OrderStatus, 'CANCELLED'>, string> = {
  PLACED: 'Order received by Twiggy',
  ACCEPTED: 'Restaurant accepted your order',
  PREPARING: 'Kitchen is freshly preparing your dishes',
  OUT_FOR_DELIVERY: 'Delivery partner is on the way to your address',
  DELIVERED: 'Order delivered — enjoy your meal!',
};

class OrderSimulator extends EventEmitter {
  private timers = new Map<string, NodeJS.Timeout>();

  schedule(orderId: string, stepMs = CONFIG.simulatorStepMs): void {
    this.stop(orderId);
    const timer = setTimeout(() => {
      this.advance(orderId, stepMs).catch((err) => {
        console.error(`[Simulator] Failed to advance order ${orderId}:`, err instanceof Error ? err.message : err);
      });
    }, stepMs);
    timer.unref?.();
    this.timers.set(orderId, timer);
  }

  stop(orderId: string): void {
    const existing = this.timers.get(orderId);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(orderId);
    }
  }

  stopAll(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  async advance(orderId: string, stepMs = CONFIG.simulatorStepMs): Promise<OrderView | null> {
    const doc = await OrderModel.findOne({ id: orderId }).lean();
    if (!doc) {
      this.stop(orderId);
      return null;
    }

    const currentStatus = doc.status as OrderStatus;
    if (currentStatus === 'DELIVERED' || currentStatus === 'CANCELLED') {
      this.stop(orderId);
      return null;
    }

    const idx = ORDER_STATUS_SEQUENCE.indexOf(currentStatus);
    if (idx === -1 || idx >= ORDER_STATUS_SEQUENCE.length - 1) {
      this.stop(orderId);
      return null;
    }

    const nextStatus = ORDER_STATUS_SEQUENCE[idx + 1];
    const now = new Date();
    const history = [...(doc.statusHistory || [])];
    history.push({ status: nextStatus, at: now.toISOString(), note: STATUS_NOTES[nextStatus] });

    const remainingEta =
      nextStatus === 'DELIVERED'
        ? 0
        : Math.max(2, Math.round(doc.etaMinutes * (1 - (idx + 1) / ORDER_STATUS_SEQUENCE.length)));

    const saved = await OrderModel.findOneAndUpdate(
      { id: orderId, status: currentStatus },
      {
        $set: {
          status: nextStatus,
          statusHistory: history,
          etaMinutes: remainingEta,
          updatedAt: now,
        },
      },
      { new: true }
    ).lean();

    if (!saved) return null;

    const updated: OrderView = {
      id: saved.id,
      user_id: saved.userId,
      restaurant_id: saved.restaurantId,
      restaurant_name: saved.restaurantName,
      status: saved.status,
      items: saved.items,
      subtotal: saved.subtotal,
      delivery_fee: saved.deliveryFee,
      platform_fee: saved.platformFee,
      gst: saved.gst,
      total: saved.total,
      delivery_address: saved.deliveryAddress,
      city: saved.city,
      eta_minutes: saved.etaMinutes,
      status_history: saved.statusHistory,
      created_at: saved.createdAt instanceof Date ? saved.createdAt.toISOString() : String(saved.createdAt),
      updated_at: now.toISOString(),
    };

    this.emit(`order:${orderId}`, updated);
    this.emit(`user:${updated.user_id}`, updated);

    if (nextStatus !== 'DELIVERED') {
      this.schedule(orderId, stepMs);
    } else {
      this.stop(orderId);
    }

    return updated;
  }

  emitManual(order: OrderView): void {
    this.emit(`order:${order.id}`, order);
    this.emit(`user:${order.user_id}`, order);
  }
}

export const orderSimulator = new OrderSimulator();
