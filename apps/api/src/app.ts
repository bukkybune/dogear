import Fastify, { type FastifyServerOptions } from "fastify";

// Builds the app without starting it. Tests import this and send requests
// with app.inject(), so they never need a real port.
export function buildApp(options: FastifyServerOptions = {}) {
  const app = Fastify(options);

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
