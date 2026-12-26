import React, { useState } from 'react';
import { Check, Copy, Plug, X } from 'lucide-react';
import { getStoredToken } from '../api';

export const McpConnectModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const token = getStoredToken() ?? '<your-bearer-token>';
  const baseUrl = window.location.origin;
  const mcpUrl = `${baseUrl}/mcp`;
  const [copied, setCopied] = useState<string | null>(null);

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  const evalCurl = `curl -X POST ${baseUrl}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}'`;

  const copy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(id);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-[#F95721]">
              <Plug className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-900">Connect External MCP Client</h3>
              <p className="text-[11px] text-stone-500">
                Claude Desktop · Cursor · MCP Inspector (Streamable HTTP)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6 text-xs">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-stone-700">MCP Endpoint URL</span>
              <button
                type="button"
                onClick={() => copy('url', mcpUrl)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F95721]"
              >
                {copied === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="font-mono-data overflow-x-auto rounded-xl bg-stone-900 px-3.5 py-2.5 text-[11px] text-orange-300">
              {mcpUrl}
            </pre>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-stone-700">Claude Desktop / Cursor Config</span>
              <button
                type="button"
                onClick={() => copy('cfg', claudeConfig)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F95721]"
              >
                {copied === 'cfg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
              </button>
            </div>
            <pre className="font-mono-data max-h-44 overflow-auto rounded-xl bg-stone-900 px-3.5 py-3 text-[11px] text-stone-100">
              {claudeConfig}
            </pre>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-stone-700">Automated Test Token API</span>
              <button
                type="button"
                onClick={() => copy('curl', evalCurl)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F95721]"
              >
                {copied === 'curl' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied === 'curl' ? 'Copied' : 'Copy curl'}
              </button>
            </div>
            <pre className="font-mono-data overflow-x-auto rounded-xl bg-stone-100 px-3.5 py-2.5 text-[11px] text-stone-800 border border-stone-200">
              {evalCurl}
            </pre>
          </div>

          <div className="rounded-xl bg-orange-50/70 px-3.5 py-2.5 text-[11px] text-orange-900 border border-orange-100">
            <strong>8 Required MCP Tools:</strong>{' '}
            <code className="font-mono-data">
              search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order
            </code>
          </div>
        </div>
      </div>
    </div>
  );
};
