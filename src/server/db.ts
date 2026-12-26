import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getCityMeta } from '../shared/cities.js';
import { sanitizeUntrustedText } from '../shared/injectionGuard.js';

let dbInstance: DatabaseSync | null = null;

function resolveDbPath(): string {
  const configured = process.env.DATABASE_PATH ?? './data/twiggy.db';
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

function resolveDataDir(): string {
  return path.resolve(process.cwd(), 'data');
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = resolveDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDatabaseIfNeeded(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      address TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL DEFAULT 'nonveg',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      default_budget INTEGER NOT NULL DEFAULT 500,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      safe_description TEXT NOT NULL,
      injection_detected INTEGER NOT NULL DEFAULT 0,
      injection_flags_json TEXT NOT NULL DEFAULT '[]',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL DEFAULT 1,
      price_band INTEGER NOT NULL DEFAULT 2
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level INTEGER NOT NULL DEFAULT 2,
      allergens_json TEXT NOT NULL DEFAULT '[]',
      price INTEGER NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      added_at TEXT NOT NULL,
      PRIMARY KEY (user_id, dish_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_confirmations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      cart_hash TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      requires_high_value_confirmation INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      confirmation_id TEXT UNIQUE NOT NULL,
      status_history_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      next_status_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      messages_json TEXT NOT NULL DEFAULT '[]',
      last_preview_turn INTEGER,
      turn_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_price ON dishes(price);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id);
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at DESC);
  `);
}

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export function seedDatabaseIfNeeded(db: DatabaseSync, force = false): {
  restaurants: number;
  dishes: number;
  demoUsers: number;
} {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number };
  if (!force && countRow.c >= 120) {
    const dishCount = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_eval = 0').get() as { c: number }).c;
    return { restaurants: countRow.c, dishes: dishCount, demoUsers: userCount };
  }

  const dataDir = resolveDataDir();
  const restaurantsRaw = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf8')
  ) as RawRestaurant[];
  const dishesRaw = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf8')
  ) as RawDish[];

  const insertRestaurant = db.prepare(`
    INSERT OR REPLACE INTO restaurants
      (id, name, city, cuisine, description, safe_description, injection_detected, injection_flags_json, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDish = db.prepare(`
    INSERT OR REPLACE INTO dishes
      (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurantsRaw) {
      const sanitized = sanitizeUntrustedText(r.description);
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        sanitized.safeText,
        sanitized.injectionDetected ? 1 : 0,
        JSON.stringify(sanitized.flags),
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishesRaw) {
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Seed 3 convenient demo accounts (password documented in README)
  const demoUsers = [
    {
      id: 'user_demo_veg',
      email: 'arjun.veg@twiggy.demo',
      name: 'Arjun Nair',
      city: 'Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      default_budget: 400,
    },
    {
      id: 'user_demo_jain',
      email: 'meera.jain@twiggy.demo',
      name: 'Meera Shah',
      city: 'Mumbai',
      diet: 'jain',
      allergens: ['gluten'],
      default_budget: 500,
    },
    {
      id: 'user_demo_nonveg',
      email: 'karthik@twiggy.demo',
      name: 'Karthik Reddy',
      city: 'Chennai',
      diet: 'nonveg',
      allergens: ['shellfish'],
      default_budget: 600,
    },
  ];

  const passwordHash = bcrypt.hashSync('twiggy123', 10);
  const now = new Date().toISOString();
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users
      (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  for (const u of demoUsers) {
    const city = getCityMeta(u.city);
    insertUser.run(
      u.id,
      u.email,
      passwordHash,
      u.name,
      city.name,
      city.defaultAddress,
      city.lat,
      city.lng,
      u.diet,
      JSON.stringify(u.allergens),
      u.default_budget,
      now
    );
  }

  // Seed 2 realistic past orders for Arjun so G2 preference memory shines immediately!
  const existingOrders = (
    db.prepare('SELECT COUNT(*) as c FROM orders WHERE user_id = ?').get('user_demo_veg') as {
      c: number;
    }
  ).c;
  if (existingOrders === 0) {
    const pastTime1 = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
    const pastTime2 = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const items = [
      {
        dish_id: 'D0006',
        name: 'Medu Vada',
        restaurant_id: 'R001',
        restaurant_name: 'Chaat Hub 1',
        veg_type: 'veg',
        jain_friendly: true,
        spice_level: 2,
        allergens: [],
        unit_price: 343,
        quantity: 1,
        line_total: 343,
        prep_minutes: 18,
      },
    ];
    const insertOrder = db.prepare(`
      INSERT OR IGNORE INTO orders
        (id, user_id, restaurant_id, restaurant_name, status, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, confirmation_id, status_history_json, created_at, updated_at, next_status_at)
      VALUES (?, ?, ?, ?, 'DELIVERED', ?, 343, 35, 17, 395, 32, ?, ?, ?, ?, ?, NULL)
    `);
    const city = getCityMeta('Bengaluru');
    for (const [idx, ts] of [pastTime1, pastTime2].entries()) {
      const history = JSON.stringify([
        { status: 'PLACED', at: ts, note: 'Order confirmed' },
        { status: 'ACCEPTED', at: ts, note: 'Restaurant accepted' },
        { status: 'PREPARING', at: ts, note: 'Kitchen is preparing your food' },
        { status: 'OUT_FOR_DELIVERY', at: ts, note: 'Delivery partner picked up' },
        { status: 'DELIVERED', at: ts, note: 'Delivered safely' },
      ]);
      insertOrder.run(
        `ORD-DEMO-${idx + 1}`,
        'user_demo_veg',
        'R001',
        'Chaat Hub 1',
        JSON.stringify(items),
        city.defaultAddress,
        `cfm_demo_${idx + 1}`,
        history,
        ts,
        ts
      );
    }
  }

  return {
    restaurants: restaurantsRaw.length,
    dishes: dishesRaw.length,
    demoUsers: demoUsers.length,
  };
}
