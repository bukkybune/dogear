import { env } from "./env";
import { buildApp } from "./app";

const app = buildApp({ logger: true });

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
