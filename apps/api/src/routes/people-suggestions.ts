import type { FastifyInstance } from "fastify";
import { applicationIdParamsSchema, peopleSuggestionsBodySchema } from "@dogear/shared";
import { db } from "../db/client";
import { notFound, parseInput } from "../errors";
import { monthlyLookupCap, type PeopleProvider } from "../people/provider";
import { ProviderFailure, suggestPeople } from "../services/people-suggestions";

// POST /applications/:id/people-suggestions ("Suggest people"). Registered
// inside the protected plugin, so request.user is always set. The provider is
// chosen once, in buildApp. Logs carry counts, status, duration and cost only:
// never a name, title, link, query or the provider's own error text.
export function peopleSuggestionRoutes(provider: PeopleProvider | null) {
  return async (app: FastifyInstance) => {
    app.post("/applications/:id/people-suggestions", async (request) => {
      const parsed = applicationIdParamsSchema.safeParse(request.params);
      if (!parsed.success) throw notFound("Application not found.");
      parseInput(peopleSuggestionsBodySchema, request.body ?? {});
      const started = Date.now();
      try {
        const { body, stats } = await suggestPeople(db, request.user.id, parsed.data.id, provider, monthlyLookupCap());
        request.log.info({ peopleSuggestions: { status: "ok", ...stats, durationMs: Date.now() - started } }, "people suggestions");
        return body;
      } catch (error) {
        if (error instanceof ProviderFailure) {
          request.log.warn(
            { peopleSuggestions: { status: "failed", reason: error.reason, searches: error.searches, durationMs: Date.now() - started } },
            "people suggestions",
          );
        }
        throw error;
      }
    });
  };
}
