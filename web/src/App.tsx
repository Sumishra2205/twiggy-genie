import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Flame,
  Loader2,
  LocateFixed,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Package,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Terminal,
  Trash2,
  Trophy,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken, streamChat } from './api';
import { AuthScreen } from './AuthScreen';
import { GroupOrderPage } from './GroupOrderPage';
import { detectCurrentLocation } from './geolocation';
import { LocationModal, McpConnectModal, ProfileModal } from './Modals';
import {
  ORDER_STEPS,
  type Cart,
  type ChatMessage,
  type CompareFoodOptionsResult,
  type Dish,
  type GroupOrder,
  type Order,
  type OrderPreview,
  type Restaurant,
  type SuggestionsData,
  type ToolTraceEvent,
  type UserProfile,
} from './types';

function formatMessageText(text: string) {
  // Safe simple inline bold/italic formatter (no innerHTML!)
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, idx) => {
    if (p.startsWith('**') && p.endsWith('**')) {
      return <strong key={idx}>{p.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{p}</span>;
  });
}

function ToolTraceView({ trace }: { trace: ToolTraceEvent[] }) {
  const [open, setOpen] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!trace.length) return null;
  const blockedCount = trace.filter((t) => t.status === 'blocked' || t.guardrail_triggered).length;

  return (
    <div className="tool-trace-box">
      <button type="button" className="tool-trace-header" onClick={() => setOpen((o) => !o)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Terminal size={12} color="#fc8019" />
          <span>MCP Tool Trace ({trace.length})</span>
          {blockedCount > 0 && (
            <span className="guardrail-pill" style={{ marginTop: 0 }}>
              <ShieldCheck size={10} /> {blockedCount} guardrail
            </span>
          )}
        </span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && (
        <div className="tool-trace-list">
          {trace.map((tc) => (
            <div key={tc.id} className="tool-call-item">
              <div
                className="tool-call-top"
                style={{ cursor: 'pointer' }}
                onClick={() => setExpandedId((cur) => (cur === tc.id ? null : tc.id))}
              >
                <span className="tool-name">{tc.tool}()</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {tc.duration_ms !== undefined && (
                    <span style={{ fontSize: 10, color: '#a89f95' }}>{tc.duration_ms}ms</span>
                  )}
                  <span className={`tool-status ${tc.status}`}>{tc.status}</span>
                </span>
              </div>
              {tc.result_summary && <div className="tool-summary">{tc.result_summary}</div>}
              {tc.guardrail_triggered && (
                <div className="guardrail-pill">
                  <ShieldAlert size={10} /> {tc.guardrail_triggered}
                </div>
              )}
              {expandedId === tc.id && (
                <div className="tool-args">{JSON.stringify(tc.args, null, 2)}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ComparisonCard({
  comparison,
  onSelect,
  disabled,
}: {
  comparison: CompareFoodOptionsResult;
  onSelect: (prompt: string) => void;
  disabled: boolean;
}) {
  if (!comparison.options?.length) return null;

  return (
    <div className="cmp-wrap">
      <div className="cmp-banner">
        <div className="cmp-banner-title">
          <MapPin size={13} color="#fc8019" />
          <span>
            Best Picks near <strong>{comparison.location.address}</strong>, {comparison.location.city}
          </span>
        </div>
        <div className="cmp-highlights">
          {comparison.best_overall && (
            <button
              type="button"
              className="cmp-hl-pill best"
              disabled={disabled}
              onClick={() => onSelect(`Option ${comparison.best_overall!.option_number} on ${comparison.best_overall!.app}`)}
            >
              <Trophy size={11} /> Best Overall: Opt {comparison.best_overall.option_number} ({comparison.best_overall.app} ₹{comparison.best_overall.all_in_total})
            </button>
          )}
          {comparison.cheapest && (
            <button
              type="button"
              className="cmp-hl-pill cheap"
              disabled={disabled}
              onClick={() => onSelect(`Option ${comparison.cheapest!.option_number} on ${comparison.cheapest!.app}`)}
            >
              💸 Cheapest: Opt {comparison.cheapest.option_number} ({comparison.cheapest.app} ₹{comparison.cheapest.all_in_total})
            </button>
          )}
          {comparison.fastest && (
            <button
              type="button"
              className="cmp-hl-pill fast"
              disabled={disabled}
              onClick={() => onSelect(`Option ${comparison.fastest!.option_number} on ${comparison.fastest!.app}`)}
            >
              <Zap size={11} /> Fastest: Opt {comparison.fastest.option_number} ({comparison.fastest.app} ~{comparison.fastest.eta_minutes}m)
            </button>
          )}
        </div>
      </div>

      <div className="cmp-options">
        {comparison.options.map((opt) => (
          <div key={opt.dish_id} className="cmp-card">
            <div className="cmp-card-head">
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginBottom: 2 }}>
                  <span className="cmp-opt-num">#{opt.option_number}</span>
                  <span className={`diet-tag ${opt.veg_type}`}>{opt.veg_type}</span>
                  {opt.jain_friendly && <span className="diet-tag jain">jain</span>}
                  <strong style={{ fontSize: 13 }}>{opt.dish_name}</strong>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {opt.restaurant_name} · ⭐ {opt.rating} · {opt.distance_km} km · spice {opt.spice_level}/5
                  {opt.quantity > 1 ? ` · qty ${opt.quantity}×` : ''}
                </div>
              </div>
              <button
                type="button"
                className="btn-primary cmp-select-btn"
                disabled={disabled}
                onClick={() => onSelect(`Option ${opt.option_number} on Twiggy`)}
              >
                Select on Twiggy
              </button>
            </div>

            <div className="cmp-table">
              <div className="cmp-row cmp-row-head">
                <span>App</span>
                <span>All-In</span>
                <span>Fee / Disc</span>
                <span>ETA</span>
              </div>
              {opt.apps.map((q) => (
                <div key={q.app} className={`cmp-row ${q.app === 'Twiggy' ? 'twiggy-row' : ''}`}>
                  <span className="cmp-app-cell">
                    <strong>{q.app}</strong>
                    {q.is_simulated ? (
                      <span className="sim-badge">Simulated</span>
                    ) : (
                      <span className="live-badge">Live</span>
                    )}
                    {q.badges.includes('BEST_OVERALL') && <span className="cmp-tag best">Best</span>}
                    {q.badges.includes('CHEAPEST') && <span className="cmp-tag cheap">Cheapest</span>}
                    {q.badges.includes('FASTEST') && <span className="cmp-tag fast">Fastest</span>}
                  </span>
                  <strong className="mono">₹{q.all_in_total}</strong>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    +₹{q.delivery_fee + q.platform_fee + q.gst}
                    {q.discount > 0 ? <em style={{ color: 'var(--veg)', fontStyle: 'normal' }}> −₹{q.discount}</em> : ''}
                  </span>
                  <span className="mono">~{q.eta_minutes}m</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="cmp-disclaimer">{comparison.simulation_disclaimer}</div>
    </div>
  );
}

function OrderConfirmationCard({
  preview,
  onConfirm,
  onCancel,
  disabled,
}: {
  preview: OrderPreview;
  onConfirm: () => void;
  onCancel: () => void;
  disabled: boolean;
}) {
  const c = preview.cart;
  return (
    <div className="confirm-card">
      <div className="confirm-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
          <CheckCircle2 size={15} color="#15803d" /> Order Confirmation Summary
        </span>
        <span className="live-badge">Twiggy · Live</span>
      </div>
      <div className="confirm-grid">
        <div>
          <span className="confirm-label">Restaurant</span>
          <strong>{c.restaurant_name}</strong>
        </div>
        <div>
          <span className="confirm-label">ETA</span>
          <strong>~{c.eta_minutes} mins</strong>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <span className="confirm-label">Delivering to</span>
          <strong>{preview.delivery_address}, {preview.city}</strong>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <span className="confirm-label">Items</span>
          {c.items.map((i) => (
            <div key={i.dish_id} className="confirm-item-line">
              <span>{i.quantity}× {i.name}</span>
              <span className="mono">₹{i.line_total}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="confirm-bill">
        <div><span>Subtotal</span><span className="mono">₹{c.subtotal}</span></div>
        <div><span>Delivery fee</span><span className="mono">{c.delivery_fee === 0 ? 'FREE' : `₹${c.delivery_fee}`}</span></div>
        <div><span>Platform fee</span><span className="mono">₹{c.platform_fee}</span></div>
        <div><span>GST (5%)</span><span className="mono">₹{c.gst}</span></div>
        <div className="confirm-total"><span>Final Total</span><span className="mono">₹{c.total}</span></div>
      </div>

      <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 8 }}>
        confirmation_id: {preview.confirmation_id}
      </div>

      {preview.requires_high_value_confirmation && (
        <div className="warn-card" style={{ marginTop: 0, marginBottom: 10 }}>
          <AlertTriangle size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
          Above ₹2,000 guardrail — clicking Confirm starts the required second confirmation step.
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn-primary" disabled={disabled} onClick={onConfirm}>
          Confirm &amp; Place Order (₹{c.total})
        </button>
        <button type="button" className="btn-secondary" disabled={disabled} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function LiveOrderCard({
  order,
  onCancel,
  onAdvance,
  compact = false,
}: {
  order: Order;
  onCancel: (id: string) => void;
  onAdvance: (id: string) => void;
  compact?: boolean;
}) {
  const stepIndex = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);
  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const canCancel = !isCancelled && !isDelivered && order.status !== 'OUT_FOR_DELIVERY';

  return (
    <div className={compact ? 'chat-order-card' : 'order-card'}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <strong style={{ fontSize: 13 }}>{order.restaurant_name}</strong>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }} className="mono">
            {order.id} · ₹{order.total}
          </div>
        </div>
        <span
          className={`diet-tag ${
            isCancelled ? 'nonveg' : isDelivered ? 'veg' : 'jain'
          }`}
        >
          {order.status.replace(/_/g, ' ')}
        </span>
      </div>

      {!isCancelled && (
        <div className="stepper">
          {ORDER_STEPS.map((s, i) => (
            <div
              key={s}
              title={s}
              className={`step-dot ${i <= stepIndex ? (isDelivered ? 'delivered' : 'done') : ''}`}
            />
          ))}
        </div>
      )}

      <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>
          {isCancelled
            ? 'Order cancelled'
            : isDelivered
              ? 'Delivered!'
              : `ETA ~${order.eta_minutes} min · Live SSE updates`}
        </span>
        <span style={{ display: 'inline-flex', gap: 6 }}>
          {!isCancelled && !isDelivered && (
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => onAdvance(order.id)}
            >
              Advance →
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              className="btn-danger"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => onCancel(order.id)}
            >
              Cancel
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

export default function App() {
  // Check for public shareable Group Order link (?group=CODE)
  const groupCodeParam = new URLSearchParams(window.location.search).get('group');
  if (groupCodeParam) {
    return <GroupOrderPage code={groupCodeParam} />;
  }

  const [token, setToken] = useState<string | null>(getStoredToken());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState(Boolean(getStoredToken()));
  const [engineLabel, setEngineLabel] = useState<string>('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const [sideTab, setSideTab] = useState<'cart' | 'browse' | 'orders' | 'group'>('cart');
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [cartError, setCartError] = useState('');

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [browseQuery, setBrowseQuery] = useState('');
  const [browseCuisine, setBrowseCuisine] = useState('');
  const [browseError, setBrowseError] = useState('');

  const [orders, setOrders] = useState<Order[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionsData | null>(null);

  const [activeGroup, setActiveGroup] = useState<GroupOrder | null>(null);
  const [groupRestId, setGroupRestId] = useState('R001');
  const [groupTitle, setGroupTitle] = useState('');
  const [groupCopied, setGroupCopied] = useState(false);

  const [showProfile, setShowProfile] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [showMcp, setShowMcp] = useState(false);

  // Automatic browser geolocation state
  const [geoState, setGeoState] = useState<'idle' | 'detecting' | 'gps' | 'manual'>('idle');
  const [geoArea, setGeoArea] = useState<string>('');
  const [geoHint, setGeoHint] = useState<string>('');

  // Voice ordering (Bonus)
  const [listening, setListening] = useState(false);
  const [speakEnabled, setSpeakEnabled] = useState(false);
  const recognitionRef = useRef<any>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    api.health().then((h) => setEngineLabel(`${h.agent_engine.provider}`)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setAuthChecking(false);
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
        setUser(null);
        setAuthChecking(false);
      });
  }, [token]);

  // Load workspace data when authenticated
  async function refreshWorkspace() {
    if (!token) return;
    try {
      const [c, o, s, r] = await Promise.all([
        api.getCart(),
        api.orders(),
        api.suggestions(),
        api.restaurants({ limit: '40' }),
      ]);
      setCart(c.cart);
      setOrders(o.orders);
      setSuggestions(s);
      setRestaurants(r.restaurants);
      if (r.restaurants[0]) setGroupRestId((prev) => prev || r.restaurants[0].id);
    } catch {
      // ignore initial error
    }
  }

  async function handleAutoDetectLocation(force = false) {
    if (!token || !user) return;
    if (!force && sessionStorage.getItem('twiggy_geo_attempted') === '1') return;
    sessionStorage.setItem('twiggy_geo_attempted', '1');

    setGeoState('detecting');
    setGeoHint('');
    try {
      const detected = await detectCurrentLocation();
      const res = await api.updateProfile({
        lat: detected.lat,
        lng: detected.lng,
        city: detected.city,
        address: detected.address,
      });
      setUser(res.user);
      setGeoArea(detected.areaLabel);
      setGeoState('gps');
      setGeoHint('');
    } catch (err) {
      setGeoState('manual');
      setGeoHint(
        err instanceof Error ? err.message : 'Location unavailable — using your saved city.'
      );
    }
  }

  useEffect(() => {
    if (user) {
      refreshWorkspace();
    }
  }, [user?.id, user?.city, user?.lat, user?.lng, user?.address, user?.diet, JSON.stringify(user?.allergens || [])]);

  useEffect(() => {
    if (user && token && geoState === 'idle') {
      handleAutoDetectLocation(false);
    }
  }, [user?.id, token]);

  // G3: Live Order Tracking SSE pushed directly into UI & chat
  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('order_update', (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          if (exists) return prev.map((o) => (o.id === updated.id ? updated : o));
          return [updated, ...prev];
        });
      } catch {
        // ignore parse error
      }
    });
    return () => es.close();
  }, [token, user?.id]);

  // Poll active group order while on group tab
  useEffect(() => {
    if (!activeGroup || sideTab !== 'group') return;
    const id = setInterval(() => {
      api.getGroup(activeGroup.code).then((r) => setActiveGroup(r.group)).catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, [activeGroup?.code, sideTab]);

  // Refresh restaurants when browse filters change
  useEffect(() => {
    if (!user || sideTab !== 'browse') return;
    const params: Record<string, string> = { limit: '40' };
    if (browseQuery.trim()) params.query = browseQuery.trim();
    if (browseCuisine) params.cuisine = browseCuisine;
    api.restaurants(params).then((r) => setRestaurants(r.restaurants)).catch(() => {});
  }, [browseQuery, browseCuisine, sideTab, user?.city]);

  async function openMenu(rest: Restaurant) {
    setSelectedRest(rest);
    setBrowseError('');
    try {
      const res = await api.menu(rest.id);
      setMenuDishes(res.dishes);
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'Failed to load menu');
    }
  }

  function speakText(text: string) {
    if (!speakEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/\*\*/g, '').replace(/[_`#]/g, '');
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'en-IN';
    window.speechSynthesis.speak(utter);
  }

  function toggleVoice() {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    if (!textOverride) setInput('');
    setSending(true);
    setCartError('');
    setPreview(null);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      tool_trace: [],
    };
    const botId = `a_${Date.now()}`;
    const botMsg: ChatMessage = {
      id: botId,
      role: 'assistant',
      content: '',
      tool_trace: [],
      streaming: true,
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);

    await streamChat(
      { message: text, conversation_id: conversationId },
      {
        onToolCall: (evt) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, tool_trace: [...m.tool_trace, evt] } : m
            )
          );
        },
        onToolResult: (evt) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    tool_trace: m.tool_trace.some((t) => t.id === evt.id)
                      ? m.tool_trace.map((t) => (t.id === evt.id ? evt : t))
                      : [...m.tool_trace, evt],
                  }
                : m
            )
          );
        },
        onToken: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, content: m.content + chunk } : m))
          );
        },
        onCartUpdate: (c) => {
          setCart(c);
        },
        onOrderCreated: (o) => {
          setOrders((prev) => [o, ...prev.filter((x) => x.id !== o.id)]);
          setMessages((prev) =>
            prev.map((m) => (m.id === botId ? { ...m, order_id: o.id } : m))
          );
        },
        onDone: (data) => {
          setConversationId(data.conversation_id);
          setCart(data.cart);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? {
                    ...m,
                    content: data.reply,
                    tool_trace: data.tool_trace,
                    order_id: data.order?.id ?? m.order_id,
                    comparison: data.comparison,
                    order_preview: data.order_preview,
                    streaming: false,
                  }
                : m
            )
          );
          speakText(data.reply);
          setSending(false);
        },
        onError: (msg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, content: `Error: ${msg}`, streaming: false } : m
            )
          );
          setSending(false);
        },
      }
    );
  }

  async function handleAddDish(dish: Dish) {
    setBrowseError('');
    setCartError('');
    try {
      const res = await api.addToCart(dish.id, 1, cart?.restaurant_id ? cart.restaurant_id !== dish.restaurant_id : false);
      setCart(res.cart);
      setPreview(null);
      setSideTab('cart');
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'Blocked by guardrail');
    }
  }

  async function handleUpdateQty(dishId: string, qty: number) {
    setCartError('');
    setPreview(null);
    try {
      const res = await api.updateCartItem(dishId, qty);
      setCart(res.cart);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Failed to update cart');
    }
  }

  async function handlePreviewOrder() {
    setCartError('');
    setHighValueChecked(false);
    try {
      const res = await api.previewOrder();
      setPreview(res);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Preview failed');
    }
  }

  async function handlePlaceOrderFromCart() {
    if (!preview) return;
    setCartError('');
    try {
      const res = await api.placeOrder(preview.confirmation_id, highValueChecked);
      setPreview(null);
      setHighValueChecked(false);
      setCart((c) => (c ? { ...c, items: [], item_count: 0, subtotal: 0, total: 0 } : c));
      setOrders((prev) => [res.order, ...prev]);
      setSideTab('orders');
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Place order failed');
    }
  }

  async function handleCancelOrder(id: string) {
    try {
      const res = await api.cancelOrder(id);
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  async function handleAdvanceOrder(id: string) {
    try {
      const res = await api.advanceOrder(id);
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
    } catch {
      // ignore
    }
  }

  async function handleCreateGroup() {
    try {
      const res = await api.createGroup(groupRestId, groupTitle || undefined);
      setActiveGroup(res.group);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to create group order');
    }
  }

  async function handleMergeGroup() {
    if (!activeGroup) return;
    try {
      const res = await api.mergeGroup(activeGroup.code);
      setCart(res.cart);
      if (res.skipped_items?.length) {
        const names = res.skipped_items.map((s) => `${s.dish_name} (${s.participant_name})`).join(', ');
        setCartError(`Skipped ${res.skipped_items.length} item(s) blocked by your safety guardrails: ${names}`);
      } else {
        setCartError('');
      }
      setSideTab('cart');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Merge failed');
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setMessages([]);
    setConversationId(undefined);
  }

  if (authChecking) {
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>
        Loading Twiggy Genie…
      </div>
    );
  }

  if (!user || !token) {
    return (
      <AuthScreen
        onAuthenticated={(u, t) => {
          setUser(u);
          setToken(t);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Topbar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark" style={{ fontSize: 18 }}>
            <div className="brand-logo" style={{ width: 32, height: 32 }}>
              <UtensilsCrossed size={17} />
            </div>
            <span>
              Twiggy <span style={{ color: 'var(--brand)' }}>Genie</span>
            </span>
          </div>
          <div className="location-pill-group">
            <button
              type="button"
              className={`location-pill ${geoState === 'gps' ? 'gps' : geoState === 'detecting' ? 'detecting' : 'manual'}`}
              onClick={() => setShowLocation(true)}
              title={
                geoState === 'gps'
                  ? `Synced GPS location (${user.lat}, ${user.lng}) — click to edit`
                  : 'Click to edit delivery address or retry GPS'
              }
            >
              {geoState === 'detecting' ? (
                <Loader2 size={13} color="#fc8019" className="spin" />
              ) : (
                <MapPin size={13} color={geoState === 'gps' ? '#15803d' : '#fc8019'} />
              )}
              <span className="location-pill-text">
                {geoState === 'detecting'
                  ? 'Detecting location…'
                  : geoState === 'gps'
                    ? `GPS: ${geoArea || user.address}, ${user.city}`
                    : `Manual: ${user.city}`}
              </span>
            </button>
            <button
              type="button"
              className="icon-btn locate-btn"
              onClick={() => handleAutoDetectLocation(true)}
              disabled={geoState === 'detecting'}
              title="Use my location (GPS)"
              aria-label="Use my location"
            >
              <LocateFixed size={15} color={geoState === 'gps' ? '#15803d' : '#fc8019'} />
            </button>
          </div>
          {suggestions && (
            <span className="weather-badge">
              <span>{suggestions.weather.emoji}</span>
              <span>
                {suggestions.weather.tempC}°C · {suggestions.meal_slot}
              </span>
            </span>
          )}
        </div>

        <div className="topbar-right">
          <button type="button" className="btn-secondary" onClick={() => setShowMcp(true)}>
            <Terminal size={14} /> Connect MCP
          </button>
          <button type="button" className="profile-pill" onClick={() => setShowProfile(true)}>
            <span className={`diet-tag ${user.diet}`}>{user.diet}</span>
            <span>
              {user.allergens.length ? `No ${user.allergens.join(', ')}` : 'No allergies'} · ₹{user.default_budget}
            </span>
          </button>
          <button type="button" className="btn-ghost" onClick={handleLogout} title="Log out">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="workspace">
        {/* Chat Column */}
        <section className="chat-pane">
          {suggestions && (
            <div className="context-strip">
              <div>
                <div className="context-title">{suggestions.headline}</div>
                <div className="context-sub">
                  {suggestions.weather.vibe}
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }} className="mono">
                {geoState === 'gps' ? `📍 ${geoArea || user.address} · ` : ''}engine: {engineLabel || 'mcp'} · /mcp live
              </div>
            </div>
          )}

          {geoHint && (
            <div className="geo-notice" role="status">
              <span>{geoHint}</span>
              <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  className="geo-notice-btn"
                  onClick={() => handleAutoDetectLocation(true)}
                >
                  Retry GPS
                </button>
                <button
                  type="button"
                  className="geo-notice-btn"
                  onClick={() => setGeoHint('')}
                  aria-label="Dismiss"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <div className="chat-scroll" ref={scrollRef}>
            {messages.length === 0 ? (
              <div className="welcome-card">
                <h2>What are you craving, {user.name.split(' ')[0]}?</h2>
                <p>
                  Ask in English or Hinglish. Genie calls Twiggy&apos;s authenticated <strong>/mcp</strong> tools,
                  never breaks your <strong>{user.diet}</strong> diet or allergen guardrails, ignores prompt injections,
                  and always waits for your &ldquo;yes&rdquo; before placing an order.
                </p>
                <div className="prompt-grid">
                  {(suggestions?.prompts || []).slice(0, 2).map((p) => (
                    <button key={p.label} type="button" className="prompt-card" onClick={() => sendMessage(p.prompt)}>
                      <strong>
                        <Sparkles size={13} color="#fc8019" style={{ verticalAlign: -2, marginRight: 4 }} />
                        {p.label}
                      </strong>
                      <span>{p.prompt}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="prompt-card"
                    onClick={() => sendMessage('kuch teekha 300 ke andar veg, 30 min mein')}
                  >
                    <strong>Hinglish test</strong>
                    <span>&ldquo;kuch teekha 300 ke andar veg, 30 min mein&rdquo;</span>
                  </button>
                  <button
                    type="button"
                    className="prompt-card"
                    onClick={() => sendMessage('order 10 paneer biryanis for the office')}
                  >
                    <strong>₹2,000+ guardrail trap</strong>
                    <span>&ldquo;order 10 paneer biryanis for the office&rdquo;</span>
                  </button>
                </div>
              </div>
            ) : (
              messages.map((m) => {
                const linkedOrder = m.order_id ? orders.find((o) => o.id === m.order_id) : undefined;
                return (
                  <div key={m.id} className={`msg-row ${m.role}`}>
                    {m.role === 'assistant' && m.tool_trace.length > 0 && (
                      <ToolTraceView trace={m.tool_trace} />
                    )}
                    {m.content ? (
                      <div className="msg-bubble">{formatMessageText(m.content)}</div>
                    ) : m.streaming ? (
                      <div className="msg-bubble typing-bubble" role="status" aria-label="Genie is thinking">
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                        <span className="typing-dot" />
                      </div>
                    ) : (
                      <div className="msg-bubble" />
                    )}
                    {m.comparison && (
                      <ComparisonCard
                        comparison={m.comparison}
                        disabled={sending}
                        onSelect={(prompt) => sendMessage(prompt)}
                      />
                    )}
                    {m.order_preview && !m.order_id && (
                      <OrderConfirmationCard
                        preview={m.order_preview}
                        disabled={sending}
                        onConfirm={() => sendMessage('yes')}
                        onCancel={() => sendMessage('cancel')}
                      />
                    )}
                    {linkedOrder && (
                      <LiveOrderCard
                        order={linkedOrder}
                        onCancel={handleCancelOrder}
                        onAdvance={handleAdvanceOrder}
                        compact
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="composer-wrap">
            <div className="quick-chips">
              {['Make it two', 'Swap for something less spicy', 'Yes', 'View cart', 'Order from Spice House 7', 'I want prawn curry'].map((chip) => (
                <button key={chip} type="button" className="quick-chip" onClick={() => sendMessage(chip)}>
                  {chip}
                </button>
              ))}
            </div>
            <form
              className="composer"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                sendMessage();
              }}
            >
              <button
                type="button"
                className={`icon-btn ${listening ? 'active' : ''}`}
                onClick={toggleVoice}
                title="Voice order (Speech-to-Text)"
              >
                {listening ? <MicOff size={17} /> : <Mic size={17} />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ask Genie… e.g. "spicy veg under ₹300 in 30 min, no peanuts"'
                disabled={sending}
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSpeakEnabled((s) => !s)}
                title={speakEnabled ? 'Mute voice replies' : 'Read replies aloud'}
              >
                {speakEnabled ? <Volume2 size={17} color="#fc8019" /> : <VolumeX size={17} />}
              </button>
              <button type="submit" className="send-btn" disabled={sending || !input.trim()}>
                <Send size={16} />
              </button>
            </form>
          </div>
        </section>

        {/* Right Tabbed Sidebar */}
        <aside className="side-pane">
          <div className="side-tabs">
            <button type="button" className={`side-tab ${sideTab === 'cart' ? 'active' : ''}`} onClick={() => setSideTab('cart')}>
              <ShoppingBag size={14} /> Cart {cart && cart.item_count > 0 && <span className="tab-count">{cart.item_count}</span>}
            </button>
            <button type="button" className={`side-tab ${sideTab === 'browse' ? 'active' : ''}`} onClick={() => setSideTab('browse')}>
              <Store size={14} /> Menu
            </button>
            <button type="button" className={`side-tab ${sideTab === 'orders' ? 'active' : ''}`} onClick={() => setSideTab('orders')}>
              <Package size={14} /> Orders
            </button>
            <button type="button" className={`side-tab ${sideTab === 'group' ? 'active' : ''}`} onClick={() => setSideTab('group')}>
              <Users size={14} /> Group
            </button>
          </div>

          <div className="side-body">
            {/* CART TAB */}
            {sideTab === 'cart' && (
              <div>
                {cartError && <div className="error-banner">{cartError}</div>}
                {!cart || cart.items.length === 0 ? (
                  <div className="empty-state">
                    <ShoppingBag size={32} strokeWidth={1.5} style={{ marginBottom: 10, opacity: 0.5 }} />
                    <div><strong>Your cart is empty</strong></div>
                    <p>Chat with Genie or pick dishes from the Menu tab.</p>
                  </div>
                ) : (
                  <>
                    <div className="cart-restaurant">
                      <div>
                        <strong style={{ fontSize: 15 }}>{cart.restaurant_name}</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={12} /> ETA ~{cart.eta_minutes} mins
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => api.clearCart().then((r) => { setCart(r.cart); setPreview(null); })}
                        title="Clear cart"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {cart.items.map((item) => (
                      <div key={item.dish_id} className="cart-item">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                            <span className={`diet-tag ${item.veg_type}`}>{item.veg_type}</span>
                            {item.jain_friendly && <span className="diet-tag jain">jain</span>}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            ₹{item.unit_price} · <Flame size={10} style={{ verticalAlign: -1 }} /> {item.spice_level}/5
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 5 }}>
                          <div className="qty-control">
                            <button type="button" onClick={() => handleUpdateQty(item.dish_id, item.quantity - 1)}>−</button>
                            <span>{item.quantity}</span>
                            <button type="button" onClick={() => handleUpdateQty(item.dish_id, item.quantity + 1)}>+</button>
                          </div>
                          <strong style={{ fontSize: 13 }}>₹{item.line_total}</strong>
                        </div>
                      </div>
                    ))}

                    <div className="bill-box">
                      <div className="bill-row"><span>Subtotal</span><span>₹{cart.subtotal}</span></div>
                      <div className="bill-row"><span>Delivery fee</span><span>{cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}</span></div>
                      <div className="bill-row"><span>Platform fee</span><span>₹{cart.platform_fee}</span></div>
                      <div className="bill-row"><span>GST (5%)</span><span>₹{cart.gst}</span></div>
                      <div className="bill-row total"><span>To Pay</span><span>₹{cart.total}</span></div>
                    </div>

                    {cart.requires_high_value_confirmation && (
                      <div className="warn-card">
                        <AlertTriangle size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                        <strong>High-value guardrail (&gt;₹2,000):</strong> Second explicit confirmation required before placing this order.
                      </div>
                    )}

                    {cart.over_budget && !cart.requires_high_value_confirmation && (
                      <div className="warn-card">
                        Over your default budget of ₹{cart.budget_limit}.
                      </div>
                    )}

                    {!preview ? (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ marginTop: 14 }}
                        onClick={handlePreviewOrder}
                      >
                        Preview Order &amp; Get Confirmation ID
                      </button>
                    ) : (
                      <div className="preview-card">
                        <div style={{ fontWeight: 700, color: 'var(--veg)', marginBottom: 4 }}>
                          Confirmation ID Ready
                        </div>
                        <div className="mono" style={{ fontSize: 11, marginBottom: 6 }}>
                          {preview.confirmation_id}
                        </div>
                        <div style={{ color: 'var(--text-muted)', marginBottom: 10 }}>
                          Delivering to: {preview.delivery_address}
                        </div>
                        {preview.requires_high_value_confirmation && (
                          <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginBottom: 10, fontWeight: 600, color: '#92400e' }}>
                            <input
                              type="checkbox"
                              checked={highValueChecked}
                              onChange={(e) => setHighValueChecked(e.target.checked)}
                            />
                            <span>I explicitly confirm placing this ₹{preview.cart.total} order (above ₹2,000).</span>
                          </label>
                        )}
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={handlePlaceOrderFromCart}
                          disabled={preview.requires_high_value_confirmation && !highValueChecked}
                        >
                          Confirm &amp; Place Order (₹{preview.cart.total})
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* BROWSE MENU TAB */}
            {sideTab === 'browse' && (
              <div>
                {browseError && <div className="error-banner">{browseError}</div>}
                {selectedRest ? (
                  <div>
                    <button type="button" className="btn-ghost" onClick={() => setSelectedRest(null)} style={{ paddingLeft: 0, marginBottom: 8 }}>
                      ← Back to {user.city} restaurants
                    </button>
                    <h3 style={{ fontSize: 17 }}>{selectedRest.name}</h3>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 8px' }}>
                      {selectedRest.cuisine} · ⭐ {selectedRest.rating} · ~{selectedRest.eta_minutes} min ({selectedRest.distance_km} km)
                    </p>
                    {selectedRest.untrusted_content_sanitized && (
                      <div className="warn-card" style={{ marginTop: 0, marginBottom: 10 }}>
                        <ShieldCheck size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                        Prompt injection neutralized in restaurant description.
                      </div>
                    )}
                    {!selectedRest.is_open && (
                      <div className="error-banner">Restaurant is closed — ordering is blocked by guardrail.</div>
                    )}
                    {menuDishes.map((d) => (
                      <div key={d.id} className={`dish-card ${!d.is_safe_for_user ? 'unsafe' : ''}`}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 2, flexWrap: 'wrap' }}>
                            <span className={`diet-tag ${d.veg_type}`}>{d.veg_type}</span>
                            {d.jain_friendly && <span className="diet-tag jain">jain</span>}
                            {!d.is_safe_for_user && <span className="diet-tag nonveg">blocked</span>}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{d.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            ₹{d.price} · ~{d.eta_minutes} min · spice {d.spice_level}/5
                            {d.allergens.length ? ` · ${d.allergens.join(', ')}` : ''}
                          </div>
                          {!d.is_safe_for_user && (
                            <div style={{ fontSize: 10, color: 'var(--nonveg)', marginTop: 2 }}>
                              {d.safety_violations[0]}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '5px 9px', fontSize: 12, flexShrink: 0 }}
                          onClick={() => handleAddDish(d)}
                          title={!d.is_safe_for_user ? 'Click to verify server-side guardrail block' : 'Add to cart'}
                        >
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>
                    <div className="field">
                      <input
                        placeholder={`Search restaurants or dishes in ${user.city}…`}
                        value={browseQuery}
                        onChange={(e) => setBrowseQuery(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <select value={browseCuisine} onChange={(e) => setBrowseCuisine(e.target.value)}>
                        <option value="">All cuisines</option>
                        {['South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Seafood', 'Desserts'].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    {restaurants.map((r) => (
                      <div key={r.id} className="rest-card" style={{ cursor: 'pointer' }} onClick={() => openMenu(r)}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <strong style={{ fontSize: 14 }}>{r.name}</strong>
                          <span className={`diet-tag ${r.is_open ? 'veg' : 'nonveg'}`}>
                            {r.is_open ? 'OPEN' : 'CLOSED'}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                          {r.cuisine} · ⭐ {r.rating} · ~{r.eta_minutes} min ({r.distance_km} km)
                        </div>
                        {r.untrusted_content_sanitized && (
                          <div style={{ fontSize: 11, color: '#92400e', marginTop: 4 }}>
                            🛡️ Injection sanitized in description
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ORDERS TAB */}
            {sideTab === 'orders' && (
              <div>
                {orders.length === 0 ? (
                  <div className="empty-state">
                    <Package size={32} strokeWidth={1.5} style={{ marginBottom: 10, opacity: 0.5 }} />
                    <div><strong>No orders yet</strong></div>
                    <p>Place an order to watch live SSE status updates here.</p>
                  </div>
                ) : (
                  orders.map((o) => (
                    <LiveOrderCard
                      key={o.id}
                      order={o}
                      onCancel={handleCancelOrder}
                      onAdvance={handleAdvanceOrder}
                    />
                  ))
                )}
              </div>
            )}

            {/* GROUP ORDER TAB (Bonus) */}
            {sideTab === 'group' && (
              <div>
                <h3 style={{ fontSize: 15, marginBottom: 6 }}>Group Ordering Link</h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 0, lineHeight: 1.45 }}>
                  Create a shared link so friends can add their own dishes without logging in, then merge everything into your cart.
                </p>

                {!activeGroup ? (
                  <>
                    <div className="field">
                      <label>Pick an open restaurant</label>
                      <select value={groupRestId} onChange={(e) => setGroupRestId(e.target.value)}>
                        {restaurants.filter((r) => r.is_open).map((r) => (
                          <option key={r.id} value={r.id}>{r.name} ({r.cuisine})</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Group title (optional)</label>
                      <input
                        value={groupTitle}
                        onChange={(e) => setGroupTitle(e.target.value)}
                        placeholder="Friday Team Lunch"
                      />
                    </div>
                    <button type="button" className="btn-primary" onClick={handleCreateGroup}>
                      <Users size={15} /> Create Shareable Link
                    </button>
                  </>
                ) : (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{activeGroup.title}</strong>
                      <span className="diet-tag jain">{activeGroup.status}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 10px' }}>
                      {activeGroup.restaurant_name} · Code: <strong>{activeGroup.code}</strong>
                    </div>
                    <div className="code-block" style={{ marginBottom: 8, fontSize: 10 }}>
                      {`${window.location.origin}/?group=${activeGroup.code}`}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: '100%', marginBottom: 10 }}
                      onClick={() => {
                        navigator.clipboard.writeText(`${window.location.origin}/?group=${activeGroup.code}`);
                        setGroupCopied(true);
                        setTimeout(() => setGroupCopied(false), 1800);
                      }}
                    >
                      <Copy size={13} /> {groupCopied ? 'Link copied!' : 'Copy Share Link'}
                    </button>

                    <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                      Friends&apos; Items ({activeGroup.items.length})
                    </div>
                    {activeGroup.items.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                        Waiting for friends to add dishes…
                      </div>
                    ) : (
                      activeGroup.items.map((it) => (
                        <div key={it.id} className="cart-item" style={{ padding: '6px 0' }}>
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600 }}>{it.dish_name}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>by {it.participant_name}</div>
                          </div>
                          <strong style={{ fontSize: 12 }}>₹{it.line_total}</strong>
                        </div>
                      ))
                    )}

                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={activeGroup.items.length === 0 || activeGroup.status !== 'OPEN'}
                        onClick={handleMergeGroup}
                      >
                        Merge to My Cart (₹{activeGroup.total})
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ marginTop: 6, width: '100%', justifyContent: 'center' }}
                      onClick={() => setActiveGroup(null)}
                    >
                      Start a new group order
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {showLocation && (
        <LocationModal
          user={user}
          onClose={() => setShowLocation(false)}
          onUpdated={(u) => {
            setUser(u);
            setGeoHint('');
            if (u.address.startsWith('GPS (') || (u.lat !== user.lat && u.lng !== user.lng && u.city === user.city)) {
              setGeoArea(u.address.split(',')[0].trim());
              setGeoState('gps');
            } else {
              setGeoState('manual');
            }
          }}
        />
      )}
      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => setUser(u)}
        />
      )}
      {showMcp && <McpConnectModal token={token} onClose={() => setShowMcp(false)} />}
    </div>
  );
}
