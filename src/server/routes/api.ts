import { Router, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db.js';
import {
  createEvalUser,
  createUserAccount,
  getUserById,
  requireAuth,
  rowToUserProfile,
  signUserToken,
  type AuthedRequest,
} from '../auth.js';
import { getCityMeta } from '../../shared/cities.js';
import { normalizeAllergens, normalizeDiet } from '../../shared/guardrails.js';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  clearCart,
  forceAdvanceOrder,
  getRestaurantMenu,
  getUserPreferences,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../commerce.js';
import { subscribeOrderUpdates } from '../simulator.js';
import type { Diet } from '../../shared/types.js';

export const apiRouter = Router();

function handleError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      issues: err.issues,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Internal server error';
  console.error('[api] unexpected error:', err);
  res.status(500).json({ error: 'INTERNAL_ERROR', message: msg });
}

apiRouter.get('/health', (_req, res) => {
  const db = getDb();
  const restaurants = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
  const dishes = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
  res.json({
    status: 'ok',
    service: 'twiggy-genie',
    restaurants,
    dishes,
    gemini_configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5),
    model: process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite',
    timestamp: new Date().toISOString(),
  });
});

// =========================================================================
// REQUIRED EVALUATION CONTRACT: POST /api/eval/token
// =========================================================================
const evalTokenSchema = z.object({
  diet: z.string().optional().default('nonveg'),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default('Bengaluru'),
  budget: z.coerce.number().positive().optional().default(500),
  address: z.string().optional(),
  name: z.string().optional(),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
});

apiRouter.post('/eval/token', (req, res) => {
  try {
    const parsed = evalTokenSchema.parse(req.body ?? {});
    const { user, token } = createEvalUser(parsed);
    res.status(200).json({
      token,
      user: {
        id: user.id,
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        address: user.address,
        budget: user.default_budget,
      },
    });
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// M1: AUTH & PROFILE
// =========================================================================
const signupSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(100),
  city: z.string().optional().default('Bengaluru'),
  address: z.string().optional(),
  diet: z.string().optional().default('veg'),
  allergens: z.array(z.string()).optional().default([]),
  default_budget: z.coerce.number().positive().optional().default(500),
});

apiRouter.post('/auth/signup', (req, res) => {
  try {
    const body = signupSchema.parse(req.body);
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(body.email);
    if (existing) {
      res.status(409).json({
        error: 'EMAIL_EXISTS',
        message: 'An account with this email already exists.',
      });
      return;
    }
    const { user, token } = createUserAccount(body);
    res.status(201).json({ token, user });
  } catch (err) {
    handleError(res, err);
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/login', (req, res) => {
  try {
    const body = loginSchema.parse(req.body);
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
      .get(body.email) as Record<string, unknown> | undefined;
    if (!row || !bcrypt.compareSync(body.password, String(row.password_hash))) {
      res.status(401).json({
        error: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
      return;
    }
    const user = rowToUserProfile(row);
    const token = signUserToken(user);
    res.json({ token, user });
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user, token: req.authToken });
});

apiRouter.delete('/auth/account', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;

  // Protect built-in demo and evaluation accounts.
  const protectedDemoIds = new Set([
    'user_demo_veg',
    'user_demo_jain',
    'user_demo_nonveg',
  ]);

  if (
    user.is_eval ||
    protectedDemoIds.has(user.id) ||
    user.email.toLowerCase().endsWith('@twiggy.demo')
  ) {
    res.status(403).json({
      error: 'ACCOUNT_PROTECTED',
      message: 'Demo and evaluation accounts cannot be deleted.',
    });
    return;
  }

  const db = getDb();

  try {
    db.exec('BEGIN IMMEDIATE');

    const result = db.prepare('DELETE FROM users WHERE id = ?').run(user.id);

    if (Number(result.changes) !== 1) {
      db.exec('ROLLBACK');
      res.status(404).json({
        error: 'ACCOUNT_NOT_FOUND',
        message: 'Account could not be found.',
      });
      return;
    }

    db.exec('COMMIT');

    res.json({
      message: 'Account deleted successfully.',
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if the transaction has already ended.
    }

    handleError(res, err);
  }
});

const profileUpdateSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  city: z.string().optional(),
  address: z
    .string()
    .trim()
    .max(240)
    .refine((val) => val.length === 0 || val.length >= 3, {
      message: 'Address must be empty or at least 3 characters',
    })
    .optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.coerce.number().positive().max(50000).optional(),
});

apiRouter.put('/profile', requireAuth, (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const body = profileUpdateSchema.parse(req.body);
    const cityMeta = body.city ? getCityMeta(body.city) : null;
    const nextCity = cityMeta ? cityMeta.name : user.city;
    const nextLat = cityMeta ? cityMeta.lat : user.lat;
    const nextLng = cityMeta ? cityMeta.lng : user.lng;
    const nextAddress =
      body.address !== undefined ? body.address.trim() : user.address;
    const nextDiet = body.diet ? normalizeDiet(body.diet) : user.diet;
    const nextAllergens = body.allergens ? normalizeAllergens(body.allergens) : user.allergens;
    const nextBudget = body.default_budget ? Math.round(body.default_budget) : user.default_budget;
    const nextName = body.name?.trim() || user.name;

    const db = getDb();
    db.prepare(`
      UPDATE users
      SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
      WHERE id = ?
    `).run(
      nextName,
      nextCity,
      nextAddress,
      nextLat,
      nextLng,
      nextDiet,
      JSON.stringify(nextAllergens),
      nextBudget,
      user.id
    );

    const updated = getUserById(user.id)!;
    res.json({ user: updated });
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// M2: COMMERCE API (Restaurants & Menus)
// =========================================================================
apiRouter.get('/restaurants', requireAuth, (req: AuthedRequest, res) => {
  try {
    const user = req.user!;
    const q = req.query;
    const dietParam = typeof q.diet === 'string' && q.diet ? normalizeDiet(q.diet) : undefined;
    const restaurants = searchRestaurants(user, {
      query: typeof q.search === 'string' ? q.search : typeof q.query === 'string' ? q.query : undefined,
      city: typeof q.city === 'string' && q.city !== 'all' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' && q.cuisine !== 'all' ? q.cuisine : undefined,
      diet: dietParam as Diet | undefined,
      veg_only: q.veg_only === 'true' || q.veg_only === '1',
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      max_eta_minutes: q.max_eta ? Number(q.max_eta) : q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      open_only: q.open_only === 'true' || q.open_only === '1',
      limit: q.limit ? Number(q.limit) : 120,
    });
    res.json({ restaurants, count: restaurants.length });
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.get('/restaurants/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const data = getRestaurantMenu(req.user!, String(req.params.id));
    res.json(data);
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.get('/restaurants/:id/menu', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const data = getRestaurantMenu(req.user!, String(req.params.id), {
      query: typeof q.search === 'string' ? q.search : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      max_total: q.max_total ? Number(q.max_total) : undefined,
      min_spice: q.min_spice ? Number(q.min_spice) : undefined,
      max_spice: q.max_spice ? Number(q.max_spice) : undefined,
      max_eta_minutes: q.max_eta ? Number(q.max_eta) : undefined,
      safe_only: q.safe_only === 'true' || q.safe_only === '1',
    });
    res.json(data);
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// M2: CART API
// =========================================================================
apiRouter.get('/cart', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(viewCart(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.post('/cart/items', requireAuth, (req: AuthedRequest, res) => {
  try {
    const schema = z.object({
      dish_id: z.string().min(1),
      quantity: z.coerce.number().int().min(1).max(50).optional().default(1),
      replace_cart: z.boolean().optional().default(false),
    });
    const body = schema.parse(req.body);
    const cart = addToCart(req.user!, body.dish_id, body.quantity, body.replace_cart);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.patch('/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const schema = z.object({
      quantity: z.coerce.number().int().min(0).max(50),
    });
    const body = schema.parse(req.body);
    const cart = updateCartItem(req.user!, String(req.params.dishId), body.quantity);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.delete('/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const cart = updateCartItem(req.user!, String(req.params.dishId), 0);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.delete('/cart', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(clearCart(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.post('/cart/preview', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(previewOrder(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// M2 + G3: ORDERS & LIVE SSE TRACKING
// =========================================================================
apiRouter.get('/orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json({ orders: listOrders(req.user!) });
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.post('/orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    const schema = z.object({
      confirmation_id: z.string().min(1),
      confirm_high_value: z.boolean().optional().default(false),
    });
    const body = schema.parse(req.body);
    const order = placeOrder(req.user!, body.confirmation_id, {
      confirmHighValue: body.confirm_high_value,
    });
    res.status(201).json(order);
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.get('/orders/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(trackOrder(req.user!, String(req.params.id)));
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.post('/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    res.json(cancelOrder(req.user!, String(req.params.id), reason));
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.post('/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(forceAdvanceOrder(req.user!, String(req.params.id)));
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.get('/orders/:id/stream', requireAuth, (req: AuthedRequest, res) => {
  try {
    const order = trackOrder(req.user!, String(req.params.id));

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: unknown) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent(order);
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
      res.end();
      return;
    }

    const unsubscribe = subscribeOrderUpdates(order.id, (updated) => {
      sendEvent(updated);
      if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
        cleanup();
        res.end();
      }
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(keepAlive);
      unsubscribe();
    };

    req.on('close', cleanup);
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// G2: PREFERENCE MEMORY
// =========================================================================
apiRouter.get('/preferences', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(getUserPreferences(req.user!));
  } catch (err) {
    handleError(res, err);
  }
});

// =========================================================================
// CHAT SESSION HISTORY
// =========================================================================
apiRouter.get('/chat/sessions', requireAuth, (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, title, messages_json, turn_count, created_at, updated_at
         FROM chat_sessions
         WHERE user_id = ?
         ORDER BY updated_at DESC
         LIMIT 20`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      sessions: rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        messages: JSON.parse(String(r.messages_json ?? '[]')),
        turn_count: Number(r.turn_count ?? 0),
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      })),
    });
  } catch (err) {
    handleError(res, err);
  }
});

apiRouter.delete('/chat/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?').run(
      String(req.params.id),
      req.user!.id
    );
    res.json({ deleted: true });
  } catch (err) {
    handleError(res, err);
  }
});
