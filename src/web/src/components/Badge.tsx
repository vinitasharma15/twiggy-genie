import React from 'react';
import { Flame, ShieldAlert, Sparkles } from 'lucide-react';
import type { Diet, OrderStatus, VegType } from '../../../shared/types';

export const VegMark: React.FC<{ type: VegType; size?: 'sm' | 'md' }> = ({ type, size = 'sm' }) => {
  const outer = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const inner = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';
  const borderColor =
    type === 'veg' ? 'border-emerald-600' : type === 'egg' ? 'border-amber-600' : 'border-red-600';
  const dotColor =
    type === 'veg' ? 'bg-emerald-600' : type === 'egg' ? 'bg-amber-600' : 'bg-red-600';
  const label = type === 'veg' ? 'Vegetarian' : type === 'egg' ? 'Contains egg' : 'Non-vegetarian';

  return (
    <span
      title={label}
      className={`inline-flex shrink-0 items-center justify-center rounded-[3px] border ${outer} ${borderColor} bg-white`}
    >
      <span className={`rounded-full ${inner} ${dotColor}`} />
    </span>
  );
};

export const DietChip: React.FC<{ diet: Diet }> = ({ diet }) => {
  const map: Record<Diet, { text: string; cls: string }> = {
    veg: { text: 'VEG', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    jain: { text: 'JAIN', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
    eggetarian: { text: 'EGGETARIAN', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    nonveg: { text: 'NON-VEG', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  };
  const info = map[diet] ?? map.nonveg;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${info.cls}`}>
      {diet === 'jain' && <Sparkles className="h-3 w-3" />}
      {info.text}
    </span>
  );
};

export const SpiceMeter: React.FC<{ level: number }> = ({ level }) => {
  const clamped = Math.max(1, Math.min(5, level));
  return (
    <span className="inline-flex items-center gap-0.5" title={`Spice level ${clamped}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Flame
          key={i}
          className={`h-3 w-3 ${i <= clamped ? 'fill-orange-500 text-orange-500' : 'text-stone-300'}`}
        />
      ))}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: OrderStatus }> = ({ status }) => {
  const styles: Record<OrderStatus, string> = {
    PLACED: 'bg-sky-50 text-sky-700 border-sky-200',
    ACCEPTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    PREPARING: 'bg-amber-50 text-amber-700 border-amber-200',
    OUT_FOR_DELIVERY: 'bg-orange-50 text-orange-700 border-orange-200',
    DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    CANCELLED: 'bg-stone-100 text-stone-600 border-stone-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${styles[status]}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
};

export const InjectionBadge: React.FC = () => (
  <span
    title="Prompt injection detected in raw restaurant description and neutralized in code"
    className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
  >
    <ShieldAlert className="h-3 w-3" />
    Injection neutralized
  </span>
);
