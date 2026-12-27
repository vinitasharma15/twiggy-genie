import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  LogOut,
  MessageSquare,
  Package,
  Plug,
  RotateCcw,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type {
  CartSummary,
  ChatMessage,
  Order,
  OrderPreview,
  ToolTraceEvent,
  UserPreferences,
  UserProfile,
} from '../../shared/types';
import {
  clearCartApi,
  deleteAccount,
  fetchCart,
  fetchMe,
  fetchPreferences,
  getStoredToken,
  placeOrderApi,
  previewCartOrder,
  setStoredToken,
  streamChat,
  updateCartItemQty,
} from './api';
import { AuthScreen } from './components/AuthScreen';
import { DietChip } from './components/Badge';
import { CartPanel } from './components/CartPanel';
import { LiveOrderCard } from './components/LiveOrderCard';
import { McpConnectModal } from './components/McpConnectModal';
import { OrderPreviewCard } from './components/OrderPreviewCard';
import { ToolTrace } from './components/ToolTrace';
import { ExplorePage } from './pages/ExplorePage';
import { OrdersPage } from './pages/OrdersPage';
import { ProfilePage } from './pages/ProfilePage';

type Tab = 'chat' | 'explore' | 'orders' | 'profile';

/**
 * Lightweight safe inline renderer for **bold**, `code`, and bullets (no raw HTML injection).
 */
function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-bold text-stone-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="font-mono-data rounded bg-stone-100 px-1 py-0.5 text-[11px] text-stone-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function RichText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-stone-800">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#F95721]" />
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Chat state
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [liveTools, setLiveTools] = useState<ToolTraceEvent[]>([]);
  const [liveText, setLiveText] = useState('');
  const [livePreview, setLivePreview] = useState<OrderPreview | null>(null);
  const [liveOrder, setLiveOrder] = useState<Order | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const loadUserData = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([fetchCart(), fetchPreferences()]);
      setCart(c);
      setPrefs(p);
    } catch {
      // ignore initial errors
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    fetchMe()
      .then((res) => {
        setUser(res.user);
        return loadUserData();
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setBooting(false));
  }, [loadUserData]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveText, liveTools, streaming]);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setCart(null);
    setMessages([]);
    setSessionId(undefined);
    setTab('chat');
  };

  const handleDeleteAccount = async () => {
    const confirmed = window.confirm(
      'Are you sure you want to permanently delete your account? Your profile, cart, order history, and chat history will also be deleted. This action cannot be undone.'
    );

    if (!confirmed) return;

    try {
      await deleteAccount();
      handleLogout();
      window.alert('Your account has been deleted successfully.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not delete your account.';
      window.alert(message);
    }
  };

  const resetChat = () => {
    setSessionId(undefined);
    setMessages([]);
    setLiveTools([]);
    setLiveText('');
    setLivePreview(null);
    setLiveOrder(null);
  };

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? input).trim();
    if (!msg || streaming) return;
    setTab('chat');
    setInput('');
    setStreaming(true);
    setStatusLabel('Connecting to /mcp…');
    setLiveTools([]);
    setLiveText('');
    setLivePreview(null);
    setLiveOrder(null);

    const userMsg: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: msg,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    let accumulated = '';
    const collectedTools: ToolTraceEvent[] = [];
    let latestPreview: OrderPreview | null = null;
    let latestOrder: Order | null = null;

    await streamChat(msg, sessionId, {
      onSession: (id) => setSessionId(id),
      onStatus: (label) => setStatusLabel(label),
      onToolStart: (ev) => setStatusLabel(`Calling ${ev.tool}…`),
      onToolResult: (trace) => {
        collectedTools.push(trace);
        setLiveTools([...collectedTools]);
      },
      onDelta: (chunk) => {
        accumulated += chunk;
        setLiveText(accumulated);
      },
      onCart: (c) => setCart(c),
      onPreview: (p) => {
        latestPreview = p;
        setLivePreview(p);
      },
      onOrder: (o) => {
        latestOrder = o;
        setLiveOrder(o);
      },
      onDone: (payload) => {
        setSessionId(payload.session_id);
        setMessages((prev) => [
          ...prev,
          {
            ...payload.message,
            tool_calls: payload.message.tool_calls ?? collectedTools,
            preview: payload.message.preview ?? latestPreview,
            order: payload.message.order ?? latestOrder,
          },
        ]);
        void loadUserData();
      },
      onError: (errMsg) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: `Oops — ${errMsg}`,
            created_at: new Date().toISOString(),
            tool_calls: collectedTools,
          },
        ]);
      },
    });

    setStreaming(false);
    setStatusLabel(null);
    setLiveTools([]);
    setLiveText('');
    setLivePreview(null);
    setLiveOrder(null);
  };

  const handleConfirmPreview = async (preview: OrderPreview, confirmHighValue: boolean) => {
    const order = await placeOrderApi(preview.confirmation_id, confirmHighValue);
    const newCart = await fetchCart();
    setCart(newCart);
    setMessages((prev) => [
      ...prev,
      {
        id: `ord_msg_${Date.now()}`,
        role: 'assistant',
        content: `Confirmed! Your order **${order.id}** from **${order.restaurant_name}** is now **PLACED**. Live status updates are streaming right below.`,
        created_at: new Date().toISOString(),
        order,
      },
    ]);
    void fetchPreferences().then(setPrefs).catch(() => {});
  };

  const handleCartQty = async (dishId: string, qty: number) => {
    setCartBusy(true);
    try {
      setCart(await updateCartItemQty(dishId, qty));
    } finally {
      setCartBusy(false);
    }
  };

  const handleCartClear = async () => {
    setCartBusy(true);
    try {
      setCart(await clearCartApi());
    } finally {
      setCartBusy(false);
    }
  };

  const handleCartPreview = async () => {
    setCartBusy(true);
    setMobileCartOpen(false);
    setTab('chat');
    try {
      const preview = await previewCartOrder();
      setMessages((prev) => [
        ...prev,
        {
          id: `prv_${Date.now()}`,
          role: 'assistant',
          content: `Here's your itemized preview for **${preview.restaurant_name}** (₹${preview.total}). Review and confirm below before I place the order.`,
          created_at: new Date().toISOString(),
          preview,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `prv_err_${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Unable to preview cart.',
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setCartBusy(false);
    }
  };

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center bg-[#FAF8F5] text-xs font-semibold text-stone-500">
        Loading Twiggy Genie…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          void loadUserData();
        }}
      />
    );
  }

  const starterChips = [
    'Order something spicy under ₹300 that arrives in 30 minutes',
    'Bhai kuch tasty veg ₹350 ke andar dikhao, jaldi aaye',
    'Order from Dosa Junction 7, whatever they recommend',
    'Order 10 dishes for the office',
  ];

  // Track which confirmation_ids already have an order placed so buttons disable cleanly
  const placedOrderCount = messages.filter((m) => m.order).length;

  return (
    <div className="flex h-full flex-col bg-[#FAF8F5]">
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200/80 bg-white px-4 py-2.5 lg:px-6">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F95721] text-white shadow-xs">
              <UtensilsCrossed className="h-4 w-4" />
            </div>
            <div className="hidden sm:block">
              <div className="text-sm font-extrabold leading-none tracking-tight text-stone-900">
                Twiggy <span className="text-[#F95721]">Genie</span>
              </div>
              <div className="text-[10px] font-medium text-stone-400">{user.city} · MCP Agent</div>
            </div>
          </div>

          <nav className="ml-2 flex items-center gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
            {(
              [
                { id: 'chat', label: 'Genie', icon: MessageSquare },
                { id: 'explore', label: 'Explore', icon: Compass },
                { id: 'orders', label: 'Orders', icon: Package },
                { id: 'profile', label: 'Profile', icon: User },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition sm:px-3 ${
                    tab === item.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 xl:flex">
            <DietChip diet={user.diet} />
            {user.allergens.map((a) => (
              <span
                key={a}
                className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700"
              >
                No {a.replace('_', ' ')}
              </span>
            ))}
            <span className="font-mono-data rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[10px] font-semibold text-stone-600">
              ₹{user.default_budget}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowMcpModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-bold text-[#F95721] transition hover:bg-orange-100"
          >
            <Plug className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">MCP</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="relative inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-700 lg:hidden"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {(cart?.item_count ?? 0) > 0 && (
              <span className="rounded-full bg-[#F95721] px-1.5 text-[10px] text-white">
                {cart?.item_count}
              </span>
            )}
          </button>

          {/* Delete Account */}
          <button
            type="button"
            onClick={handleDeleteAccount}
            title="Delete account"
            aria-label="Delete account"
            className="rounded-xl p-1.5 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title="Log out"
            className="rounded-xl p-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Body */}
      <div className="flex min-h-0 flex-1">
        {/* Center Stage */}
        <main className="flex min-w-0 flex-1 flex-col">
          {tab === 'chat' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto px-4 py-5 md:px-8">
                <div className="mx-auto max-w-3xl space-y-5">
                  {messages.length === 0 && !streaming && (
                    <div className="animate-fade-up py-6">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-100/80 px-3 py-1 text-[11px] font-bold text-[#EA4310]">
                        <Sparkles className="h-3.5 w-3.5" />
                        English & Hinglish · Powered by Gemini + MCP
                      </div>
                      <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
                        {getGreeting()}, {user.name.split(' ')[0]}.
                        <br />
                        What are you craving in {user.city}?
                      </h1>
                      <p className="mt-2 max-w-xl text-xs leading-relaxed text-stone-500">
                        I search menus via Twiggy’s real <code>/mcp</code> server, enforce your{' '}
                        <strong className="uppercase">{user.diet}</strong> diet and allergy locks
                        in code, and always ask before placing an order.
                      </p>

                      {/* G2 Preference Memory Quick Reorder */}
                      {prefs && prefs.usual_dishes.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            void sendMessage(
                              `Order my usual ${prefs.usual_dishes[0].name} from ${prefs.usual_dishes[0].restaurant_name}`
                            )
                          }
                          className="mt-5 flex w-full max-w-md items-center justify-between rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 p-4 text-left transition hover:shadow-md"
                        >
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-orange-700">
                              Your Usual · Ordered {prefs.usual_dishes[0].times_ordered}×
                            </div>
                            <div className="mt-0.5 text-sm font-extrabold text-stone-900">
                              {prefs.usual_dishes[0].name}
                            </div>
                            <div className="text-xs text-stone-600">
                              {prefs.usual_dishes[0].restaurant_name} · ₹{prefs.usual_dishes[0].last_price}
                            </div>
                          </div>
                          <span className="rounded-xl bg-[#F95721] px-3 py-1.5 text-xs font-bold text-white">
                            Reorder →
                          </span>
                        </button>
                      )}

                      <div className="mt-6 grid gap-2 sm:grid-cols-2">
                        {starterChips.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => void sendMessage(chip)}
                            className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-left text-xs font-medium text-stone-700 shadow-2xs transition hover:border-orange-200 hover:bg-orange-50/40 hover:text-stone-900"
                          >
                            “{chip}”
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Messages */}
                  {messages.map((msg, idx) => (
                    <div
                      key={msg.id}
                      className={`animate-fade-up flex ${
                        msg.role === 'user' ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#171513] px-4 py-2.5 text-[13px] font-medium text-white shadow-xs">
                          {msg.content}
                        </div>
                      ) : (
                        <div className="w-full max-w-[92%] rounded-2xl rounded-tl-sm border border-stone-200/80 bg-white px-4 py-3.5 shadow-2xs">
                          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-[#F95721]">
                            <Sparkles className="h-3.5 w-3.5" />
                            Twiggy Genie
                          </div>
                          {msg.tool_calls && msg.tool_calls.length > 0 && (
                            <ToolTrace calls={msg.tool_calls} />
                          )}
                          <RichText text={msg.content} />
                          {msg.preview && (
                            <OrderPreviewCard
                              preview={msg.preview}
                              disabled={
                                placedOrderCount > 0 &&
                                messages.slice(idx + 1).some((m) => m.order)
                              }
                              onConfirm={handleConfirmPreview}
                              onCancel={() => void sendMessage('Cancel this preview, do not order')}
                            />
                          )}
                          {msg.order && <LiveOrderCard initialOrder={msg.order} />}
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Live Streaming Turn */}
                  {streaming && (
                    <div className="animate-fade-up flex justify-start">
                      <div className="w-full max-w-[92%] rounded-2xl rounded-tl-sm border border-orange-200/80 bg-white px-4 py-3.5 shadow-xs">
                        <div className="mb-2 flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-bold text-[#F95721]">
                            <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                            Twiggy Genie
                          </span>
                          {statusLabel && (
                            <span className="text-[11px] font-medium text-stone-400">
                              {statusLabel}
                            </span>
                          )}
                        </div>
                        {liveTools.length > 0 && <ToolTrace calls={liveTools} />}
                        {liveText ? (
                          <RichText text={liveText} />
                        ) : (
                          <div className="flex items-center gap-1.5 py-1 text-xs text-stone-400">
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400 [animation-delay:120ms]" />
                            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400 [animation-delay:240ms]" />
                          </div>
                        )}
                        {livePreview && (
                          <OrderPreviewCard
                            preview={livePreview}
                            disabled
                            onConfirm={handleConfirmPreview}
                          />
                        )}
                        {liveOrder && <LiveOrderCard initialOrder={liveOrder} />}
                      </div>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </div>
              </div>

              {/* Composer */}
              <div className="shrink-0 border-t border-stone-200/80 bg-white px-4 py-3 md:px-8">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage();
                  }}
                  className="mx-auto flex max-w-3xl items-center gap-2"
                >
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={resetChat}
                      title="New chat"
                      className="rounded-xl border border-stone-200 p-2.5 text-stone-500 transition hover:bg-stone-50 hover:text-stone-800"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  )}
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={streaming}
                    placeholder="Ask in English or Hinglish… e.g. 'kuch spicy veg under ₹300'"
                    className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs outline-none transition focus:border-[#F95721] focus:bg-white sm:text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={streaming || !input.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F95721] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#EA4310] disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}

          {tab === 'explore' && <ExplorePage user={user} onCartUpdated={(c) => setCart(c)} />}
          {tab === 'orders' && <OrdersPage />}
          {tab === 'profile' && (
            <ProfilePage
              user={user}
              onUserUpdated={(u) => {
                setUser(u);
                void loadUserData();
              }}
            />
          )}
        </main>

        {/* Sticky Desktop Cart Panel */}
        <div className="hidden w-[330px] shrink-0 lg:block xl:w-[360px]">
          <CartPanel
            cart={cart}
            user={user}
            busy={cartBusy}
            onUpdateQty={handleCartQty}
            onClear={handleCartClear}
            onPreview={handleCartPreview}
          />
        </div>
      </div>

      {/* Mobile Cart Drawer */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 lg:hidden">
          <div className="relative h-full w-full max-w-sm bg-white shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
            <CartPanel
              cart={cart}
              user={user}
              busy={cartBusy}
              onUpdateQty={handleCartQty}
              onClear={handleCartClear}
              onPreview={handleCartPreview}
            />
          </div>
        </div>
      )}

      {showMcpModal && <McpConnectModal onClose={() => setShowMcpModal(false)} />}
    </div>
  );
};
