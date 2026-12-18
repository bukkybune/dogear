import type { FastifyServerOptions } from "fastify";

// Paths removed from every log line before it is written. Fastify's default
// request log does not include headers today, but redacting explicitly keeps
// tokens out even if someone later logs headers (a more detailed request
// serializer, or `request.log.info({ headers: request.headers })`).
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
];

export const loggerOptions = {
  level: "info",
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
} satisfies FastifyServerOptions["logger"];
