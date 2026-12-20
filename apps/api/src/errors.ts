import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import type { ApiErrorBody } from "@dogear/shared";

// Every error response has the same shape (ApiErrorBody in packages/shared):
//   { "error": { "code": "not_found", "message": "Application not found." } }
// so clients can branch on `code` and show `message`.

type FieldError = NonNullable<ApiErrorBody["error"]["fields"]>[number];

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly fields?: FieldError[],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Used both for "does not exist" and "belongs to someone else", so nobody can
// learn which ids are real.
export const notFound = (message = "Not found.") => new ApiError(404, "not_found", message);

// Route params (ids). A malformed id can never match a row: the same 404 as
// an unknown or foreign id, so nobody can tell them apart.
export function parseParams<T>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
  params: unknown,
  what: string,
): T {
  const result = schema.safeParse(params);
  if (!result.success) throw notFound(`${what} not found.`);
  return result.data;
}

// Validate untrusted input (body, query, params) with a schema from
// packages/shared. Returns typed data or throws a 400 listing each bad field.
export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  throw new ApiError(
    400,
    "invalid_input",
    "Some fields are missing or invalid.",
    result.error.issues.map((issue) => ({
      // Unknown keys (e.g. a userId in the body) are reported by name.
      path:
        issue.code === "unrecognized_keys" ? issue.keys.join(", ") : issue.path.join(".") || "(body)",
      message: issue.code === "unrecognized_keys" ? "Not an allowed field." : issue.message,
    })),
  );
}

// One generic message for every auth failure. Saying *why* a token failed
// (expired, bad signature, wrong project) only helps an attacker.
export const unauthorized = () => new ApiError(401, "unauthorized", "Sign in to continue.");

export function registerErrorHandlers(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      const body: ApiErrorBody = {
        error: { code: error.code, message: error.message, ...(error.fields && { fields: error.fields }) },
      };
      return reply.status(error.statusCode).send(body);
    }

    // Fastify's own client errors (malformed JSON, body too large, ...).
    const status =
      typeof error === "object" && error !== null && "statusCode" in error
        ? Number(error.statusCode)
        : 500;
    if (status >= 400 && status < 500) {
      return reply
        .status(status)
        .send({ error: { code: "bad_request", message: "The request could not be read." } });
    }

    // Anything else is our bug. Log the details; never send them.
    request.log.error({ err: error }, "unhandled error");
    return reply
      .status(500)
      .send({ error: { code: "internal", message: "Something went wrong on our side." } });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: { code: "not_found", message: "Not found." } }),
  );
}
