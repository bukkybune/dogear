import type { FastifyInstance } from "fastify";
import {
  addJobUrlSchema,
  applicationIdParamsSchema,
  applicationMatchSchema,
  createApplicationSchema,
  eventParamsSchema,
  updateEventSchema,
  listApplicationsQuerySchema,
  updateApplicationSchema,
  updateStatusSchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { ApiError, notFound, parseInput } from "../errors";
import {
  addJobUrl,
  changeStatus,
  createApplication,
  deleteApplication,
  deleteEvent,
  getApplicationWithTimeline,
  listApplications,
  matchApplication,
  updateApplication,
  updateEvent,
} from "../services/applications";

// A malformed id can never match a row, so it is a 404 like any unknown id,
// not a 400 that would treat it differently from "someone else's".
function parseId(params: unknown): string {
  const result = applicationIdParamsSchema.safeParse(params);
  if (!result.success) throw notFound("Application not found.");
  return result.data.id;
}

function parseEventParams(params: unknown) {
  const result = eventParamsSchema.safeParse(params);
  if (!result.success) throw notFound("Timeline entry not found.");
  return result.data;
}

// Registered inside the protected plugin, so request.user is always set.
export async function applicationRoutes(app: FastifyInstance) {
  app.post("/applications", async (request, reply) => {
    const input = parseInput(createApplicationSchema, request.body);
    const application = await createApplication(db, request.user.id, input);
    return reply.status(201).send(application);
  });

  app.get("/applications", async (request) => {
    const query = parseInput(listApplicationsQuerySchema, request.query);
    return listApplications(db, request.user.id, query);
  });

  // Chrome extension: "is this page a job I saved?" A POST so the page's link
  // travels in the body, never in a URL that could reach a log.
  app.post("/applications/match", async (request) => {
    const input = parseInput(applicationMatchSchema, request.body);
    return matchApplication(db, request.user.id, input);
  });

  // Chrome extension: remember this page's address for the job (a POST, so
  // the address travels in the body, never in a URL that could reach a log).
  app.post("/applications/:id/urls", async (request) => {
    const id = parseId(request.params);
    const input = parseInput(addJobUrlSchema, request.body);
    return addJobUrl(db, request.user.id, id, input.url);
  });

  app.get("/applications/:id", async (request) => {
    const id = parseId(request.params);
    const result = await getApplicationWithTimeline(db, request.user.id, id);
    if (!result) throw notFound("Application not found.");
    return result;
  });

  app.patch("/applications/:id/status", async (request) => {
    const id = parseId(request.params);
    const input = parseInput(updateStatusSchema, request.body);
    return changeStatus(db, request.user.id, id, input);
  });

  // Timeline entries. Both return the application with its updated timeline.
  app.patch("/applications/:id/events/:eventId", async (request) => {
    const { id, eventId } = parseEventParams(request.params);
    const input = parseInput(updateEventSchema, request.body);
    return updateEvent(db, request.user.id, id, eventId, input);
  });

  app.delete("/applications/:id/events/:eventId", async (request) => {
    const { id, eventId } = parseEventParams(request.params);
    return deleteEvent(db, request.user.id, id, eventId);
  });

  app.patch("/applications/:id", async (request) => {
    const id = parseId(request.params);
    rejectStatusFields(request.body);
    const input = parseInput(updateApplicationSchema, request.body);
    return updateApplication(db, request.user.id, id, input);
  });

  app.delete("/applications/:id", async (request, reply) => {
    const id = parseId(request.params);
    await deleteApplication(db, request.user.id, id);
    return reply.status(204).send();
  });
}

// The schema would reject these as unknown fields anyway. This only gives
// the likely mistake a message that says where status changes go.
function rejectStatusFields(body: unknown) {
  if (typeof body !== "object" || body === null) return;
  const sent = ["currentStatus", "status"].filter((key) => key in body);
  if (sent.length === 0) return;
  throw new ApiError(
    400,
    "invalid_input",
    "Some fields are missing or invalid.",
    sent.map((path) => ({ path, message: "Change status with PATCH /applications/:id/status." })),
  );
}
