export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  security_note?: string;
  untrusted_content_sanitized?: boolean;
  distance_km: number;
  eta_minutes: number;
  min_price: number;
  max_price: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  matching_dishes_count?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  is_safe_for_user: boolean;
  safety_violations: string[];
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  eta_minutes: number | null;
  over_budget: boolean;
  budget_limit: number;
  requires_high_value_confirmation: boolean;
  cart_hash: string;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  delivery_address: string;
  city: string;
  requires_high_value_confirmation: boolean;
  high_value_warning: string | null;
  over_budget: boolean;
  budget_warning: string | null;
  summary: string;
  cart: Cart;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  delivery_address: string;
  city: string;
  eta_minutes: number;
  status_history: { status: string; at: string; note?: string }[];
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'blocked' | 'error';
  duration_ms?: number;
  result_summary?: string;
  guardrail_triggered?: string;
}

export type ComparisonAppName = 'Twiggy' | 'Zomato' | 'Swiggy' | 'ONDC';

export interface AppComparisonQuote {
  app: ComparisonAppName;
  dish_price: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  discount: number;
  all_in_total: number;
  eta_minutes: number;
  distance_km: number;
  is_simulated: boolean;
  badges: ('BEST_OVERALL' | 'CHEAPEST' | 'FASTEST')[];
}

export interface ComparedDishOption {
  option_number: number;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  rating: number;
  distance_km: number;
  prep_minutes: number;
  quantity: number;
  unit_price: number;
  twiggy_total: number;
  twiggy_eta_minutes: number;
  apps: AppComparisonQuote[];
}

export interface ComparisonHighlight {
  option_number: number;
  dish_id: string;
  dish_name: string;
  restaurant_name: string;
  app: ComparisonAppName;
  all_in_total: number;
  eta_minutes: number;
  is_simulated: boolean;
}

export interface CompareFoodOptionsResult {
  location: {
    address: string;
    city: string;
    lat: number;
    lng: number;
  };
  quantity: number;
  count: number;
  options: ComparedDishOption[];
  best_overall: ComparisonHighlight | null;
  cheapest: ComparisonHighlight | null;
  fastest: ComparisonHighlight | null;
  simulation_disclaimer: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_trace: ToolTraceEvent[];
  order_id?: string;
  comparison?: CompareFoodOptionsResult;
  order_preview?: OrderPreview;
  streaming?: boolean;
}

export interface SuggestionsData {
  city: string;
  meal_slot: string;
  headline: string;
  weather: { condition: string; tempC: number; emoji: string; vibe: string };
  prompts: { label: string; prompt: string }[];
  recommended_dishes: Dish[];
}

export interface GroupOrder {
  code: string;
  host_user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  title: string;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  items: {
    id: string;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
  total: number;
  share_url: string;
}

export const ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'shellfish', 'egg', 'tree_nut'] as const;
export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
export const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
