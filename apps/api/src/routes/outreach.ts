import type { FastifyInstance } from "fastify";
import {
  applicationIdParamsSchema,
  createPersonSchema,
  createTouchSchema,
  linkPersonSchema,
  peopleQuerySchema,
  personIdParamsSchema,
  personParamsSchema,
  touchParamsSchema,
  updatePersonSchema,
  updateTouchSchema,
} from "@dogear/shared";
import { db } from "../db/client";
import { parseInput, parseParams } from "../errors";
import { createPerson, createTouch, deleteTouch, linkPerson, listKnownPeople, removePersonFromJob, updatePerson, updateTouch } from "../services/outreach";

// Outreach: people contacted about a job. Registered inside the protected
// plugin, so request.user is always set; the user id comes only from there.
export async function outreachRoutes(app: FastifyInstance) {
  // A new person, or { personId } to link someone already added.
  app.post("/applications/:id/people", async (request, reply) => {
    const { id } = parseParams(applicationIdParamsSchema, request.params, "Application");
    const body = request.body;
    if (typeof body === "object" && body !== null && "personId" in body) {
      const { personId } = parseInput(linkPersonSchema, body);
      return reply.status(201).send(await linkPerson(db, request.user.id, id, personId));
    }
    const input = parseInput(createPersonSchema, body);
    return reply.status(201).send(await createPerson(db, request.user.id, id, input));
  });

  app.get("/people", async (request) => {
    const { company } = parseInput(peopleQuerySchema, request.query);
    return { people: await listKnownPeople(db, request.user.id, company) };
  });

  app.patch("/people/:id", async (request) => {
    const { id } = parseParams(personIdParamsSchema, request.params, "Person");
    const input = parseInput(updatePersonSchema, request.body);
    return updatePerson(db, request.user.id, id, input);
  });

  app.post("/people/:id/touches", async (request, reply) => {
    const { id } = parseParams(personIdParamsSchema, request.params, "Person");
    const input = parseInput(createTouchSchema, request.body);
    return reply.status(201).send(await createTouch(db, request.user.id, id, input));
  });

  app.patch("/people/:id/touches/:touchId", async (request) => {
    const { id, touchId } = parseParams(touchParamsSchema, request.params, "Entry");
    const input = parseInput(updateTouchSchema, request.body);
    return updateTouch(db, request.user.id, id, touchId, input);
  });

  app.delete("/people/:id/touches/:touchId", async (request, reply) => {
    const { id, touchId } = parseParams(touchParamsSchema, request.params, "Entry");
    await deleteTouch(db, request.user.id, id, touchId);
    return reply.status(204).send();
  });

  app.delete("/applications/:id/people/:personId", async (request, reply) => {
    const { id, personId } = parseParams(personParamsSchema, request.params, "Person");
    await removePersonFromJob(db, request.user.id, id, personId);
    return reply.status(204).send();
  });
}
