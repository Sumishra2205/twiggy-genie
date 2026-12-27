import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { CONFIG, getCityInfo } from './config.js';
import {
  checkDietAllowed,
  checkDishSafety,
  computeCartHash,
  generateConfirmationId,
  normalizeAllergens,
  parseDishAllergens,
  requiresHighValueConfirmation,
  sanitizeRestaurantDescription,
} from './guardrails.js';
import {
  CartItemModel,
  DishModel,
  GroupOrderItemModel,
  GroupOrderModel,
  OrderConfirmationModel,
  OrderModel,
  RestaurantModel,
  type IDish,
  type IOrder,
  type IRestaurant,
} from './models.js';
import { orderSimulator } from './simulator.js';
import {
  AppError,
  type AppComparisonQuote,
  type CartItemView,
  type CartView,
  type CompareFoodOptionsResult,
  type ComparedDishOption,
  type ComparisonAppName,
  type ComparisonHighlight,
  type DishRow,
  type DishView,
  type OrderPreview,
  type OrderStatus,
  type OrderView,
  type RestaurantRow,
  type RestaurantView,
  type UserProfile,
} from './types.js';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toRestaurantRow(r: IRestaurant): RestaurantRow {
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    open_hours: r.openHours,
    is_open: r.isOpen ? 1 : 0,
    price_band: r.priceBand,
  };
}

function toDishRow(d: IDish): DishRow {
  return {
    id: d.id,
    restaurant_id: d.restaurantId,
    name: d.name,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly ? 1 : 0,
    spice_level: d.spiceLevel,
    allergens_json: JSON.stringify(d.allergens || []),
    price: d.price,
    prep_minutes: d.prepMinutes,
    rating: d.rating,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calculateTravelMinutes(distanceKm: number): number {
  // Indian metro traffic estimate: ~2.5 min/km + 5 min pickup & last-mile buffer, capped sensibly
  return Math.max(5, Math.min(40, Math.round(5 + distanceKm * 2.5)));
}

export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.round(prepMinutes + calculateTravelMinutes(distanceKm));
}

export function computeBill(subtotal: number): {
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
} {
  if (subtotal <= 0) {
    return { subtotal: 0, delivery_fee: 0, platform_fee: 0, gst: 0, total: 0 };
  }
  const delivery_fee = subtotal >= CONFIG.freeDeliveryThreshold ? 0 : CONFIG.deliveryFeeFlat;
  const platform_fee = CONFIG.platformFee;
  const gst = Math.round(subtotal * CONFIG.gstRate);
  const total = Math.round(subtotal + delivery_fee + platform_fee + gst);
  return { subtotal, delivery_fee, platform_fee, gst, total };
}

function mapRestaurant(
  r: IRestaurant,
  user: UserProfile,
  stats?: { avgPrep?: number; minPrice?: number; maxPrice?: number; matchingDishes?: number }
): RestaurantView {
  const distanceKm = Number(haversineKm(user.lat, user.lng, r.lat, r.lng).toFixed(2));
  const avgPrep = Math.round(stats?.avgPrep || 18);
  const sanitized = sanitizeRestaurantDescription(r.description);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: sanitized.text,
    ...(sanitized.sanitized
      ? { untrusted_content_sanitized: true, security_note: sanitized.securityNote }
      : {}),
    lat: r.lat,
    lng: r.lng,
    distance_km: distanceKm,
    eta_minutes: calculateEtaMinutes(avgPrep, distanceKm),
    avg_prep_minutes: avgPrep,
    min_price: stats?.minPrice ?? 0,
    max_price: stats?.maxPrice ?? 0,
    rating: r.rating,
    open_hours: r.openHours,
    is_open: Boolean(r.isOpen),
    price_band: r.priceBand,
    matching_dishes_count: stats?.matchingDishes,
  };
}

export interface SearchRestaurantsParams {
  city?: string;
  query?: string;
  cuisine?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  open_only?: boolean;
  respect_user_profile?: boolean;
  limit?: number;
}

export async function searchRestaurants(
  user: UserProfile,
  params: SearchRestaurantsParams = {}
): Promise<RestaurantView[]> {
  const city = params.city || user.city;
  const filter: Record<string, unknown> = {};

  if (city && city.toLowerCase() !== 'all') {
    filter.city = new RegExp(`^${escapeRegExp(city)}$`, 'i');
  }
  if (params.cuisine) {
    filter.cuisine = new RegExp(escapeRegExp(params.cuisine.trim()), 'i');
  }
  if (params.min_rating !== undefined) {
    filter.rating = { $gte: params.min_rating };
  }
  if (params.open_only) {
    filter.isOpen = true;
  }

  const trimmedQuery = params.query?.trim() || '';
  if (trimmedQuery) {
    const qRx = new RegExp(escapeRegExp(trimmedQuery), 'i');
    const matchingDishRestIds = await DishModel.distinct('restaurantId', { name: qRx });
    filter.$or = [
      { name: qRx },
      { cuisine: qRx },
      { id: new RegExp(`^${escapeRegExp(trimmedQuery)}$`, 'i') },
      ...(matchingDishRestIds.length ? [{ id: { $in: matchingDishRestIds } }] : []),
    ];
  }

  const restaurants = await RestaurantModel.find(filter)
    .sort({ isOpen: -1, rating: -1 })
    .lean();

  if (restaurants.length === 0) return [];

  const restIds = restaurants.map((r) => r.id);
  const allDishes = await DishModel.find({ restaurantId: { $in: restIds } }).lean();
  const dishesByRest = new Map<string, IDish[]>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) || [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const userAllergens = normalizeAllergens(user.allergens || []);
  const shouldRespectProfile = params.respect_user_profile !== false;
  const queryLower = trimmedQuery.toLowerCase();

  const results: RestaurantView[] = [];
  for (const r of restaurants) {
    const dishes = dishesByRest.get(r.id) || [];
    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const avgPrep = dishes.length
      ? dishes.reduce((acc, d) => acc + d.prepMinutes, 0) / dishes.length
      : 18;
    const minPrice = dishes.length ? Math.min(...dishes.map((d) => d.price)) : 0;
    const maxPrice = dishes.length ? Math.max(...dishes.map((d) => d.price)) : 0;

    const matchingDishes = dishes.filter((d) => {
      if (params.veg_only && d.vegType !== 'veg') return false;
      if (params.jain_only && (d.vegType !== 'veg' || !d.jainFriendly)) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.min_spice_level !== undefined && d.spiceLevel < params.min_spice_level) return false;
      if (params.max_spice_level !== undefined && d.spiceLevel > params.max_spice_level) return false;
      if (
        params.max_eta_minutes !== undefined &&
        calculateEtaMinutes(d.prepMinutes, distanceKm) > params.max_eta_minutes
      ) {
        return false;
      }
      if (shouldRespectProfile) {
        if (!checkDietAllowed(user.diet, d.vegType, Boolean(d.jainFriendly)).ok) return false;
        const dishAllergens = normalizeAllergens(d.allergens || []);
        if (dishAllergens.some((a) => userAllergens.includes(a))) return false;
      }
      if (
        queryLower &&
        !r.name.toLowerCase().includes(queryLower) &&
        !r.cuisine.toLowerCase().includes(queryLower) &&
        r.id.toLowerCase() !== queryLower
      ) {
        if (!d.name.toLowerCase().includes(queryLower)) return false;
      }
      return true;
    });

    const hasDishFilter =
      params.veg_only ||
      params.jain_only ||
      params.max_price !== undefined ||
      params.max_eta_minutes !== undefined ||
      params.min_spice_level !== undefined ||
      params.max_spice_level !== undefined;

    if (hasDishFilter && matchingDishes.length === 0) continue;

    const view = mapRestaurant(r, user, {
      avgPrep,
      minPrice,
      maxPrice,
      matchingDishes: matchingDishes.length,
    });

    if (
      params.max_eta_minutes !== undefined &&
      view.eta_minutes > params.max_eta_minutes &&
      matchingDishes.length === 0
    ) {
      continue;
    }

    if (matchingDishes.length > 0 && params.max_eta_minutes !== undefined) {
      const bestPrep = Math.min(...matchingDishes.map((d) => d.prepMinutes));
      view.eta_minutes = calculateEtaMinutes(bestPrep, view.distance_km);
    }

    results.push(view);
  }

  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta_minutes - b.eta_minutes;
  });

  return results.slice(0, params.limit || 20);
}

export async function getRestaurantMenu(
  user: UserProfile,
  restaurantId: string,
  options?: {
    only_safe?: boolean;
    veg_only?: boolean;
    jain_only?: boolean;
    max_price?: number;
    min_spice_level?: number;
    max_spice_level?: number;
    max_eta_minutes?: number;
    query?: string;
  }
): Promise<{ restaurant: RestaurantView; dishes: DishView[]; filtered_out_count: number }> {
  const rDoc = await RestaurantModel.findOne({
    id: new RegExp(`^${escapeRegExp(restaurantId.trim())}$`, 'i'),
  }).lean();
  if (!rDoc) {
    throw new AppError('RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" not found.`, 404);
  }

  const dishDocs = await DishModel.find({ restaurantId: rDoc.id })
    .sort({ rating: -1, price: 1 })
    .lean();

  const distanceKm = haversineKm(user.lat, user.lng, rDoc.lat, rDoc.lng);
  const avgPrep = dishDocs.length
    ? dishDocs.reduce((acc, d) => acc + d.prepMinutes, 0) / dishDocs.length
    : 18;
  const restaurant = mapRestaurant(rDoc, user, {
    avgPrep,
    minPrice: dishDocs.length ? Math.min(...dishDocs.map((d) => d.price)) : 0,
    maxPrice: dishDocs.length ? Math.max(...dishDocs.map((d) => d.price)) : 0,
  });

  let filteredOut = 0;
  const dishes: DishView[] = [];

  for (const d of dishDocs) {
    const safety = checkDishSafety(user, toDishRow(d));
    const eta = calculateEtaMinutes(d.prepMinutes, distanceKm);
    const view: DishView = {
      id: d.id,
      restaurant_id: rDoc.id,
      restaurant_name: rDoc.name,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: Boolean(d.jainFriendly),
      spice_level: d.spiceLevel,
      allergens: normalizeAllergens(d.allergens || []),
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: eta,
      rating: d.rating,
      is_safe_for_user: safety.safe,
      safety_violations: safety.violations.map((v) => v.message),
    };

    if (options?.only_safe && !view.is_safe_for_user) {
      filteredOut++;
      continue;
    }
    if (options?.veg_only && view.veg_type !== 'veg') {
      filteredOut++;
      continue;
    }
    if (options?.jain_only && (view.veg_type !== 'veg' || !view.jain_friendly)) {
      filteredOut++;
      continue;
    }
    if (options?.max_price !== undefined && view.price > options.max_price) {
      filteredOut++;
      continue;
    }
    if (options?.min_spice_level !== undefined && view.spice_level < options.min_spice_level) {
      filteredOut++;
      continue;
    }
    if (options?.max_spice_level !== undefined && view.spice_level > options.max_spice_level) {
      filteredOut++;
      continue;
    }
    if (options?.max_eta_minutes !== undefined && view.eta_minutes > options.max_eta_minutes) {
      filteredOut++;
      continue;
    }
    if (
      options?.query?.trim() &&
      !view.name.toLowerCase().includes(options.query.trim().toLowerCase())
    ) {
      filteredOut++;
      continue;
    }

    dishes.push(view);
  }

  return { restaurant, dishes, filtered_out_count: filteredOut };
}

export async function findSafeDishesAcrossCity(
  user: UserProfile,
  params: {
    city?: string;
    query?: string;
    cuisine?: string;
    max_price?: number;
    max_eta_minutes?: number;
    min_spice_level?: number;
    max_spice_level?: number;
    veg_only?: boolean;
    jain_only?: boolean;
    restaurant_id?: string;
    limit?: number;
  }
): Promise<DishView[]> {
  const restFilter: Record<string, unknown> = { isOpen: true };
  if (params.restaurant_id) {
    restFilter.id = new RegExp(`^${escapeRegExp(params.restaurant_id)}$`, 'i');
  } else {
    const city = params.city || user.city;
    if (city && city.toLowerCase() !== 'all') {
      restFilter.city = new RegExp(`^${escapeRegExp(city)}$`, 'i');
    }
  }
  if (params.cuisine) {
    restFilter.cuisine = new RegExp(escapeRegExp(params.cuisine.trim()), 'i');
  }

  const openRestaurants = await RestaurantModel.find(restFilter).lean();
  if (openRestaurants.length === 0) return [];
  const restMap = new Map(openRestaurants.map((r) => [r.id, r]));

  const dishFilter: Record<string, unknown> = {
    restaurantId: { $in: openRestaurants.map((r) => r.id) },
  };
  if (params.query?.trim()) {
    dishFilter.name = new RegExp(escapeRegExp(params.query.trim()), 'i');
  }
  if (params.max_price !== undefined) {
    dishFilter.price = { $lte: params.max_price };
  }
  if (params.min_spice_level !== undefined || params.max_spice_level !== undefined) {
    dishFilter.spiceLevel = {
      ...(params.min_spice_level !== undefined ? { $gte: params.min_spice_level } : {}),
      ...(params.max_spice_level !== undefined ? { $lte: params.max_spice_level } : {}),
    };
  }
  if (params.veg_only) {
    dishFilter.vegType = 'veg';
  }
  if (params.jain_only) {
    dishFilter.vegType = 'veg';
    dishFilter.jainFriendly = true;
  }

  const dishDocs = await DishModel.find(dishFilter)
    .sort({ rating: -1, price: 1 })
    .lean();

  const results: DishView[] = [];
  for (const d of dishDocs) {
    const rest = restMap.get(d.restaurantId);
    if (!rest) continue;
    const safety = checkDishSafety(user, toDishRow(d));
    if (!safety.safe) continue;
    const distanceKm = haversineKm(user.lat, user.lng, rest.lat, rest.lng);
    const eta = calculateEtaMinutes(d.prepMinutes, distanceKm);
    if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) continue;

    results.push({
      id: d.id,
      restaurant_id: d.restaurantId,
      restaurant_name: rest.name,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: Boolean(d.jainFriendly),
      spice_level: d.spiceLevel,
      allergens: normalizeAllergens(d.allergens || []),
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: eta,
      rating: d.rating,
      is_safe_for_user: true,
      safety_violations: [],
    });

    if (results.length >= (params.limit || 20)) break;
  }

  return results;
}

export async function getCart(
  user: UserProfile,
  session?: mongoose.ClientSession
): Promise<CartView> {
  const cartQuery = CartItemModel.find({ userId: user.id }).sort({ addedAt: 1 });
  if (session) cartQuery.session(session);
  const cartRows = await cartQuery.lean();

  if (cartRows.length === 0) {
    const bill = computeBill(0);
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      items: [],
      item_count: 0,
      subtotal: bill.subtotal,
      delivery_fee: bill.delivery_fee,
      platform_fee: bill.platform_fee,
      gst: bill.gst,
      total: bill.total,
      eta_minutes: null,
      over_budget: false,
      budget_limit: user.default_budget,
      requires_high_value_confirmation: false,
      cart_hash: computeCartHash([], null, user.address),
    };
  }

  const dishIds = cartRows.map((c) => c.dishId);
  const dishes = await DishModel.find({ id: { $in: dishIds } }).lean();
  const dishMap = new Map(dishes.map((d) => [d.id, d]));

  const restIds = Array.from(new Set(dishes.map((d) => d.restaurantId)));
  const restaurants = await RestaurantModel.find({ id: { $in: restIds } }).lean();
  const restMap = new Map(restaurants.map((r) => [r.id, r]));

  const items: CartItemView[] = [];
  let firstRest: IRestaurant | undefined;

  for (const row of cartRows) {
    const d = dishMap.get(row.dishId);
    if (!d) continue;
    const r = restMap.get(d.restaurantId);
    if (!firstRest && r) firstRest = r;
    items.push({
      dish_id: d.id,
      restaurant_id: d.restaurantId,
      restaurant_name: r?.name || d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: Boolean(d.jainFriendly),
      spice_level: d.spiceLevel,
      allergens: parseDishAllergens(toDishRow(d)),
      unit_price: d.price,
      quantity: row.quantity,
      line_total: d.price * row.quantity,
      prep_minutes: d.prepMinutes,
    });
  }

  const rawSubtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const bill = computeBill(rawSubtotal);
  const restaurantId = firstRest?.id || null;
  const restaurantName = firstRest?.name || null;
  const restaurantIsOpen = firstRest ? Boolean(firstRest.isOpen) : null;
  const maxPrep = items.length ? Math.max(...items.map((i) => i.prep_minutes)) : 0;
  const distanceKm = firstRest ? haversineKm(user.lat, user.lng, firstRest.lat, firstRest.lng) : 0;
  const etaMinutes = items.length ? calculateEtaMinutes(maxPrep, distanceKm) : null;

  return {
    user_id: user.id,
    restaurant_id: restaurantId,
    restaurant_name: restaurantName,
    restaurant_is_open: restaurantIsOpen,
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal: bill.subtotal,
    delivery_fee: bill.delivery_fee,
    platform_fee: bill.platform_fee,
    gst: bill.gst,
    total: bill.total,
    eta_minutes: etaMinutes,
    over_budget: bill.total > user.default_budget,
    budget_limit: user.default_budget,
    requires_high_value_confirmation: requiresHighValueConfirmation(bill.total),
    cart_hash: computeCartHash(items, restaurantId, user.address),
  };
}

export async function addToCart(
  user: UserProfile,
  dishId: string,
  quantity = 1,
  options?: { replace_existing_cart?: boolean }
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new AppError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.', 400);
  }

  const dishDoc = await DishModel.findOne({
    id: new RegExp(`^${escapeRegExp(dishId.trim())}$`, 'i'),
  }).lean();
  if (!dishDoc) {
    throw new AppError('DISH_NOT_FOUND', `Dish "${dishId}" not found.`, 404);
  }

  const restDoc = await RestaurantModel.findOne({ id: dishDoc.restaurantId }).lean();
  if (!restDoc) {
    throw new AppError('RESTAURANT_NOT_FOUND', `Restaurant "${dishDoc.restaurantId}" not found.`, 404);
  }

  // HARD CODE-LEVEL GUARDRAIL: Closed restaurant, diet, and allergen checks
  const safety = checkDishSafety(user, toDishRow(dishDoc), toRestaurantRow(restDoc));
  if (!safety.safe) {
    const primary = safety.violations[0];
    throw new AppError(primary.code, safety.violations.map((v) => v.message).join(' '), 403, {
      dish_id: dishDoc.id,
      dish_name: dishDoc.name,
      violations: safety.violations,
    });
  }

  const existingCart = await CartItemModel.find({ userId: user.id }).lean();
  if (existingCart.length > 0) {
    const existingDishes = await DishModel.find({
      id: { $in: existingCart.map((c) => c.dishId) },
    }).lean();
    const differentRest = existingDishes.find((d) => d.restaurantId !== dishDoc.restaurantId);
    if (differentRest) {
      if (options?.replace_existing_cart) {
        await CartItemModel.deleteMany({ userId: user.id });
      } else {
        throw new AppError(
          'DIFFERENT_RESTAURANT',
          `Your cart already contains items from another restaurant (${differentRest.restaurantId}). Clear the cart or set replace_existing_cart=true to switch to ${restDoc.name}.`,
          409,
          { current_restaurant_id: differentRest.restaurantId, requested_restaurant_id: dishDoc.restaurantId }
        );
      }
    }
  }

  const existingItem = await CartItemModel.findOne({ userId: user.id, dishId: dishDoc.id }).lean();
  if (existingItem) {
    const newQty = Math.min(50, existingItem.quantity + quantity);
    await CartItemModel.updateOne(
      { userId: user.id, dishId: dishDoc.id },
      { $set: { quantity: newQty } }
    );
  } else {
    await CartItemModel.create({
      userId: user.id,
      dishId: dishDoc.id,
      quantity,
      addedAt: new Date(),
    });
  }

  return getCart(user);
}

export async function updateCartItem(
  user: UserProfile,
  dishId: string,
  quantity: number
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new AppError('INVALID_QUANTITY', 'Quantity must be an integer between 0 and 50.', 400);
  }
  if (quantity === 0) {
    return removeFromCart(user, dishId);
  }

  const dishDoc = await DishModel.findOne({
    id: new RegExp(`^${escapeRegExp(dishId.trim())}$`, 'i'),
  }).lean();
  if (!dishDoc) {
    throw new AppError('ITEM_NOT_IN_CART', `Dish "${dishId}" is not in your cart.`, 404);
  }

  const cartItem = await CartItemModel.findOne({ userId: user.id, dishId: dishDoc.id }).lean();
  if (!cartItem) {
    throw new AppError('ITEM_NOT_IN_CART', `Dish "${dishId}" is not in your cart.`, 404);
  }

  const restDoc = await RestaurantModel.findOne({ id: dishDoc.restaurantId }).lean();
  const safety = checkDishSafety(user, toDishRow(dishDoc), restDoc ? toRestaurantRow(restDoc) : undefined);
  if (!safety.safe) {
    throw new AppError(safety.violations[0].code, safety.violations.map((v) => v.message).join(' '), 403);
  }

  await CartItemModel.updateOne(
    { userId: user.id, dishId: dishDoc.id },
    { $set: { quantity } }
  );
  return getCart(user);
}

export async function removeFromCart(user: UserProfile, dishId: string): Promise<CartView> {
  await CartItemModel.deleteOne({
    userId: user.id,
    dishId: new RegExp(`^${escapeRegExp(dishId.trim())}$`, 'i'),
  });
  return getCart(user);
}

export async function clearCart(user: UserProfile): Promise<CartView> {
  await CartItemModel.deleteMany({ userId: user.id });
  return getCart(user);
}

export async function previewOrder(user: UserProfile): Promise<OrderPreview> {
  const cart = await getCart(user);
  if (cart.items.length === 0) {
    throw new AppError('EMPTY_CART', 'Your cart is empty. Add at least one dish before previewing an order.', 400);
  }

  // Re-verify restaurant open status and every item against profile guardrails
  const restaurant = await RestaurantModel.findOne({ id: cart.restaurant_id! }).lean();
  if (!restaurant || !restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${cart.restaurant_name || 'This restaurant'} is currently closed and cannot accept orders.`,
      403
    );
  }

  const dishDocs = await DishModel.find({
    id: { $in: cart.items.map((i) => i.dish_id) },
  }).lean();
  const dishMap = new Map(dishDocs.map((d) => [d.id, d]));

  for (const item of cart.items) {
    const dDoc = dishMap.get(item.dish_id);
    if (!dDoc) {
      throw new AppError('DISH_NOT_FOUND', `Dish "${item.dish_id}" no longer exists.`, 404);
    }
    const safety = checkDishSafety(user, toDishRow(dDoc), toRestaurantRow(restaurant));
    if (!safety.safe) {
      throw new AppError(
        safety.violations[0].code,
        safety.violations.map((v) => v.message).join(' '),
        403,
        { dish_id: item.dish_id, violations: safety.violations }
      );
    }
  }

  const confirmationId = generateConfirmationId();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.confirmationTtlMs);
  const needsHighValue = requiresHighValueConfirmation(cart.total);

  await OrderConfirmationModel.create({
    confirmationId,
    userId: user.id,
    cartHash: cart.cart_hash,
    subtotal: cart.subtotal,
    total: cart.total,
    requiresHighValueConfirmation: needsHighValue,
    deliveryAddress: user.address,
    createdAt: now,
    expiresAt,
    usedAt: null,
  });

  const highValueWarning = needsHighValue
    ? `⚠️ High-value order guardrail: Total ₹${cart.total} exceeds ₹${CONFIG.highValueThreshold.toLocaleString('en-IN')}. Explicit second confirmation (high_value_confirmed=true) is required before placing this order.`
    : null;

  const budgetWarning = cart.over_budget
    ? `Note: Total ₹${cart.total} exceeds your default budget of ₹${cart.budget_limit}.`
    : null;

  const itemSummary = cart.items.map((i) => `${i.quantity}× ${i.name} (₹${i.line_total})`).join(', ');
  const summary = `Order preview from ${cart.restaurant_name}: ${itemSummary}. Total ₹${cart.total} (subtotal ₹${cart.subtotal} + delivery ₹${cart.delivery_fee} + platform ₹${cart.platform_fee} + GST ₹${cart.gst}). ETA ~${cart.eta_minutes} mins to ${user.address}.`;

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    cart,
    delivery_address: user.address,
    city: user.city,
    requires_high_value_confirmation: needsHighValue,
    high_value_warning: highValueWarning,
    over_budget: cart.over_budget,
    budget_warning: budgetWarning,
    summary,
  };
}

function isStandaloneTransactionUnsupported(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number; message?: string };
  return (
    e.code === 20 ||
    /transaction numbers are only allowed on a replica set member or mongos/i.test(e.message || '') ||
    /does not support retryable writes|replica set/i.test(e.message || '')
  );
}

export async function placeOrder(
  user: UserProfile,
  confirmationId: string,
  options?: { high_value_confirmed?: boolean }
): Promise<OrderView> {
  if (!confirmationId || typeof confirmationId !== 'string') {
    throw new AppError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmation_id returned by preview_order.',
      400
    );
  }

  const trimmedId = confirmationId.trim();

  const executeOrderPlacement = async (session?: mongoose.ClientSession): Promise<OrderView> => {
    const now = new Date();
    const confQuery = OrderConfirmationModel.findOne({ confirmationId: trimmedId });
    if (session) confQuery.session(session);
    const conf = await confQuery.lean();

    if (!conf) {
      throw new AppError(
        'INVALID_CONFIRMATION_ID',
        'Confirmation ID not found. Call preview_order first to generate a fresh confirmation_id.',
        403
      );
    }
    if (conf.userId !== user.id) {
      throw new AppError(
        'CONFIRMATION_FORBIDDEN',
        'This confirmation_id belongs to a different user account.',
        403
      );
    }
    if (conf.usedAt) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation_id has already been used. Call preview_order again for a new order.',
        409
      );
    }
    if (new Date(conf.expiresAt).getTime() < now.getTime()) {
      throw new AppError(
        'CONFIRMATION_EXPIRED',
        'This confirmation_id has expired (10-minute TTL). Call preview_order again to refresh it.',
        410
      );
    }

    const cart = await getCart(user, session);
    if (cart.items.length === 0) {
      throw new AppError('EMPTY_CART', 'Your cart is empty.', 400);
    }
    if (cart.cart_hash !== conf.cartHash) {
      throw new AppError(
        'CART_CHANGED',
        'Your cart or delivery address changed after preview_order was called. Please call preview_order again.',
        409
      );
    }

    // Re-check restaurant open & allergen/diet safety
    const restaurant = await RestaurantModel.findOne({ id: cart.restaurant_id! }).lean();
    if (!restaurant || !restaurant.isOpen) {
      throw new AppError(
        'RESTAURANT_CLOSED',
        `${cart.restaurant_name || 'Restaurant'} is currently closed and cannot accept orders.`,
        403
      );
    }

    const dishDocs = await DishModel.find({
      id: { $in: cart.items.map((i) => i.dish_id) },
    }).lean();
    const dishMap = new Map(dishDocs.map((d) => [d.id, d]));

    for (const item of cart.items) {
      const dDoc = dishMap.get(item.dish_id);
      if (!dDoc) {
        throw new AppError('DISH_NOT_FOUND', `Dish "${item.dish_id}" not found.`, 404);
      }
      const safety = checkDishSafety(user, toDishRow(dDoc), toRestaurantRow(restaurant));
      if (!safety.safe) {
        throw new AppError(
          safety.violations[0].code,
          safety.violations.map((v) => v.message).join(' '),
          403
        );
      }
    }

    // HARD ₹2,000 HIGH-VALUE GUARDRAIL
    if (
      (conf.requiresHighValueConfirmation || requiresHighValueConfirmation(cart.total)) &&
      options?.high_value_confirmed !== true
    ) {
      throw new AppError(
        'HIGH_VALUE_CONFIRMATION_REQUIRED',
        `Order total ₹${cart.total} exceeds ₹${CONFIG.highValueThreshold.toLocaleString('en-IN')}. Ask the user to explicitly confirm this high-value order, then call place_order again with high_value_confirmed: true.`,
        403,
        { total: cart.total, threshold: CONFIG.highValueThreshold }
      );
    }

    // ATOMIC single-use claim on confirmation_id (prevents double-spend race even without replica-set transactions)
    const claimed = await OrderConfirmationModel.findOneAndUpdate(
      {
        confirmationId: conf.confirmationId,
        userId: user.id,
        cartHash: cart.cart_hash,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true, ...(session ? { session } : {}) }
    ).lean();

    if (!claimed) {
      throw new AppError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation_id has already been used or expired. Call preview_order again for a new order.',
        409
      );
    }

    const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
    const history = [{ status: 'PLACED' as OrderStatus, at: now.toISOString(), note: 'Order placed & confirmed' }];

    try {
      const orderPayload: IOrder = {
        id: orderId,
        userId: user.id,
        restaurantId: cart.restaurant_id!,
        restaurantName: cart.restaurant_name!,
        status: 'PLACED',
        items: cart.items,
        subtotal: cart.subtotal,
        deliveryFee: cart.delivery_fee,
        platformFee: cart.platform_fee,
        gst: cart.gst,
        total: cart.total,
        // Delivery address ALWAYS comes from the authenticated user's profile / confirmation (never injected text!)
        deliveryAddress: conf.deliveryAddress,
        city: user.city,
        etaMinutes: cart.eta_minutes || 25,
        statusHistory: history,
        confirmationId: conf.confirmationId,
        createdAt: now,
        updatedAt: now,
      };

      if (session) {
        await OrderModel.create([orderPayload], { session });
        await CartItemModel.deleteMany({ userId: user.id }, { session });
      } else {
        await OrderModel.create(orderPayload);
        await CartItemModel.deleteMany({ userId: user.id });
      }

      return {
        id: orderId,
        user_id: user.id,
        restaurant_id: cart.restaurant_id!,
        restaurant_name: cart.restaurant_name!,
        status: 'PLACED',
        items: cart.items,
        subtotal: cart.subtotal,
        delivery_fee: cart.delivery_fee,
        platform_fee: cart.platform_fee,
        gst: cart.gst,
        total: cart.total,
        delivery_address: conf.deliveryAddress,
        city: user.city,
        eta_minutes: cart.eta_minutes || 25,
        status_history: history,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      };
    } catch (err) {
      // On standalone mongod (no session rollback), revert the usedAt claim if order creation failed
      if (!session) {
        await OrderConfirmationModel.updateOne(
          { confirmationId: conf.confirmationId },
          { $set: { usedAt: null } }
        ).catch(() => {});
      }
      throw err;
    }
  };

  let order: OrderView;
  let session: mongoose.ClientSession | null = null;
  try {
    session = await mongoose.startSession();
    let result: OrderView | null = null;
    await session.withTransaction(async () => {
      result = await executeOrderPlacement(session!);
    });
    order = result!;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isStandaloneTransactionUnsupported(err)) {
      // Safe fallback for standalone mongod using atomic findOneAndUpdate above
      order = await executeOrderPlacement();
    } else {
      throw err;
    }
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }

  orderSimulator.schedule(order.id);
  orderSimulator.emitManual(order);
  return order;
}

function mapOrderDoc(doc: IOrder): OrderView {
  return {
    id: doc.id,
    user_id: doc.userId,
    restaurant_id: doc.restaurantId,
    restaurant_name: doc.restaurantName,
    status: doc.status,
    items: doc.items || [],
    subtotal: doc.subtotal,
    delivery_fee: doc.deliveryFee,
    platform_fee: doc.platformFee,
    gst: doc.gst,
    total: doc.total,
    delivery_address: doc.deliveryAddress,
    city: doc.city,
    eta_minutes: doc.etaMinutes,
    status_history: doc.statusHistory || [],
    created_at: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
    updated_at: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : String(doc.updatedAt),
  };
}

export async function listOrders(user: UserProfile, limit = 20): Promise<OrderView[]> {
  const docs = await OrderModel.find({ userId: user.id })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  return docs.map(mapOrderDoc);
}

export async function trackOrder(user: UserProfile, orderId: string): Promise<OrderView> {
  const doc = await OrderModel.findOne({ id: orderId.trim(), userId: user.id }).lean();
  if (!doc) {
    throw new AppError('ORDER_NOT_FOUND', `Order "${orderId}" not found for your account.`, 404);
  }
  return mapOrderDoc(doc);
}

export async function cancelOrder(
  user: UserProfile,
  orderId: string,
  reason?: string
): Promise<OrderView> {
  const trimmed = orderId.trim();
  const doc = await OrderModel.findOne({ id: trimmed, userId: user.id }).lean();
  if (!doc) {
    throw new AppError('ORDER_NOT_FOUND', `Order "${orderId}" not found for your account.`, 404);
  }
  if (doc.status === 'CANCELLED') {
    return mapOrderDoc(doc);
  }
  if (doc.status === 'OUT_FOR_DELIVERY' || doc.status === 'DELIVERED') {
    throw new AppError(
      'CANNOT_CANCEL',
      `Order "${orderId}" is already ${doc.status} and can no longer be cancelled.`,
      409
    );
  }

  orderSimulator.stop(trimmed);
  const now = new Date();
  const history = [...(doc.statusHistory || [])];
  history.push({ status: 'CANCELLED', at: now.toISOString(), note: reason || 'Cancelled by user' });

  const updatedDoc = await OrderModel.findOneAndUpdate(
    { id: trimmed, userId: user.id },
    {
      $set: {
        status: 'CANCELLED',
        statusHistory: history,
        etaMinutes: 0,
        updatedAt: now,
      },
    },
    { new: true }
  ).lean();

  const updated = updatedDoc ? mapOrderDoc(updatedDoc) : await trackOrder(user, trimmed);
  orderSimulator.emitManual(updated);
  return updated;
}

export async function getUserPreferencesAndUsuals(user: UserProfile): Promise<{
  favorite_restaurants: { restaurant_id: string; restaurant_name: string; order_count: number }[];
  usual_items: {
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    unit_price: number;
    times_ordered: number;
  }[];
  total_orders: number;
}> {
  const orders = (await listOrders(user, 50)).filter((o) => o.status !== 'CANCELLED');
  const restCounts = new Map<string, { name: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; unit_price: number; count: number }
  >();

  for (const o of orders) {
    const r = restCounts.get(o.restaurant_id) || { name: o.restaurant_name, count: 0 };
    r.count++;
    restCounts.set(o.restaurant_id, r);
    for (const item of o.items) {
      const d = dishCounts.get(item.dish_id) || {
        dish_id: item.dish_id,
        name: item.name,
        restaurant_id: item.restaurant_id,
        restaurant_name: item.restaurant_name,
        unit_price: item.unit_price,
        count: 0,
      };
      d.count += item.quantity;
      dishCounts.set(item.dish_id, d);
    }
  }

  return {
    favorite_restaurants: [...restCounts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 3)
      .map(([restaurant_id, info]) => ({
        restaurant_id,
        restaurant_name: info.name,
        order_count: info.count,
      })),
    usual_items: [...dishCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((d) => ({
        dish_id: d.dish_id,
        name: d.name,
        restaurant_id: d.restaurant_id,
        restaurant_name: d.restaurant_name,
        unit_price: d.unit_price,
        times_ordered: d.count,
      })),
    total_orders: orders.length,
  };
}

export async function getContextualSuggestions(user: UserProfile): Promise<{
  city: string;
  time_of_day: string;
  meal_slot: string;
  weather: { condition: string; tempC: number; emoji: string; vibe: string };
  headline: string;
  prompts: { label: string; prompt: string }[];
  recommended_dishes: DishView[];
}> {
  const cityInfo = getCityInfo(user.city);
  const hour = new Date().getHours();
  let mealSlot = 'Dinner';
  let timePrompt = 'cozy dinner';
  if (hour >= 5 && hour < 11) {
    mealSlot = 'Breakfast';
    timePrompt = 'quick breakfast';
  } else if (hour >= 11 && hour < 16) {
    mealSlot = 'Lunch';
    timePrompt = 'light lunch';
  } else if (hour >= 16 && hour < 19) {
    mealSlot = 'Evening Chai & Snacks';
    timePrompt = 'evening snacks';
  } else if (hour >= 23 || hour < 5) {
    mealSlot = 'Late-Night Cravings';
    timePrompt = 'late-night comfort food';
  }

  const preferredCuisine = cityInfo.weather.suggestedCuisines[0];
  const recommended = await findSafeDishesAcrossCity(user, {
    city: user.city,
    cuisine: preferredCuisine,
    max_price: Math.min(user.default_budget, 450),
    limit: 4,
  });

  const usuals = await getUserPreferencesAndUsuals(user);
  const prompts: { label: string; prompt: string }[] = [
    {
      label: `Spicy under ₹300`,
      prompt: `order something spicy under 300 that arrives in 30 minutes`,
    },
    {
      label: `${mealSlot} pick`,
      prompt: `suggest a great ${timePrompt} under ₹${Math.min(user.default_budget, 350)}`,
    },
    {
      label: `High-rated ${preferredCuisine}`,
      prompt: `show me top ${preferredCuisine} dishes in ${user.city}`,
    },
  ];
  if (usuals.usual_items[0]) {
    prompts.unshift({
      label: `Your usual: ${usuals.usual_items[0].name}`,
      prompt: `order my usual from ${usuals.usual_items[0].restaurant_name}`,
    });
  }

  return {
    city: cityInfo.name,
    time_of_day: `${hour.toString().padStart(2, '0')}:00`,
    meal_slot: mealSlot,
    weather: {
      condition: cityInfo.weather.condition,
      tempC: cityInfo.weather.tempC,
      emoji: cityInfo.weather.emoji,
      vibe: cityInfo.weather.vibe,
    },
    headline: `${cityInfo.weather.emoji} ${mealSlot} in ${cityInfo.name} (${cityInfo.weather.tempC}°C · ${cityInfo.weather.condition})`,
    prompts,
    recommended_dishes: recommended,
  };
}

// ===== Bonus: Group Orders =====

export interface GroupOrderView {
  code: string;
  host_user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  title: string;
  status: 'OPEN' | 'MERGED' | 'CLOSED';
  created_at: string;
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

export async function createGroupOrder(
  user: UserProfile,
  restaurantId: string,
  title?: string
): Promise<GroupOrderView> {
  const rDoc = await RestaurantModel.findOne({
    id: new RegExp(`^${escapeRegExp(restaurantId.trim())}$`, 'i'),
  }).lean();
  if (!rDoc) {
    throw new AppError('RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" not found.`, 404);
  }
  if (!rDoc.isOpen) {
    throw new AppError('RESTAURANT_CLOSED', `${rDoc.name} is closed and cannot host a group order.`, 403);
  }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  await GroupOrderModel.create({
    code,
    hostUserId: user.id,
    restaurantId: rDoc.id,
    restaurantName: rDoc.name,
    title: title?.trim() || `${user.name}'s ${rDoc.name} Order`,
    status: 'OPEN',
    createdAt: new Date(),
  });

  return getGroupOrder(code);
}

export async function getGroupOrder(code: string): Promise<GroupOrderView> {
  const g = await GroupOrderModel.findOne({ code: code.trim().toUpperCase() }).lean();
  if (!g) {
    throw new AppError('GROUP_ORDER_NOT_FOUND', `Group order "${code}" not found.`, 404);
  }
  const itemsRaw = await GroupOrderItemModel.find({ groupCode: g.code })
    .sort({ addedAt: 1 })
    .lean();
  const items = itemsRaw.map((i) => ({
    id: i.id,
    participant_name: i.participantName,
    dish_id: i.dishId,
    dish_name: i.dishName,
    unit_price: i.unitPrice,
    quantity: i.quantity,
    line_total: i.unitPrice * i.quantity,
  }));
  return {
    code: g.code,
    host_user_id: g.hostUserId,
    restaurant_id: g.restaurantId,
    restaurant_name: g.restaurantName,
    title: g.title,
    status: g.status,
    created_at: g.createdAt instanceof Date ? g.createdAt.toISOString() : String(g.createdAt),
    items,
    total: items.reduce((s, i) => s + i.line_total, 0),
    share_url: `${CONFIG.publicBaseUrl}/?group=${g.code}`,
  };
}

export async function addGroupOrderItem(
  code: string,
  participantName: string,
  dishId: string,
  quantity = 1
): Promise<GroupOrderView> {
  const group = await getGroupOrder(code);
  if (group.status !== 'OPEN') {
    throw new AppError('GROUP_CLOSED', 'This group order is no longer accepting items.', 409);
  }
  const dish = await DishModel.findOne({
    id: new RegExp(`^${escapeRegExp(dishId.trim())}$`, 'i'),
    restaurantId: group.restaurant_id,
  }).lean();
  if (!dish) {
    throw new AppError(
      'DISH_NOT_FOUND',
      `Dish "${dishId}" is not available at ${group.restaurant_name}.`,
      404
    );
  }
  const id = `gi_${crypto.randomBytes(6).toString('hex')}`;
  await GroupOrderItemModel.create({
    id,
    groupCode: group.code,
    participantName: participantName.trim().slice(0, 40) || 'Friend',
    dishId: dish.id,
    dishName: dish.name,
    unitPrice: dish.price,
    quantity: Math.max(1, Math.min(20, quantity)),
    addedAt: new Date(),
  });
  return getGroupOrder(group.code);
}

export interface GroupMergeResult {
  cart: CartView;
  added_count: number;
  skipped_items: {
    id: string;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    code: string;
    reason: string;
  }[];
}

export async function mergeGroupOrderToCart(
  user: UserProfile,
  code: string
): Promise<GroupMergeResult> {
  const group = await getGroupOrder(code);
  if (group.host_user_id !== user.id) {
    throw new AppError('FORBIDDEN', 'Only the host can merge this group order into their cart.', 403);
  }
  if (group.items.length === 0) {
    throw new AppError('EMPTY_GROUP', 'No items in the group order yet.', 400);
  }

  const restaurant = await RestaurantModel.findOne({ id: group.restaurant_id }).lean();
  if (!restaurant || !restaurant.isOpen) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${group.restaurant_name} is currently closed and cannot accept orders.`,
      403
    );
  }

  const dishDocs = await DishModel.find({
    id: { $in: group.items.map((i) => i.dish_id) },
  }).lean();
  const dishMap = new Map(dishDocs.map((d) => [d.id, d]));

  // Validate EVERY item against the host's diet & allergen guardrails BEFORE mutating the host's cart
  const safeItems: typeof group.items = [];
  const skippedItems: GroupMergeResult['skipped_items'] = [];

  for (const item of group.items) {
    const dish = dishMap.get(item.dish_id);
    if (!dish) {
      skippedItems.push({
        id: item.id,
        participant_name: item.participant_name,
        dish_id: item.dish_id,
        dish_name: item.dish_name,
        quantity: item.quantity,
        code: 'DISH_NOT_FOUND',
        reason: `Dish "${item.dish_name}" is no longer on the menu.`,
      });
      continue;
    }

    const safety = checkDishSafety(user, toDishRow(dish), toRestaurantRow(restaurant));
    if (!safety.safe) {
      skippedItems.push({
        id: item.id,
        participant_name: item.participant_name,
        dish_id: item.dish_id,
        dish_name: item.dish_name,
        quantity: item.quantity,
        code: safety.violations[0].code,
        reason: safety.violations.map((v) => v.message).join(' '),
      });
      continue;
    }

    safeItems.push(item);
  }

  if (safeItems.length === 0) {
    throw new AppError(
      'ALL_GROUP_ITEMS_BLOCKED',
      `None of the ${group.items.length} group order item(s) could be merged because they violate your diet or allergen guardrails.`,
      403,
      { skipped_items: skippedItems }
    );
  }

  await clearCart(user);
  for (const item of safeItems) {
    await addToCart(user, item.dish_id, item.quantity, { replace_existing_cart: true });
  }
  await GroupOrderModel.updateOne({ code: group.code }, { $set: { status: 'MERGED' } });

  return {
    cart: await getCart(user),
    added_count: safeItems.length,
    skipped_items: skippedItems,
  };
}

// ===== Multi-App Food Comparison (Location-First) =====

export interface CompareFoodOptionsParams {
  query?: string;
  cuisine?: string;
  city?: string;
  address?: string;
  lat?: number;
  lng?: number;
  max_price?: number;
  max_eta_minutes?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  veg_only?: boolean;
  jain_only?: boolean;
  quantity?: number;
  limit?: number;
}

function buildAppQuotes(
  dishPrice: number,
  quantity: number,
  prepMinutes: number,
  distanceKm: number
): AppComparisonQuote[] {
  const subtotal = dishPrice * quantity;
  const baseEta = calculateEtaMinutes(prepMinutes, distanceKm);
  const twiggyBill = computeBill(subtotal);

  const zomatoDelivery = subtotal >= 599 ? 0 : 35;
  const zomatoPlatform = 10;
  const zomatoGst = Math.round(subtotal * 0.05);
  const zomatoDiscount = subtotal >= 250 ? 25 : 0;

  const swiggyDelivery = subtotal >= 499 ? 0 : 39;
  const swiggyPlatform = 9;
  const swiggyGst = Math.round(subtotal * 0.05);
  const swiggyDiscount = subtotal >= 300 ? 20 : 0;

  const ondcDelivery = 15;
  const ondcPlatform = 0;
  const ondcGst = Math.round(subtotal * 0.05);
  const ondcDiscount = 0;

  return [
    {
      app: 'Twiggy',
      dish_price: subtotal,
      delivery_fee: twiggyBill.delivery_fee,
      platform_fee: twiggyBill.platform_fee,
      gst: twiggyBill.gst,
      discount: 0,
      all_in_total: twiggyBill.total,
      eta_minutes: baseEta,
      distance_km: distanceKm,
      is_simulated: false,
      badges: [],
    },
    {
      app: 'Zomato',
      dish_price: subtotal,
      delivery_fee: zomatoDelivery,
      platform_fee: zomatoPlatform,
      gst: zomatoGst,
      discount: zomatoDiscount,
      all_in_total: Math.max(0, subtotal + zomatoDelivery + zomatoPlatform + zomatoGst - zomatoDiscount),
      eta_minutes: baseEta + 2,
      distance_km: distanceKm,
      is_simulated: true,
      badges: [],
    },
    {
      app: 'Swiggy',
      dish_price: subtotal,
      delivery_fee: swiggyDelivery,
      platform_fee: swiggyPlatform,
      gst: swiggyGst,
      discount: swiggyDiscount,
      all_in_total: Math.max(0, subtotal + swiggyDelivery + swiggyPlatform + swiggyGst - swiggyDiscount),
      eta_minutes: baseEta + 1,
      distance_km: distanceKm,
      is_simulated: true,
      badges: [],
    },
    {
      app: 'ONDC',
      dish_price: subtotal,
      delivery_fee: ondcDelivery,
      platform_fee: ondcPlatform,
      gst: ondcGst,
      discount: ondcDiscount,
      all_in_total: Math.max(0, subtotal + ondcDelivery + ondcPlatform + ondcGst - ondcDiscount),
      eta_minutes: baseEta + 5,
      distance_km: distanceKm,
      is_simulated: true,
      badges: [],
    },
  ];
}

export async function compareFoodOptions(
  user: UserProfile,
  params: CompareFoodOptionsParams = {}
): Promise<CompareFoodOptionsResult> {
  const effectiveCity = params.city?.trim() || user.city;
  const effectiveLat = params.lat ?? user.lat;
  const effectiveLng = params.lng ?? user.lng;
  const effectiveAddress = params.address?.trim() || user.address;
  const quantity = Math.max(1, Math.min(50, Math.round(params.quantity || 1)));
  const limit = Math.max(1, Math.min(5, Math.round(params.limit || 5)));

  const restFilter: Record<string, unknown> = { isOpen: true };
  if (effectiveCity && effectiveCity.toLowerCase() !== 'all') {
    restFilter.city = new RegExp(`^${escapeRegExp(effectiveCity)}$`, 'i');
  }
  if (params.cuisine?.trim()) {
    restFilter.cuisine = new RegExp(escapeRegExp(params.cuisine.trim()), 'i');
  }

  const openRestaurants = await RestaurantModel.find(restFilter).lean();
  const restMap = new Map(openRestaurants.map((r) => [r.id, r]));

  const emptyResult: CompareFoodOptionsResult = {
    location: { address: effectiveAddress, city: effectiveCity, lat: effectiveLat, lng: effectiveLng },
    quantity,
    count: 0,
    options: [],
    best_overall: null,
    cheapest: null,
    fastest: null,
    simulation_disclaimer:
      'Twiggy totals reflect live checkout billing. Zomato, Swiggy, and ONDC fees/discounts are simulated estimates for side-by-side comparison.',
  };

  if (openRestaurants.length === 0) return emptyResult;

  const dishFilter: Record<string, unknown> = {
    restaurantId: { $in: openRestaurants.map((r) => r.id) },
  };
  if (params.query?.trim()) {
    dishFilter.name = new RegExp(escapeRegExp(params.query.trim()), 'i');
  }
  if (params.max_price !== undefined) {
    dishFilter.price = { $lte: Math.max(50, params.max_price) };
  }
  if (params.min_spice_level !== undefined || params.max_spice_level !== undefined) {
    dishFilter.spiceLevel = {
      ...(params.min_spice_level !== undefined ? { $gte: params.min_spice_level } : {}),
      ...(params.max_spice_level !== undefined ? { $lte: params.max_spice_level } : {}),
    };
  }
  if (params.veg_only) {
    dishFilter.vegType = 'veg';
  }
  if (params.jain_only) {
    dishFilter.vegType = 'veg';
    dishFilter.jainFriendly = true;
  }

  const candidateDishes = await DishModel.find(dishFilter).lean();

  const scored: {
    dish: IDish;
    rest: IRestaurant;
    distanceKm: number;
    eta: number;
    billTotal: number;
    score: number;
  }[] = [];

  for (const d of candidateDishes) {
    const rest = restMap.get(d.restaurantId);
    if (!rest) continue;
    const safety = checkDishSafety(user, toDishRow(d), toRestaurantRow(rest));
    if (!safety.safe) continue;

    const distanceKm = Number(haversineKm(effectiveLat, effectiveLng, rest.lat, rest.lng).toFixed(2));
    const eta = calculateEtaMinutes(d.prepMinutes, distanceKm);
    if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) continue;

    const bill = computeBill(d.price * quantity);
    // Strict all-in budget check when max_price is supplied
    if (params.max_price !== undefined && bill.total > params.max_price) continue;

    const score = d.rating * 25 + rest.rating * 10 - distanceKm * 1.8 - eta * 0.4 - bill.total * 0.03;
    scored.push({ dish: d, rest, distanceKm, eta, billTotal: bill.total, score });
  }

  scored.sort((a, b) => b.score - a.score);

  // Pick up to `limit` distinct dish+restaurant options
  const seen = new Set<string>();
  const picked: typeof scored = [];
  for (const item of scored) {
    const key = `${item.dish.restaurantId}:${item.dish.name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(item);
    if (picked.length >= limit) break;
  }

  if (picked.length === 0) return emptyResult;

  const options: ComparedDishOption[] = picked.map((entry, idx) => {
    const apps = buildAppQuotes(entry.dish.price, quantity, entry.dish.prepMinutes, entry.distanceKm);
    const twiggy = apps[0];
    return {
      option_number: idx + 1,
      dish_id: entry.dish.id,
      dish_name: entry.dish.name,
      restaurant_id: entry.rest.id,
      restaurant_name: entry.rest.name,
      cuisine: entry.rest.cuisine,
      veg_type: entry.dish.vegType,
      jain_friendly: Boolean(entry.dish.jainFriendly),
      spice_level: entry.dish.spiceLevel,
      allergens: normalizeAllergens(entry.dish.allergens || []),
      rating: entry.dish.rating,
      distance_km: entry.distanceKm,
      prep_minutes: entry.dish.prepMinutes,
      quantity,
      unit_price: entry.dish.price,
      twiggy_total: twiggy.all_in_total,
      twiggy_eta_minutes: twiggy.eta_minutes,
      apps,
    };
  });

  let cheapest: { opt: ComparedDishOption; q: AppComparisonQuote } | null = null;
  let fastest: { opt: ComparedDishOption; q: AppComparisonQuote } | null = null;
  let bestOverall: { opt: ComparedDishOption; q: AppComparisonQuote; score: number } | null = null;

  for (const opt of options) {
    for (const q of opt.apps) {
      if (!cheapest || q.all_in_total < cheapest.q.all_in_total) {
        cheapest = { opt, q };
      }
      if (!fastest || q.eta_minutes < fastest.q.eta_minutes || (q.eta_minutes === fastest.q.eta_minutes && q.all_in_total < fastest.q.all_in_total)) {
        fastest = { opt, q };
      }
      const overallScore =
        opt.rating * 18 -
        q.all_in_total * 0.05 -
        q.eta_minutes * 0.6 +
        (q.app === 'Twiggy' ? 4 : 0); // subtle nudge toward real live checkout on ties
      if (!bestOverall || overallScore > bestOverall.score) {
        bestOverall = { opt, q, score: overallScore };
      }
    }
  }

  const toHighlight = (entry: { opt: ComparedDishOption; q: AppComparisonQuote } | null): ComparisonHighlight | null => {
    if (!entry) return null;
    return {
      option_number: entry.opt.option_number,
      dish_id: entry.opt.dish_id,
      dish_name: entry.opt.dish_name,
      restaurant_name: entry.opt.restaurant_name,
      app: entry.q.app as ComparisonAppName,
      all_in_total: entry.q.all_in_total,
      eta_minutes: entry.q.eta_minutes,
      is_simulated: entry.q.is_simulated,
    };
  };

  if (cheapest) cheapest.q.badges.push('CHEAPEST');
  if (fastest) fastest.q.badges.push('FASTEST');
  if (bestOverall) bestOverall.q.badges.push('BEST_OVERALL');

  return {
    location: {
      address: effectiveAddress,
      city: effectiveCity,
      lat: effectiveLat,
      lng: effectiveLng,
    },
    quantity,
    count: options.length,
    options,
    best_overall: toHighlight(bestOverall),
    cheapest: toHighlight(cheapest),
    fastest: toHighlight(fastest),
    simulation_disclaimer:
      'Twiggy totals reflect live checkout billing. Zomato, Swiggy, and ONDC fees/discounts are simulated estimates for side-by-side comparison.',
  };
}
