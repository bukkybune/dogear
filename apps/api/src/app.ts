import Fastify, { type FastifyRequest, type FastifyServerOptions } from "fastify";
import rateLimit from "@fastify/rate-limit";
import { selectAuthAdmin, type AuthAdmin } from "./auth/admin";
import { authenticate } from "./auth/authenticate";
import { ApiError, registerErrorHandlers } from "./errors";
import { accountRoutes } from "./routes/account";
import { activityRoutes } from "./routes/activity";
import { analyticsRoutes } from "./routes/analytics";
import { applicationRoutes } from "./routes/applications";
import { authorizationRoutes } from "./routes/authorization";
import { calendarRoutes } from "./routes/calendar";
import { interviewRoutes } from "./routes/interviews";
import { meRoutes } from "./routes/me";
import { outreachRoutes } from "./routes/outreach";
import { peopleSuggestionRoutes } from "./routes/people-suggestions";
import { selectPeopleProvider, type PeopleProvider } from "./people/provider";

// Services the routes call out to. Each comes from the environment unless a
// test passes its own (null means "not configured").
export type AppDeps = { peopleProvider?: PeopleProvider | null; authAdmin?: AuthAdmin | null };

// Who a rate limit counts: the signed-in user (the limiter runs after
// authentication), else the client address.
const rateLimitKey = (request: FastifyRequest) => {
  const user = (request as { user?: { id: string } | null }).user;
  return user?.id ? `user:${user.id}` : `ip:${request.ip}`;
};

// Builds the app without starting it. Tests import this and send requests
// with app.inject(), so they never need a real port.
export function buildApp(options: FastifyServerOptions = {}, deps: AppDeps = {}) {
  const peopleProvider = "peopleProvider" in deps ? (deps.peopleProvider ?? null) : selectPeopleProvider();
  const authAdmin = "authAdmin" in deps ? (deps.authAdmin ?? null) : selectAuthAdmin();
  const app = Fastify(options);
  registerErrorHandlers(app);

  // Rate limits, per route that sets one (in memory: they reset on restart).
  // As a preHandler, so a protected route counts per user, not per address.
  // Over the limit: 429 in the app's error shape, with a Retry-After header.
  app.register(rateLimit, {
    global: false,
    hook: "preHandler",
    keyGenerator: rateLimitKey,
    errorResponseBuilder: () => new ApiError(429, "rate_limited", "Too many requests. Wait a moment and try again."),
  });

  // Public routes.
  app.get("/health", async () => ({ status: "ok" }));

  // Protected routes. Fastify plugins are encapsulated: the hook added here
  // applies to every route registered inside this plugin and nothing outside
  // it, so a new protected route cannot forget to authenticate.
  app.register(async (protectedApp) => {
    protectedApp.decorateRequest("user", null as never);
    protectedApp.addHook("onRequest", authenticate);
    await protectedApp.register(meRoutes);
    await protectedApp.register(applicationRoutes);
    await protectedApp.register(interviewRoutes);
    await protectedApp.register(authorizationRoutes);
    await protectedApp.register(calendarRoutes);
    await protectedApp.register(outreachRoutes);
    await protectedApp.register(activityRoutes);
    await protectedApp.register(analyticsRoutes);
    await protectedApp.register(peopleSuggestionRoutes(peopleProvider));
    await protectedApp.register(accountRoutes(authAdmin));
  });

  return app;
}
