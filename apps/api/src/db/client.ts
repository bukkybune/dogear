import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

// One connection pool per process. The API stays stateless: the pool holds
// connections, not user data, so any number of API instances can run.
export const sql = postgres(env.DATABASE_URL, { max: 10 });

export const db = drizzle(sql, { schema });
export type Db = typeof db;
