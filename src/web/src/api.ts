import type {
  CartSummary,
  ChatMessage,
  Order,
  OrderPreview,
  Restaurant,
  Dish,
  ToolTraceEvent,
  UserPreferences,
  UserProfile,
} from '../../shared/types';

const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.error ?? 'ERROR'),
      String(data.message ?? `Request failed (${res.status})`)
    );
  }
  return data as T;
}

export async function fetchMe(): Promise<{ user: UserProfile; token: string }> {
  return apiFetch('/api/auth/me');
}

export async function deleteAccount(): Promise<{ message: string }> {
  return apiFetch('/api/auth/account', {
    method: 'DELETE',
  });
}

export async function login(email: string, password: string): Promise<{ user: UserProfile; token: string }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function signup(payload: {
  name: string;
  email: string;
  password: string;
  city: string;
  address?: string;
  diet: string;
  allergens: string[];
  default_budget: number;
}): Promise<{ user: UserProfile; token: string }> {
  return apiFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateProfile(payload: {
  name?: string;
  city?: string;
  address?: string;
  diet?: string;
  allergens?: string[];
  default_budget?: number;
}): Promise<{ user: UserProfile }> {
  return apiFetch('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function fetchRestaurants(params: Record<string, string | number | boolean | undefined>): Promise<{
  restaurants: Restaurant[];
  count: number;
}> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== 'all') qs.set(k, String(v));
  }
  return apiFetch(`/api/restaurants?${qs.toString()}`);
}

export async function fetchMenu(restaurantId: string): Promise<{ restaurant: Restaurant; dishes: Dish[] }> {
  return apiFetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`);
}

export async function fetchCart(): Promise<CartSummary> {
  return apiFetch('/api/cart');
}

export async function addCartItem(
  dish_id: string,
  quantity = 1,
  replace_cart = false
): Promise<CartSummary> {
  return apiFetch('/api/cart/items', {
    method: 'POST',
    body: JSON.stringify({ dish_id, quantity, replace_cart }),
  });
}

export async function updateCartItemQty(dish_id: string, quantity: number): Promise<CartSummary> {
  return apiFetch(`/api/cart/items/${encodeURIComponent(dish_id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export async function clearCartApi(): Promise<CartSummary> {
  return apiFetch('/api/cart', { method: 'DELETE' });
}

export async function previewCartOrder(): Promise<OrderPreview> {
  return apiFetch('/api/cart/preview', { method: 'POST' });
}

export async function placeOrderApi(
  confirmation_id: string,
  confirm_high_value = false
): Promise<Order> {
  return apiFetch('/api/orders', {
    method: 'POST',
    body: JSON.stringify({ confirmation_id, confirm_high_value }),
  });
}

export async function fetchOrders(): Promise<{ orders: Order[] }> {
  return apiFetch('/api/orders');
}

export async function cancelOrderApi(orderId: string): Promise<Order> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason: 'Cancelled via Twiggy Genie UI' }),
  });
}

export async function advanceOrderApi(orderId: string): Promise<Order> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: 'POST' });
}

export async function fetchPreferences(): Promise<UserPreferences> {
  return apiFetch('/api/preferences');
}

export interface ChatStreamCallbacks {
  onSession?: (sessionId: string) => void;
  onStatus?: (label: string) => void;
  onToolStart?: (tool: { id: string; tool: string; args: Record<string, unknown> }) => void;
  onToolResult?: (trace: ToolTraceEvent) => void;
  onDelta?: (text: string) => void;
  onCart?: (cart: CartSummary) => void;
  onPreview?: (preview: OrderPreview) => void;
  onOrder?: (order: Order) => void;
  onDone?: (payload: {
    session_id: string;
    message: ChatMessage;
    metrics?: {
      latency_ms: number;
      tool_call_count: number;
      estimated_cost_usd: number;
    };
  }) => void;
  onError?: (message: string) => void;
}

export async function streamChat(
  message: string,
  sessionId: string | undefined,
  callbacks: ChatStreamCallbacks
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, session_id: sessionId }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => 'Stream failed');
    callbacks.onError?.(errText);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        switch (eventName) {
          case 'session':
            callbacks.onSession?.(parsed.session_id);
            break;
          case 'status':
            callbacks.onStatus?.(parsed.label);
            break;
          case 'tool_start':
            callbacks.onToolStart?.(parsed);
            break;
          case 'tool_result':
            callbacks.onToolResult?.(parsed);
            break;
          case 'delta':
            callbacks.onDelta?.(parsed.text);
            break;
          case 'cart':
            callbacks.onCart?.(parsed);
            break;
          case 'preview':
            callbacks.onPreview?.(parsed);
            break;
          case 'order':
            callbacks.onOrder?.(parsed);
            break;
          case 'done':
            callbacks.onDone?.(parsed);
            break;
          case 'error':
            callbacks.onError?.(parsed.message ?? 'Agent error');
            break;
        }
      } catch {
        // Ignore malformed SSE fragment
      }
    }
  }
}

export function subscribeOrderSSE(orderId: string, onUpdate: (order: Order) => void): () => void {
  const token = getStoredToken() ?? '';
  const url = `/api/orders/${encodeURIComponent(orderId)}/stream?token=${encodeURIComponent(token)}`;
  const es = new EventSource(url);
  es.addEventListener('order_update', (ev) => {
    try {
      onUpdate(JSON.parse((ev as MessageEvent).data) as Order);
    } catch {
      // ignore
    }
  });
  es.onerror = () => {
    // Allow automatic reconnect unless closed
  };
  return () => es.close();
}
