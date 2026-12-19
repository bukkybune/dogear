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

// Errors are logged by structure only. A message can hold user data: a
// DrizzleQueryError's message and stack repeat the query parameters (an
// employer name, a note), and a Postgres error's detail can say "Failing row
// contains (...)". So keep the type, the Postgres error code, the schema names
// it points at, and the stack frames, and drop every message, detail, query and
// parameter. Debugging a 500 then starts from the code, the constraint and the
// line number, which is usually enough; reproduce locally for the rest.
const SAFE_DB_FIELDS = ["code", "constraint_name", "table_name", "column_name", "schema_name"] as const;
const MAX_CAUSE_DEPTH = 3;

// Fastify's types require message and stack, so they are kept in safe form.
type SafeError = {
  [key: string]: unknown;
  type: string;
  message: "[omitted]";
  stack: string;
  cause?: SafeError;
};

export function safeError(error: unknown, depth = 0): SafeError {
  if (!(error instanceof Error)) {
    return { type: error === null ? "null" : typeof error, message: "[omitted]", stack: "" };
  }
  const safe: SafeError = {
    type: error.constructor?.name || error.name || "Error",
    message: "[omitted]",
    // Only the "    at ..." lines: the first line of a stack is the message,
    // and Drizzle appends "caused by: <message>" lines too.
    stack: (error.stack ?? "")
      .split("\n")
      .filter((line) => /^\s+at /.test(line))
      .join("\n"),
  };
  for (const field of SAFE_DB_FIELDS) {
    const value = (error as unknown as Record<string, unknown>)[field];
    if (typeof value === "string") safe[field] = value;
  }
  if (error.cause !== undefined && depth < MAX_CAUSE_DEPTH) safe.cause = safeError(error.cause, depth + 1);
  return safe;
}

export const loggerOptions = {
  level: "info",
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  serializers: { err: safeError, error: safeError },
  hooks: {
    // log.error(error) with no message makes pino use error.message as the
    // line's msg, which the serializer never sees. Give it a fixed one.
    logMethod(args, method) {
      if (args[0] instanceof Error && typeof args[1] !== "string") {
        return method.apply(this, [{ err: args[0] }, "error logged without a message"]);
      }
      return method.apply(this, args);
    },
  },
} satisfies FastifyServerOptions["logger"];
