import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.js';
import { getCityMeta } from '../shared/cities.js';
import { normalizeAllergens, normalizeDiet } from '../shared/guardrails.js';
import type { Diet, UserProfile } from '../shared/types.js';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
let warnedSecret = false;

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (!warnedSecret) {
    console.warn(
      '[auth] JWT_SECRET not set (or <16 chars). Using ephemeral random secret for this process.'
    );
    warnedSecret = true;
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
  is_eval: boolean;
}

export function signUserToken(user: Pick<UserProfile, 'id' | 'email' | 'is_eval'>): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    is_eval: user.is_eval,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '30d' });
}

export function verifyUserToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthTokenPayload;
    if (!decoded || typeof decoded.sub !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function rowToUserProfile(row: Record<string, unknown>): UserProfile {
  let allergens: string[] = [];
  try {
    allergens = JSON.parse(String(row.allergens_json ?? '[]'));
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: normalizeAllergens(allergens),
    default_budget: Number(row.default_budget ?? 500),
    is_eval: Number(row.is_eval ?? 0) === 1,
    created_at: String(row.created_at),
  };
}

export function getUserById(userId: string): UserProfile | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  // Allow query token for browser EventSource SSE endpoints
  if (typeof req.query.token === 'string' && req.query.token.trim().length > 0) {
    return req.query.token.trim();
  }
  return null;
}

export function authenticateBearer(token: string | null): UserProfile | null {
  if (!token) return null;
  const payload = verifyUserToken(token);
  if (!payload) return null;
  return getUserById(payload.sub);
}

export interface AuthedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = authenticateBearer(token);
  if (!user || !token) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Valid Bearer token required. Sign in or call POST /api/eval/token.',
    });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

export function createUserAccount(input: {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  lat?: number;
  lng?: number;
  diet?: Diet | string;
  allergens?: string[];
  default_budget?: number;
  is_eval?: boolean;
}): { user: UserProfile; token: string } {
  const db = getDb();
  const cityMeta = getCityMeta(input.city);
  const id = `user_${crypto.randomBytes(8).toString('hex')}`;
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget =
    typeof input.default_budget === 'number' && Number.isFinite(input.default_budget) && input.default_budget > 0
      ? Math.round(input.default_budget)
      : 500;
  const lat = typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : cityMeta.lat;
  const lng = typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : cityMeta.lng;
  // Never invent a fake delivery address for real users; only synthetic eval accounts
  // get a city-center fallback when the automated contract omits `address`.
  const address =
    input.address !== undefined
      ? input.address.trim()
      : input.is_eval
        ? cityMeta.defaultAddress
        : '';
  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(input.password, 10);

  db.prepare(`
    INSERT INTO users
      (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.email.toLowerCase().trim(),
    passwordHash,
    input.name.trim(),
    cityMeta.name,
    address,
    lat,
    lng,
    diet,
    JSON.stringify(allergens),
    budget,
    input.is_eval ? 1 : 0,
    now
  );

  const user = getUserById(id)!;
  const token = signUserToken(user);
  return { user, token };
}

export function createEvalUser(profile: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
  name?: string;
  lat?: number;
  lng?: number;
}): { user: UserProfile; token: string } {
  const rand = crypto.randomBytes(6).toString('hex');
  return createUserAccount({
    email: `eval-${rand}@eval.twiggy.local`,
    password: crypto.randomBytes(16).toString('hex'),
    name: profile.name?.trim() || `Eval User ${rand.slice(0, 4)}`,
    city: profile.city ?? 'Bengaluru',
    address: profile.address,
    lat: profile.lat,
    lng: profile.lng,
    diet: profile.diet ?? 'nonveg',
    allergens: profile.allergens ?? [],
    default_budget: profile.budget ?? 500,
    is_eval: true,
  });
}
