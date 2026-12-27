import type {
  Cart,
  CompareFoodOptionsResult,
  Dish,
  GroupOrder,
  Order,
  OrderPreview,
  Restaurant,
  SuggestionsData,
  ToolTraceEvent,
  UserProfile,
} from './types';

const TOKEN_KEY = 'twiggy_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => request<{ agent_engine: { provider: string; model: string }; restaurants: number; dishes: number }>('/api/health'),
  signup: (payload: {
    name: string;
    email: string;
    password: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) => request<{ token: string; user: UserProfile }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserProfile }>('/api/auth/me'),
  updateProfile: (payload: Partial<UserProfile>) =>
    request<{ user: UserProfile }>('/api/auth/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  restaurants: (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ restaurants: Restaurant[] }>(`/api/restaurants?${qs}`);
  },
  menu: (restaurantId: string) =>
    request<{ restaurant: Restaurant; dishes: Dish[] }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`),
  getCart: () => request<{ cart: Cart }>('/api/cart'),
  addToCart: (dish_id: string, quantity = 1, replace_existing_cart = false) =>
    request<{ cart: Cart }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_existing_cart }),
    }),
  updateCartItem: (dishId: string, quantity: number) =>
    request<{ cart: Cart }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  removeCartItem: (dishId: string) =>
    request<{ cart: Cart }>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'DELETE' }),
  clearCart: () => request<{ cart: Cart }>('/api/cart', { method: 'DELETE' }),
  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST' }),
  placeOrder: (confirmation_id: string, high_value_confirmed = false) =>
    request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    }),
  orders: () => request<{ orders: Order[] }>('/api/orders'),
  cancelOrder: (orderId: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }),
  advanceOrder: (orderId: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: 'POST' }),
  suggestions: () => request<SuggestionsData>('/api/suggestions'),
  createGroup: (restaurant_id: string, title?: string) =>
    request<{ group: GroupOrder }>('/api/groups', { method: 'POST', body: JSON.stringify({ restaurant_id, title }) }),
  getGroup: (code: string) => request<{ group: GroupOrder; menu: Dish[] }>(`/api/groups/${encodeURIComponent(code)}`),
  addGroupItem: (code: string, participant_name: string, dish_id: string, quantity = 1) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name, dish_id, quantity }),
    }),
  mergeGroup: (code: string) =>
    request<{
      cart: Cart;
      added_count: number;
      skipped_items: { dish_name: string; participant_name: string; code: string; reason: string }[];
    }>(`/api/groups/${encodeURIComponent(code)}/merge`, { method: 'POST' }),
};

export async function streamChat(
  payload: { message: string; conversation_id?: string },
  handlers: {
    onToken: (chunk: string) => void;
    onToolCall: (evt: ToolTraceEvent) => void;
    onToolResult: (evt: ToolTraceEvent) => void;
    onCartUpdate: (cart: Cart) => void;
    onOrderCreated: (order: Order) => void;
    onDone: (data: {
      conversation_id: string;
      reply: string;
      tool_trace: ToolTraceEvent[];
      cart: Cart;
      order?: Order;
      comparison?: CompareFoodOptionsResult;
      order_preview?: OrderPreview;
      provider: string;
      model: string;
    }) => void;
    onError: (message: string) => void;
  }
) {
  const token = getStoredToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ...payload, stream: true }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    handlers.onError(err?.error?.message || `Chat request failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      const lines = part.split('\n');
      let event = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (event === 'token') handlers.onToken(data.chunk || '');
        else if (event === 'tool_call') handlers.onToolCall(data);
        else if (event === 'tool_result') handlers.onToolResult(data);
        else if (event === 'cart_update') handlers.onCartUpdate(data.cart);
        else if (event === 'order_created') handlers.onOrderCreated(data.order);
        else if (event === 'done') handlers.onDone(data);
        else if (event === 'error') handlers.onError(data.message || 'Agent error');
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
