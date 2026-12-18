import { z } from "zod";

// Read and check the API's env once, at startup. A missing or malformed value
// stops the server with a clear message instead of failing on the first
// request. Only variable names are printed, never values.
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  // Localhost by default so the dev server is not reachable from your network.
  // Deployments (containers) set HOST=0.0.0.0.
  HOST: z.string().default("127.0.0.1"),
  SUPABASE_URL: z
    .url()
    .refine((u) => u.startsWith("https://"), "must start with https://")
    .transform((u) => u.replace(/\/$/, "")),
  DATABASE_URL: z.string().min(1),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid API environment (check apps/api/.env):\n${problems}`);
}

export const env = parsed.data;
