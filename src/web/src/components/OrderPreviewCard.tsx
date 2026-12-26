import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, MapPin, ShieldCheck } from 'lucide-react';
import type { OrderPreview } from '../../../shared/types';
import { VegMark } from './Badge';

export const OrderPreviewCard: React.FC<{
  preview: OrderPreview;
  disabled?: boolean;
  onConfirm: (preview: OrderPreview, confirmHighValue: boolean) => Promise<void>;
  onCancel?: () => void;
}> = ({ preview, disabled, onConfirm, onCancel }) => {
  const [highValueAck, setHighValueAck] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setError(null);
    setLoading(true);
    try {
      await onConfirm(preview, preview.requires_high_value_confirmation ? highValueAck : false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not place order');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-orange-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-orange-100 bg-orange-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-orange-600" />
          <span className="text-xs font-bold tracking-wide text-orange-900 uppercase">
            Order Preview · Confirmation Required
          </span>
        </div>
        <code className="font-mono-data rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-600 border border-orange-200">
          {preview.confirmation_id}
        </code>
      </div>

      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-sm font-bold text-stone-900">{preview.restaurant_name}</h4>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-stone-600">
            <Clock className="h-3.5 w-3.5 text-orange-500" />
            ~{preview.eta_minutes} min
          </span>
        </div>

        <div className="mt-2.5 divide-y divide-stone-100">
          {preview.items.map((item) => (
            <div key={item.dish_id} className="flex items-center justify-between py-1.5 text-xs">
              <div className="flex items-center gap-2">
                <VegMark type={item.veg_type} />
                <span className="font-medium text-stone-800">
                  {item.quantity} × {item.name}
                </span>
              </div>
              <span className="font-mono-data font-medium text-stone-700">₹{item.line_total}</span>
            </div>
          ))}
        </div>

        <div className="mt-3 space-y-1 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono-data">₹{preview.subtotal}</span>
          </div>
          <div className="flex justify-between">
            <span>Delivery fee</span>
            <span className="font-mono-data">₹{preview.delivery_fee}</span>
          </div>
          <div className="flex justify-between">
            <span>Taxes & GST (5%)</span>
            <span className="font-mono-data">₹{preview.tax}</span>
          </div>
          <div className="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-stone-900">
            <span>Total</span>
            <span className="font-mono-data">₹{preview.total}</span>
          </div>
        </div>

        {preview.delivery_address?.trim() ? (
          <div className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-600">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
            <span>
              <strong className="font-semibold text-stone-800">Delivery address:</strong>{' '}
              {preview.delivery_address}
            </span>
          </div>
        ) : (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>No delivery address saved. Please add one in Profile before ordering.</span>
          </div>
        )}

        {preview.over_budget && !preview.requires_high_value_confirmation && (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Exceeds your default budget of ₹{preview.default_budget}.</span>
          </div>
        )}

        {preview.requires_high_value_confirmation && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              High-Value Order Guardrail (&gt; ₹{preview.high_value_threshold})
            </div>
            <label className="mt-2 flex cursor-pointer items-start gap-2 text-[11px]">
              <input
                type="checkbox"
                checked={highValueAck}
                onChange={(e) => setHighValueAck(e.target.checked)}
                disabled={disabled || loading}
                className="mt-0.5 accent-rose-600"
              />
              <span>
                Yes, I explicitly re-confirm placing this <strong>₹{preview.total}</strong> order.
              </span>
            </label>
          </div>
        )}

        {error && (
          <div className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{error}</div>
        )}

        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            disabled={
              disabled ||
              loading ||
              !preview.delivery_address?.trim() ||
              (preview.requires_high_value_confirmation && !highValueAck)
            }
            onClick={handleConfirm}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F95721] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#EA4310] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {loading ? 'Placing order…' : `Confirm & Pay ₹${preview.total}`}
          </button>
          {onCancel && (
            <button
              type="button"
              disabled={disabled || loading}
              onClick={onCancel}
              className="rounded-xl border border-stone-200 px-3.5 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 disabled:opacity-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
