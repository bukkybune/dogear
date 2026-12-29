import Fastify, { type FastifyServerOptions } from "fastify";
import { authenticate } from "./auth/authenticate";
import { registerErrorHandlers } from "./errors";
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

// Builds the app without starting it. Tests import this and send requests
// with app.inject(), so they never need a real port. The people-search
// provider comes from the environment (see people/provider.ts).
export function buildApp(options: FastifyServerOptions = {}, peopleProvider: PeopleProvider | null = selectPeopleProvider()) {
  const app = Fastify(options);
  registerErrorHandlers(app);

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
  });

  return app;
}
