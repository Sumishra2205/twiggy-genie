import { z } from 'zod';

export const DIET_VALUES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const ALLERGEN_VALUES = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;

export const ORDER_STATUS_SEQUENCE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;
export type OrderStatus = (typeof ORDER_STATUS_SEQUENCE)[number] | 'CANCELLED';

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
  is_eval: boolean;
  created_at: string;
}

export interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

export interface RestaurantView {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  security_note?: string;
  untrusted_content_sanitized?: boolean;
  lat: number;
  lng: number;
  distance_km: number;
  eta_minutes: number;
  avg_prep_minutes: number;
  min_price: number;
  max_price: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  matching_dishes_count?: number;
}

export interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface DishView {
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

export interface CartItemView {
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

export interface CartView {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemView[];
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
  cart: CartView;
  delivery_address: string;
  city: string;
  requires_high_value_confirmation: boolean;
  high_value_warning: string | null;
  over_budget: boolean;
  budget_warning: string | null;
  summary: string;
}

export interface OrderView {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  delivery_address: string;
  city: string;
  eta_minutes: number;
  status_history: { status: OrderStatus; at: string; note?: string }[];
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
  result?: unknown;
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

export const DietSchema = z.enum(DIET_VALUES);

export const SignupSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  address: z.string().min(3).max(200).optional(),
  city: z.string().min(2).max(40).default('Bengaluru'),
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  default_budget: z.number().positive().max(100000).optional(),
  budget: z.number().positive().max(100000).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(3).max(200).optional(),
  city: z.string().min(2).max(40).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().positive().max(100000).optional(),
  budget: z.number().positive().max(100000).optional(),
});

export const EvalTokenSchema = z.object({
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().positive().max(100000).default(500),
  address: z.string().optional(),
  name: z.string().optional(),
});

export class AppError extends Error {
  code: string;
  statusCode: number;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, statusCode = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
