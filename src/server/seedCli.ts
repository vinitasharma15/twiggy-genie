import 'dotenv/config';
import { getDb, seedDatabaseIfNeeded } from './db.js';

const db = getDb();
const res = seedDatabaseIfNeeded(db, true);
console.log(
  `[seed] Done: ${res.restaurants} restaurants, ${res.dishes} dishes, ${res.demoUsers} demo users.`
);
