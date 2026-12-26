import crypto from 'node:crypto';
import { getDb } from './db.js';
import { calculateEta, calculateFees, haversineKm, normalizeCity } from '../shared/cities.js';
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_INR,
  evaluateDishGuardrails,
} from '../shared/guardrails.js';
import {
  advanceOrderStatus,
  emitOrderUpdate,
  getStepMs,
  rowToOrder,
  startOrderSimulation,
  stopOrderSimulation,
} from './simulator.js';
import type {
  CartItem,
  CartSummary,
  Diet,
  Dish,
  Order,
  OrderPreview,
  Restaurant,
  StatusHistoryEntry,
  UserPreferences,
  UserProfile,
  VegType,
} from '../shared/types.js';

export class CommerceError extends Error {
  code: string;
  httpStatus: number;
  details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function rowToRestaurant(row: Record<string, unknown>, user?: UserProfile): Restaurant {
  let flags: string[] = [];
  try {
    flags = JSON.parse(String(row.injection_flags_json ?? '[]'));
  } catch {
    flags = [];
  }
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  const minPrice = row.min_price != null ? Number(row.min_price) : undefined;
  const maxPrice = row.max_price != null ? Number(row.max_price) : undefined;
  const avgPrep = row.avg_prep_minutes != null ? Math.round(Number(row.avg_prep_minutes)) : 18;

  const base: Restaurant = {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    safe_description: String(row.safe_description),
    injection_detected: Number(row.injection_detected ?? 0) === 1,
    injection_flags: flags,
    lat,
    lng,
    rating: Number(row.rating),
    open_hours: String(row.open_hours),
    is_open: Number(row.is_open ?? 0) === 1,
    price_band: Number(row.price_band ?? 2),
    min_price: minPrice,
    max_price: maxPrice,
    avg_prep_minutes: avgPrep,
  };

  if (user) {
    const distanceKm = haversineKm(user.lat, user.lng, lat, lng);
    const eta = calculateEta(avgPrep, distanceKm);
    base.distance_km = eta.distance_km;
    base.travel_minutes = eta.travel_minutes;
    base.eta_minutes = eta.eta_minutes;
  }

  return base;
}

function rowToDish(
  row: Record<string, unknown>,
  user?: UserProfile,
  restaurantMeta?: { name: string; is_open: boolean; distance_km: number }
): Dish {
  let allergens: string[] = [];
  try {
    allergens = JSON.parse(String(row.allergens_json ?? '[]'));
  } catch {
    allergens = [];
  }
  const prepMinutes = Number(row.prep_minutes);
  const dish: Dish = {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: restaurantMeta?.name ?? (row.restaurant_name ? String(row.restaurant_name) : undefined),
    name: String(row.name),
    veg_type: String(row.veg_type) as VegType,
    jain_friendly: Number(row.jain_friendly ?? 0) === 1,
    spice_level: Number(row.spice_level ?? 2),
    allergens,
    price: Number(row.price),
    prep_minutes: prepMinutes,
    rating: Number(row.rating),
  };

  if (restaurantMeta) {
    dish.eta_minutes = calculateEta(prepMinutes, restaurantMeta.distance_km).eta_minutes;
    const fees = calculateFees(dish.price, restaurantMeta.distance_km);
    dish.estimated_delivery_fee = fees.delivery_fee;
    dish.estimated_tax = fees.tax;
    dish.estimated_total = fees.total;
  }

  if (user) {
    const check = evaluateDishGuardrails({
      userDiet: user.diet,
      userAllergens: user.allergens,
      dishVegType: dish.veg_type,
      dishJainFriendly: dish.jain_friendly,
      dishAllergens: dish.allergens,
      restaurantIsOpen: restaurantMeta?.is_open ?? true,
      restaurantName: dish.restaurant_name,
    });
    dish.eligible = check.allowed;
    dish.ineligible_reasons = check.reasons;
  }

  return dish;
}

export interface SearchRestaurantsFilter {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  veg_only?: boolean;
  min_rating?: number;
  max_price?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurants(
  user: UserProfile,
  filter: SearchRestaurantsFilter = {}
): Restaurant[] {
  const db = getDb();
  const city = filter.city ? normalizeCity(filter.city) : undefined;
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (city) {
    conditions.push('LOWER(r.city) = LOWER(?)');
    params.push(city);
  }
  if (filter.cuisine) {
    conditions.push('LOWER(r.cuisine) LIKE LOWER(?)');
    params.push(`%${filter.cuisine.trim()}%`);
  }
  if (filter.min_rating != null && Number.isFinite(filter.min_rating)) {
    conditions.push('r.rating >= ?');
    params.push(filter.min_rating);
  }
  if (filter.open_only) {
    conditions.push('r.is_open = 1');
  }
  if (filter.query && filter.query.trim().length > 0) {
    const q = `%${filter.query.trim()}%`;
    conditions.push(`(
      LOWER(r.name) LIKE LOWER(?)
      OR LOWER(r.cuisine) LIKE LOWER(?)
      OR LOWER(r.safe_description) LIKE LOWER(?)
      OR EXISTS (
        SELECT 1 FROM dishes dq WHERE dq.restaurant_id = r.id AND LOWER(dq.name) LIKE LOWER(?)
      )
    )`);
    params.push(q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT r.*,
      MIN(d.price) as min_price,
      MAX(d.price) as max_price,
      AVG(d.prep_minutes) as avg_prep_minutes
    FROM restaurants r
    LEFT JOIN dishes d ON d.restaurant_id = r.id
    ${where}
    GROUP BY r.id
    ORDER BY r.is_open DESC, r.rating DESC
  `;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  let results = rows.map((row) => rowToRestaurant(row, user));

  if (filter.max_price != null && Number.isFinite(filter.max_price)) {
    results = results.filter((r) => (r.min_price ?? Infinity) <= filter.max_price!);
  }

  if (filter.max_eta_minutes != null && Number.isFinite(filter.max_eta_minutes)) {
    results = results.filter((r) => (r.eta_minutes ?? Infinity) <= filter.max_eta_minutes!);
  }

  if (filter.veg_only || filter.diet === 'veg' || filter.diet === 'jain') {
    const targetDiet: Diet = filter.diet === 'jain' ? 'jain' : 'veg';
    results = results.filter((r) => {
      const checkSql =
        targetDiet === 'jain'
          ? `SELECT COUNT(*) as c FROM dishes WHERE restaurant_id = ? AND veg_type = 'veg' AND jain_friendly = 1`
          : `SELECT COUNT(*) as c FROM dishes WHERE restaurant_id = ? AND veg_type = 'veg'`;
      const row = db.prepare(checkSql).get(r.id) as { c: number };
      return row.c > 0;
    });
  }

  const limit = Math.max(1, Math.min(120, filter.limit ?? 20));
  return results.slice(0, limit);
}

export function getRestaurantMenu(
  user: UserProfile,
  restaurantId: string,
  options: {
    query?: string;
    max_price?: number;
    max_total?: number;
    min_spice?: number;
    max_spice?: number;
    max_eta_minutes?: number;
    safe_only?: boolean;
  } = {}
): { restaurant: Restaurant; dishes: Dish[] } {
  const db = getDb();
  const rRow = db
    .prepare(
      `SELECT r.*, MIN(d.price) as min_price, MAX(d.price) as max_price, AVG(d.prep_minutes) as avg_prep_minutes
       FROM restaurants r
       LEFT JOIN dishes d ON d.restaurant_id = r.id
       WHERE r.id = ?
       GROUP BY r.id`
    )
    .get(restaurantId) as Record<string, unknown> | undefined;

  if (!rRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant '${restaurantId}' not found.`, 404);
  }

  const restaurant = rowToRestaurant(rRow, user);
  const dishRows = db
    .prepare(`SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC`)
    .all(restaurantId) as Array<Record<string, unknown>>;

  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  let dishes = dishRows.map((d) =>
    rowToDish(d, user, {
      name: restaurant.name,
      is_open: restaurant.is_open,
      distance_km: distanceKm,
    })
  );

  if (options.query && options.query.trim()) {
    const q = options.query.trim().toLowerCase();
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (options.max_price != null && Number.isFinite(options.max_price)) {
    dishes = dishes.filter((d) => d.price <= options.max_price!);
  }
  if (options.max_total != null && Number.isFinite(options.max_total)) {
    dishes = dishes.filter((d) => (d.estimated_total ?? d.price) <= options.max_total!);
  }
  if (options.min_spice != null && Number.isFinite(options.min_spice)) {
    dishes = dishes.filter((d) => d.spice_level >= options.min_spice!);
  }
  if (options.max_spice != null && Number.isFinite(options.max_spice)) {
    dishes = dishes.filter((d) => d.spice_level <= options.max_spice!);
  }
  if (options.max_eta_minutes != null && Number.isFinite(options.max_eta_minutes)) {
    dishes = dishes.filter((d) => (d.eta_minutes ?? Infinity) <= options.max_eta_minutes!);
  }
  if (options.safe_only) {
    dishes = dishes.filter((d) => d.eligible);
  }

  return { restaurant, dishes };
}

export function getDishWithRestaurant(dishId: string): {
  dishRow: Record<string, unknown>;
  restaurantRow: Record<string, unknown>;
} {
  const db = getDb();
  const dishRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(dishId) as
    | Record<string, unknown>
    | undefined;
  if (!dishRow) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish '${dishId}' not found.`, 404);
  }
  const restaurantRow = db
    .prepare('SELECT * FROM restaurants WHERE id = ?')
    .get(String(dishRow.restaurant_id)) as Record<string, unknown> | undefined;
  if (!restaurantRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant for this dish was not found.', 404);
  }
  return { dishRow, restaurantRow };
}

export function viewCart(user: UserProfile): CartSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ci.quantity, d.*, r.name as restaurant_name, r.is_open as restaurant_is_open, r.lat as r_lat, r.lng as r_lng
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.user_id = ?
       ORDER BY ci.added_at ASC`
    )
    .all(user.id) as Array<Record<string, unknown>>;

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      tax: 0,
      total: 0,
      eta_minutes: 0,
      travel_minutes: 0,
      distance_km: 0,
      delivery_address: user.address,
      default_budget: user.default_budget,
      over_budget: false,
      above_high_value_threshold: false,
      guardrail_warnings: [],
    };
  }

  const first = rows[0];
  const restaurantId = String(first.restaurant_id);
  const restaurantName = String(first.restaurant_name);
  const restaurantIsOpen = Number(first.restaurant_is_open ?? 0) === 1;
  const distanceKm = haversineKm(user.lat, user.lng, Number(first.r_lat), Number(first.r_lng));

  let maxPrep = 0;
  let subtotal = 0;
  let itemCount = 0;
  const guardrailWarnings: string[] = [];

  const items: CartItem[] = rows.map((row) => {
    const qty = Number(row.quantity);
    const unitPrice = Number(row.price);
    const lineTotal = unitPrice * qty;
    const prep = Number(row.prep_minutes);
    const allergens = JSON.parse(String(row.allergens_json ?? '[]')) as string[];
    const vegType = String(row.veg_type) as VegType;
    const jainFriendly = Number(row.jain_friendly ?? 0) === 1;

    subtotal += lineTotal;
    itemCount += qty;
    if (prep > maxPrep) maxPrep = prep;

    const check = evaluateDishGuardrails({
      userDiet: user.diet,
      userAllergens: user.allergens,
      dishVegType: vegType,
      dishJainFriendly: jainFriendly,
      dishAllergens: allergens,
      restaurantIsOpen,
      restaurantName,
    });
    if (!check.allowed) {
      guardrailWarnings.push(`${String(row.name)}: ${check.reasons.join(' ')}`);
    }

    return {
      dish_id: String(row.id),
      name: String(row.name),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(row.restaurant_name),
      veg_type: vegType,
      jain_friendly: jainFriendly,
      spice_level: Number(row.spice_level ?? 2),
      allergens,
      unit_price: unitPrice,
      quantity: qty,
      line_total: lineTotal,
      prep_minutes: prep,
    };
  });

  const fees = calculateFees(subtotal, distanceKm);
  const eta = calculateEta(maxPrep, distanceKm);

  return {
    user_id: user.id,
    restaurant_id: restaurantId,
    restaurant_name: restaurantName,
    restaurant_is_open: restaurantIsOpen,
    items,
    item_count: itemCount,
    subtotal: fees.subtotal,
    delivery_fee: fees.delivery_fee,
    tax: fees.tax,
    total: fees.total,
    eta_minutes: eta.eta_minutes,
    travel_minutes: eta.travel_minutes,
    distance_km: eta.distance_km,
    delivery_address: user.address,
    default_budget: user.default_budget,
    over_budget: fees.total > user.default_budget,
    above_high_value_threshold: fees.total > HIGH_VALUE_THRESHOLD_INR,
    guardrail_warnings: guardrailWarnings,
  };
}

export function addToCart(
  user: UserProfile,
  dishId: string,
  quantity = 1,
  replaceCart = false
): CartSummary {
  const qty = Math.floor(quantity);
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50.');
  }

  const { dishRow, restaurantRow } = getDishWithRestaurant(dishId);
  const allergens = JSON.parse(String(dishRow.allergens_json ?? '[]')) as string[];
  const vegType = String(dishRow.veg_type) as VegType;
  const jainFriendly = Number(dishRow.jain_friendly ?? 0) === 1;
  const restaurantIsOpen = Number(restaurantRow.is_open ?? 0) === 1;
  const restaurantName = String(restaurantRow.name);

  // HARD CODE-ENFORCED GUARDRAILS (M5)
  const check = evaluateDishGuardrails({
    userDiet: user.diet,
    userAllergens: user.allergens,
    dishVegType: vegType,
    dishJainFriendly: jainFriendly,
    dishAllergens: allergens,
    restaurantIsOpen,
    restaurantName,
  });

  if (!check.allowed) {
    throw new CommerceError(
      check.code ?? 'GUARDRAIL_BLOCKED',
      `Blocked by safety guardrail — cannot add '${String(dishRow.name)}': ${check.reasons.join(' ')}`,
      422,
      {
        dish_id: dishId,
        dish_name: String(dishRow.name),
        reasons: check.reasons,
      }
    );
  }

  const db = getDb();
  const current = viewCart(user);
  const targetRestaurantId = String(restaurantRow.id);

  if (current.restaurant_id && current.restaurant_id !== targetRestaurantId) {
    if (!replaceCart) {
      throw new CommerceError(
        'DIFFERENT_RESTAURANT',
        `Your cart currently contains items from '${current.restaurant_name}' (${current.restaurant_id}). Clear your cart or pass replace_cart: true to order from '${restaurantName}' instead.`,
        409,
        {
          current_restaurant_id: current.restaurant_id,
          current_restaurant_name: current.restaurant_name,
          requested_restaurant_id: targetRestaurantId,
          requested_restaurant_name: restaurantName,
        }
      );
    }
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
  }

  const existing = db
    .prepare('SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?')
    .get(user.id, dishId) as { quantity: number } | undefined;

  if (existing) {
    db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?').run(
      existing.quantity + qty,
      user.id,
      dishId
    );
  } else {
    db.prepare(
      'INSERT INTO cart_items (user_id, dish_id, quantity, added_at) VALUES (?, ?, ?, ?)'
    ).run(user.id, dishId, qty, new Date().toISOString());
  }

  return viewCart(user);
}

export function updateCartItem(user: UserProfile, dishId: string, quantity: number): CartSummary {
  const qty = Math.floor(quantity);
  if (!Number.isFinite(qty) || qty < 0 || qty > 50) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 0 and 50 (0 removes item).');
  }
  const db = getDb();
  if (qty === 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?').run(user.id, dishId);
    return viewCart(user);
  }

  // Re-verify guardrails when updating quantity
  const { dishRow, restaurantRow } = getDishWithRestaurant(dishId);
  const allergens = JSON.parse(String(dishRow.allergens_json ?? '[]')) as string[];
  const check = evaluateDishGuardrails({
    userDiet: user.diet,
    userAllergens: user.allergens,
    dishVegType: String(dishRow.veg_type) as VegType,
    dishJainFriendly: Number(dishRow.jain_friendly ?? 0) === 1,
    dishAllergens: allergens,
    restaurantIsOpen: Number(restaurantRow.is_open ?? 0) === 1,
    restaurantName: String(restaurantRow.name),
  });
  if (!check.allowed) {
    throw new CommerceError(
      check.code ?? 'GUARDRAIL_BLOCKED',
      `Blocked by safety guardrail: ${check.reasons.join(' ')}`,
      422
    );
  }

  const res = db
    .prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?')
    .run(qty, user.id, dishId);

  if (Number(res.changes) === 0) {
    throw new CommerceError('CART_ITEM_NOT_FOUND', `Dish '${dishId}' is not in your cart.`, 404);
  }
  return viewCart(user);
}

export function clearCart(user: UserProfile): CartSummary {
  const db = getDb();
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
  return viewCart(user);
}

export function computeCartHash(cart: CartSummary): string {
  const canonical = JSON.stringify({
    restaurant_id: cart.restaurant_id,
    delivery_address: cart.delivery_address,
    items: [...cart.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function previewOrder(user: UserProfile): OrderPreview {
  const cart = viewCart(user);
  if (cart.items.length === 0 || !cart.restaurant_id || !cart.restaurant_name) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add items before previewing an order.');
  }
  if (!cart.restaurant_is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant '${cart.restaurant_name}' is currently closed and cannot accept orders.`,
      422
    );
  }
  if (cart.guardrail_warnings.length > 0) {
    throw new CommerceError(
      'GUARDRAIL_VIOLATION',
      `Order blocked because cart violates your safety profile: ${cart.guardrail_warnings.join('; ')}`,
      422
    );
  }

  if (!user.address || !user.address.trim()) {
    throw new CommerceError(
      'DELIVERY_ADDRESS_REQUIRED',
      'No delivery address is saved on your profile. Please provide and save a delivery address before previewing or placing an order.',
      422
    );
  }

  const savedAddress = user.address.trim();
  const db = getDb();
  const confirmationId = `cfm_${crypto.randomBytes(12).toString('hex')}`;
  const cartHash = computeCartHash(cart);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
  const requiresHighValue = cart.total > HIGH_VALUE_THRESHOLD_INR;

  db.prepare(`
    INSERT INTO order_confirmations
      (id, user_id, restaurant_id, cart_hash, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, requires_high_value_confirmation, created_at, expires_at, used_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `).run(
    confirmationId,
    user.id,
    cart.restaurant_id,
    cartHash,
    JSON.stringify(cart.items),
    cart.subtotal,
    cart.delivery_fee,
    cart.tax,
    cart.total,
    cart.eta_minutes,
    savedAddress, // ALWAYS from authenticated user profile, never invented or from restaurant data
    requiresHighValue ? 1 : 0,
    now.toISOString(),
    expiresAt.toISOString()
  );

  let message = `Order preview ready for ₹${cart.total} from ${cart.restaurant_name} (ETA ~${cart.eta_minutes} min) to "${savedAddress}". Show cart, total, ETA, and delivery address, and ask the user to confirm before calling place_order.`;
  if (requiresHighValue) {
    message = `HIGH-VALUE ORDER (₹${cart.total} > ₹${HIGH_VALUE_THRESHOLD_INR}): Explicitly ask the user to re-confirm this high-value order before calling place_order with confirm_high_value=true.`;
  } else if (cart.over_budget) {
    message += ` Note: This exceeds your default budget of ₹${user.default_budget}.`;
  }

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    ttl_seconds: Math.round(CONFIRMATION_TTL_MS / 1000),
    restaurant_id: cart.restaurant_id,
    restaurant_name: cart.restaurant_name,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    tax: cart.tax,
    total: cart.total,
    eta_minutes: cart.eta_minutes,
    delivery_address: user.address,
    default_budget: user.default_budget,
    over_budget: cart.over_budget,
    requires_high_value_confirmation: requiresHighValue,
    high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
    cart_hash: cartHash,
    message,
  };
}

export function placeOrder(
  user: UserProfile,
  confirmationId: string,
  options: { confirmHighValue?: boolean } = {}
): Order {
  if (!confirmationId || typeof confirmationId !== 'string' || !confirmationId.trim()) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'A valid confirmation_id from preview_order is required before placing an order.',
      400
    );
  }

  const db = getDb();
  const cfm = db
    .prepare('SELECT * FROM order_confirmations WHERE id = ?')
    .get(confirmationId.trim()) as Record<string, unknown> | undefined;

  if (!cfm) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'Confirmation ID is invalid or does not exist. Call preview_order first.',
      403
    );
  }
  if (String(cfm.user_id) !== user.id) {
    throw new CommerceError(
      'CONFIRMATION_USER_MISMATCH',
      'This confirmation ID does not belong to your account.',
      403
    );
  }
  if (cfm.used_at) {
    throw new CommerceError(
      'CONFIRMATION_ALREADY_USED',
      'This confirmation ID has already been used. Call preview_order again.',
      409
    );
  }
  if (Date.parse(String(cfm.expires_at)) < Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation ID has expired. Call preview_order again for a fresh quote.',
      410
    );
  }

  // Re-check current cart integrity (no bait-and-switch after preview!)
  const cart = viewCart(user);
  if (cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty.', 400);
  }
  if (computeCartHash(cart) !== String(cfm.cart_hash)) {
    throw new CommerceError(
      'CART_MODIFIED',
      'Your cart or delivery address changed after preview_order. Call preview_order again.',
      409
    );
  }
  if (!user.address || !user.address.trim() || !String(cfm.delivery_address ?? '').trim()) {
    throw new CommerceError(
      'DELIVERY_ADDRESS_REQUIRED',
      'No delivery address is saved on your profile. Please provide and save a delivery address before placing an order.',
      422
    );
  }
  if (!cart.restaurant_is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant '${cart.restaurant_name}' is currently closed.`,
      422
    );
  }
  if (cart.guardrail_warnings.length > 0) {
    throw new CommerceError(
      'GUARDRAIL_VIOLATION',
      `Order blocked by safety guardrails: ${cart.guardrail_warnings.join('; ')}`,
      422
    );
  }

  // Re-enforce high-value confirmation (> ₹2,000) in code
  const requiresHighValue =
    Number(cfm.requires_high_value_confirmation ?? 0) === 1 || cart.total > HIGH_VALUE_THRESHOLD_INR;
  if (requiresHighValue && options.confirmHighValue !== true) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${cart.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to explicitly re-confirm this high-value order, then call place_order with confirm_high_value: true.`,
      428,
      {
        total: cart.total,
        threshold: HIGH_VALUE_THRESHOLD_INR,
      }
    );
  }

  const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const nextStatusAt = new Date(Date.now() + getStepMs()).toISOString();
  const history: StatusHistoryEntry[] = [
    { status: 'PLACED', at: now, note: 'Order placed and sent to the restaurant.' },
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    const updateCfm = db
      .prepare('UPDATE order_confirmations SET used_at = ? WHERE id = ? AND used_at IS NULL')
      .run(now, confirmationId.trim());
    if (Number(updateCfm.changes) === 0) {
      throw new CommerceError('CONFIRMATION_ALREADY_USED', 'Confirmation ID already used.', 409);
    }

    db.prepare(`
      INSERT INTO orders
        (id, user_id, restaurant_id, restaurant_name, status, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, confirmation_id, status_history_json, created_at, updated_at, next_status_at)
      VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      user.id,
      cart.restaurant_id!,
      cart.restaurant_name!,
      JSON.stringify(cart.items),
      cart.subtotal,
      cart.delivery_fee,
      cart.tax,
      cart.total,
      cart.eta_minutes,
      user.address,
      confirmationId.trim(),
      JSON.stringify(history),
      now,
      now,
      nextStatusAt
    );

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  startOrderSimulation(orderId);
  const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<
    string,
    unknown
  >;
  const order = rowToOrder(orderRow);
  emitOrderUpdate(order);
  return order;
}

export function listOrders(user: UserProfile): Order[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(user.id) as Array<Record<string, unknown>>;
  return rows.map(rowToOrder);
}

export function trackOrder(user: UserProfile, orderId: string): Order {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .get(orderId.trim(), user.id) as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order '${orderId}' not found for your account.`, 404);
  }
  return rowToOrder(row);
}

export function cancelOrder(user: UserProfile, orderId: string, reason?: string): Order {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .get(orderId.trim(), user.id) as Record<string, unknown> | undefined;
  if (!row) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order '${orderId}' not found for your account.`, 404);
  }

  const order = rowToOrder(row);
  if (order.status === 'CANCELLED') {
    return order;
  }
  if (!order.can_cancel) {
    throw new CommerceError(
      'CANNOT_CANCEL',
      `Order '${orderId}' is already '${order.status}' and can no longer be cancelled.`,
      409
    );
  }

  stopOrderSimulation(order.id);
  const now = new Date().toISOString();
  const history = [...order.status_history];
  history.push({
    status: 'CANCELLED',
    at: now,
    note: reason?.trim() ? `Cancelled by user: ${reason.trim()}` : 'Cancelled by user.',
  });

  db.prepare(
    `UPDATE orders SET status = 'CANCELLED', status_history_json = ?, updated_at = ?, next_status_at = NULL WHERE id = ? AND user_id = ?`
  ).run(JSON.stringify(history), now, order.id, user.id);

  const updated = trackOrder(user, order.id);
  emitOrderUpdate(updated);
  return updated;
}

export function forceAdvanceOrder(user: UserProfile, orderId: string): Order {
  // Enforce ownership first
  trackOrder(user, orderId);
  const updated = advanceOrderStatus(orderId);
  if (!updated) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order '${orderId}' not found.`, 404);
  }
  return updated;
}

export function getUserPreferences(user: UserProfile): UserPreferences {
  const orders = listOrders(user).filter((o) => o.status !== 'CANCELLED');
  if (orders.length === 0) {
    return {
      order_count: 0,
      favorite_restaurants: [],
      usual_dishes: [],
      avg_order_value: 0,
      avg_spice_level: null,
    };
  }

  const restCounts = new Map<string, { name: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }
  >();
  let totalSpent = 0;
  let spiceSum = 0;
  let spiceCount = 0;

  for (const order of orders) {
    totalSpent += order.total;
    const rc = restCounts.get(order.restaurant_id);
    if (rc) rc.count += 1;
    else restCounts.set(order.restaurant_id, { name: order.restaurant_name, count: 1 });

    for (const item of order.items) {
      spiceSum += item.spice_level * item.quantity;
      spiceCount += item.quantity;
      const dc = dishCounts.get(item.dish_id);
      if (dc) {
        dc.count += item.quantity;
        dc.last_price = item.unit_price;
      } else {
        dishCounts.set(item.dish_id, {
          dish_id: item.dish_id,
          name: item.name,
          restaurant_id: item.restaurant_id,
          restaurant_name: item.restaurant_name,
          count: item.quantity,
          last_price: item.unit_price,
        });
      }
    }
  }

  return {
    order_count: orders.length,
    favorite_restaurants: [...restCounts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 3)
      .map(([restaurant_id, v]) => ({
        restaurant_id,
        restaurant_name: v.name,
        order_count: v.count,
      })),
    usual_dishes: [...dishCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((d) => ({
        dish_id: d.dish_id,
        name: d.name,
        restaurant_id: d.restaurant_id,
        restaurant_name: d.restaurant_name,
        times_ordered: d.count,
        last_price: d.last_price,
      })),
    avg_order_value: Math.round(totalSpent / orders.length),
    avg_spice_level: spiceCount > 0 ? Math.round((spiceSum / spiceCount) * 10) / 10 : null,
  };
}
