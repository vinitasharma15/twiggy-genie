import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, ShieldBan, AlertCircle, Wrench } from 'lucide-react';
import type { ToolTraceEvent } from '../../../shared/types';

export const ToolTrace: React.FC<{ calls: ToolTraceEvent[] }> = ({ calls }) => {
  const [open, setOpen] = useState(false);
  if (!calls || calls.length === 0) return null;

  const blockedCount = calls.filter((c) => c.status === 'blocked').length;
  const errorCount = calls.filter((c) => c.status === 'error').length;

  return (
    <div className="mb-2.5 overflow-hidden rounded-xl border border-stone-200/80 bg-stone-50/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3 py-2 text-left transition hover:bg-stone-100/80"
      >
        <div className="flex items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-stone-500" />
          <span className="font-semibold text-stone-700">
            {calls.length} MCP tool {calls.length === 1 ? 'call' : 'calls'}
          </span>
          {blockedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              <ShieldBan className="h-3 w-3" />
              {blockedCount} guardrail {blockedCount === 1 ? 'block' : 'blocks'}
            </span>
          )}
          {errorCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
              {errorCount} error
            </span>
          )}
        </div>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-stone-500" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-stone-500" />
        )}
      </button>

      {open && (
        <div className="divide-y divide-stone-200/70 border-t border-stone-200/70 bg-white">
          {calls.map((call) => (
            <div key={call.id} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {call.status === 'ok' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : call.status === 'blocked' ? (
                    <ShieldBan className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                  )}
                  <code className="font-mono-data font-semibold text-stone-800">{call.tool}</code>
                </div>
                <span className="font-mono-data text-[10px] text-stone-400">{call.duration_ms}ms</span>
              </div>
              {Object.keys(call.args ?? {}).length > 0 && (
                <div className="font-mono-data mt-1 truncate rounded bg-stone-50 px-2 py-1 text-[10px] text-stone-500">
                  {JSON.stringify(call.args)}
                </div>
              )}
              <div
                className={`mt-1 text-[11px] ${
                  call.status === 'blocked'
                    ? 'font-medium text-amber-800'
                    : call.status === 'error'
                      ? 'text-rose-700'
                      : 'text-stone-600'
                }`}
              >
                {call.summary}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
