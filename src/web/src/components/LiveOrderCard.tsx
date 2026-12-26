import React, { useEffect, useState } from 'react';
import { Check, FastForward, MapPin, Radio, XCircle } from 'lucide-react';
import { ORDER_LIFECYCLE, type Order } from '../../../shared/types';
import { advanceOrderApi, cancelOrderApi, subscribeOrderSSE } from '../api';
import { StatusBadge } from './Badge';

export const LiveOrderCard: React.FC<{
  initialOrder: Order;
  onOrderUpdated?: (order: Order) => void;
}> = ({ initialOrder, onOrderUpdated }) => {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
    const unsubscribe = subscribeOrderSSE(order.id, (updated) => {
      setOrder(updated);
      onOrderUpdated?.(updated);
    });
    return unsubscribe;
  }, [order.id, order.status, onOrderUpdated]);

  const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
  const isLive = order.status !== 'DELIVERED' && order.status !== 'CANCELLED';

  const handleAdvance = async () => {
    setBusy(true);
    try {
      const updated = await advanceOrderApi(order.id);
      setOrder(updated);
      onOrderUpdated?.(updated);
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      const updated = await cancelOrderApi(order.id);
      setOrder(updated);
      onOrderUpdated?.(updated);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/80 px-4 py-2.5">
        <div className="flex items-center gap-2">
          {isLive && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
              <Radio className="h-3 w-3 animate-pulse" />
              LIVE SSE
            </span>
          )}
          <code className="font-mono-data text-xs font-bold text-stone-800">{order.id}</code>
        </div>
        <StatusBadge status={order.status} />
      </div>

      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-stone-900">{order.restaurant_name}</h4>
            <p className="text-xs text-stone-500">
              {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono-data text-sm font-bold text-stone-900">₹{order.total}</div>
            {isLive && (
              <div className="text-[11px] font-medium text-orange-600">
                ~{order.remaining_minutes} min left
              </div>
            )}
          </div>
        </div>

        {/* Progress Stepper */}
        {order.status !== 'CANCELLED' ? (
          <div className="mt-4">
            <div className="relative flex items-center justify-between">
              <div className="absolute left-0 right-0 top-3 h-0.5 bg-stone-200" />
              <div
                className="absolute left-0 top-3 h-0.5 bg-[#F95721] transition-all duration-500"
                style={{
                  width: `${currentIdx >= 0 ? (currentIdx / (ORDER_LIFECYCLE.length - 1)) * 100 : 0}%`,
                }}
              />
              {ORDER_LIFECYCLE.map((step, i) => {
                const done = i < currentIdx || order.status === 'DELIVERED';
                const active = i === currentIdx && order.status !== 'DELIVERED';
                return (
                  <div key={step} className="relative z-10 flex flex-col items-center gap-1">
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[10px] font-bold transition ${
                        done
                          ? 'border-[#F95721] bg-[#F95721] text-white'
                          : active
                            ? 'border-[#F95721] bg-white text-[#F95721] ring-4 ring-orange-100'
                            : 'border-stone-300 bg-white text-stone-400'
                      }`}
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </div>
                    <span
                      className={`text-[9px] font-semibold tracking-tight ${
                        done || active ? 'text-stone-800' : 'text-stone-400'
                      }`}
                    >
                      {step.replace('OUT_FOR_DELIVERY', 'ON WAY')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-600">
            <XCircle className="h-4 w-4 text-stone-500" />
            This order was cancelled.
          </div>
        )}

        <div className="mt-3 flex items-start gap-1.5 text-[11px] text-stone-500">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
          <span>{order.delivery_address}</span>
        </div>

        {(isLive || order.can_cancel) && (
          <div className="mt-3 flex items-center gap-2 border-t border-stone-100 pt-3">
            {isLive && (
              <button
                type="button"
                disabled={busy}
                onClick={handleAdvance}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 transition hover:bg-stone-100 disabled:opacity-50"
              >
                <FastForward className="h-3.5 w-3.5" />
                Advance stage
              </button>
            )}
            {order.can_cancel && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancel}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                Cancel order
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
