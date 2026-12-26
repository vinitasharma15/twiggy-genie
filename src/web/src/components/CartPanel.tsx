import React from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { CartSummary, UserProfile } from '../../../shared/types';
import { VegMark } from './Badge';

export const CartPanel: React.FC<{
  cart: CartSummary | null;
  user: UserProfile;
  busy?: boolean;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onPreview: () => void;
}> = ({ cart, user, busy, onUpdateQty, onClear, onPreview }) => {
  const itemCount = cart?.item_count ?? 0;
  const total = cart?.total ?? 0;
  const budgetPct = Math.min(100, Math.round((total / Math.max(1, user.default_budget)) * 100));

  return (
    <aside className="flex h-full flex-col border-l border-stone-200/80 bg-white">
      <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4.5 w-4.5 text-[#F95721]" />
          <h2 className="text-sm font-bold text-stone-900">Live Cart</h2>
          {itemCount > 0 && (
            <span className="rounded-full bg-[#F95721] px-2 py-0.5 text-[10px] font-bold text-white">
              {itemCount}
            </span>
          )}
        </div>
        {itemCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onClear}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-500 transition hover:text-rose-600 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {!cart || itemCount === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 px-4 py-10 text-center">
            <ShoppingBag className="mb-2 h-8 w-8 text-stone-300" />
            <p className="text-xs font-semibold text-stone-600">Your cart is empty</p>
            <p className="mt-1 text-[11px] text-stone-400">
              Ask Genie to find something delicious or browse Explore.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-stone-50 px-3 py-2.5">
              <div className="text-xs font-bold text-stone-900">{cart.restaurant_name}</div>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-stone-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3 text-orange-500" />~{cart.eta_minutes} min
                </span>
                <span>•</span>
                <span>{cart.distance_km.toFixed(1)} km</span>
              </div>
            </div>

            <div className="divide-y divide-stone-100">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegMark type={item.veg_type} />
                      <span className="truncate text-xs font-semibold text-stone-800">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-1 font-mono-data text-[11px] text-stone-500">
                      ₹{item.unit_price} each
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                        className="p-1 text-stone-600 transition hover:bg-stone-50 hover:text-stone-900 disabled:opacity-40"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="font-mono-data min-w-[20px] text-center text-xs font-bold text-stone-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                        className="p-1 text-stone-600 transition hover:bg-stone-50 hover:text-stone-900 disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="font-mono-data text-xs font-semibold text-stone-800">
                      ₹{item.line_total}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget Meter */}
            <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-stone-600">Budget meter</span>
                <span
                  className={`font-mono-data font-bold ${
                    cart.over_budget ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  ₹{total} / ₹{user.default_budget}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    cart.above_high_value_threshold
                      ? 'bg-rose-500'
                      : cart.over_budget
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
              {cart.above_high_value_threshold && (
                <div className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-rose-700">
                  <AlertTriangle className="h-3 w-3" />
                  Above ₹2,000 — requires double confirmation
                </div>
              )}
            </div>

            {/* Totals */}
            <div className="space-y-1 text-xs text-stone-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono-data">₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery</span>
                <span className="font-mono-data">₹{cart.delivery_fee}</span>
              </div>
              <div className="flex justify-between">
                <span>GST (5%)</span>
                <span className="font-mono-data">₹{cart.tax}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-stone-900">
                <span>Grand Total</span>
                <span className="font-mono-data">₹{cart.total}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onPreview}
              className="w-full rounded-xl bg-[#F95721] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#EA4310] disabled:opacity-50"
            >
              Preview Order & Get Confirmation ID
            </button>
          </div>
        )}
      </div>

      {/* Active Safety Shield Footer */}
      <div className="border-t border-stone-100 bg-emerald-50/40 px-5 py-3.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          Code-Enforced Guardrails Active
        </div>
        <ul className="mt-1.5 space-y-1 text-[10px] text-emerald-900/80">
          <li>• Diet lock: <strong className="uppercase">{user.diet}</strong></li>
          <li>
            • Allergen block:{' '}
            <strong>
              {user.allergens.length > 0 ? user.allergens.join(', ') : 'none configured'}
            </strong>
          </li>
          <li>• Closed restaurants & prompt injections blocked</li>
          <li>• Confirmation ID required · Re-confirm &gt; ₹2,000</li>
        </ul>
      </div>
    </aside>
  );
};
