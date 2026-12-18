import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Copy apps/api/.env.example to .env.");

// One connection pool per process. The API stays stateless: the pool holds
// connections, not user data, so any number of API instances can run.
const sql = postgres(url, { max: 10 });

export const db = drizzle(sql, { schema });
export type Db = typeof db;
