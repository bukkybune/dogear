import type { FastifyInstance } from "fastify";
import {
  calendarItemParamsSchema,
  calendarQuerySchema,
  createCalendarEventSchema,
  createCategorySchema,
  updateCalendarEventSchema,
  updateCategorySchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { parseInput, parseParams } from "../errors";
import {
  createCategory,
  createEvent,
  deleteCategory,
  deleteEvent,
  getCalendar,
  listCategories,
  updateCategory,
  updateEvent,
} from "../services/calendar";

// Registered inside the protected plugin, so request.user is always set.
// Bodies, query strings and path values are never logged (see logger.ts).
export async function calendarRoutes(app: FastifyInstance) {
  app.get("/calendar", async (request) => {
    const { from, to } = parseInput(calendarQuerySchema, request.query);
    return getCalendar(db, request.user.id, from, to);
  });

  app.post("/calendar/events", async (request, reply) => {
    const input = parseInput(createCalendarEventSchema, request.body);
    return reply.status(201).send(await createEvent(db, request.user.id, input));
  });

  app.patch("/calendar/events/:id", async (request) => {
    const { id } = parseParams(calendarItemParamsSchema, request.params, "Event");
    const input = parseInput(updateCalendarEventSchema, request.body);
    return updateEvent(db, request.user.id, id, input);
  });

  app.delete("/calendar/events/:id", async (request, reply) => {
    const { id } = parseParams(calendarItemParamsSchema, request.params, "Event");
    await deleteEvent(db, request.user.id, id);
    return reply.status(204).send();
  });

  app.get("/calendar/categories", async (request) => listCategories(db, request.user.id));

  app.post("/calendar/categories", async (request, reply) => {
    const input = parseInput(createCategorySchema, request.body);
    return reply.status(201).send(await createCategory(db, request.user.id, input));
  });

  app.patch("/calendar/categories/:id", async (request) => {
    const { id } = parseParams(calendarItemParamsSchema, request.params, "Category");
    const input = parseInput(updateCategorySchema, request.body);
    return updateCategory(db, request.user.id, id, input);
  });

  app.delete("/calendar/categories/:id", async (request, reply) => {
    const { id } = parseParams(calendarItemParamsSchema, request.params, "Category");
    await deleteCategory(db, request.user.id, id);
    return reply.status(204).send();
  });
}
