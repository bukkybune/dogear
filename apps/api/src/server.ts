import { env } from "./env";
import { buildApp } from "./app";
import { loggerOptions } from "./logger";

const app = buildApp({ logger: loggerOptions });

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
