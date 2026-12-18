import type { FastifyInstance } from "fastify";

// Every error response has the same shape:
//   { "error": { "code": "not_found", "message": "Application not found." } }
// so clients can branch on `code` and show `message`.

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// One generic message for every auth failure. Saying *why* a token failed
// (expired, bad signature, wrong project) only helps an attacker.
export const unauthorized = () => new ApiError(401, "unauthorized", "Sign in to continue.");

export function registerErrorHandlers(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply
        .status(error.statusCode)
        .send({ error: { code: error.code, message: error.message } });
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
