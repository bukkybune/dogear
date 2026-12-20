// Side-effect module for the browser app, which runs under a strict Content
// Security Policy (no 'unsafe-eval'). Import it FIRST, before anything that
// builds a schema: zod decides when each object schema is created whether to
// probe `new Function` for a faster code path, and that probe makes the
// browser report a CSP violation even though zod catches the error. Jitless
// mode skips the probe; validation results are the same.
//
// It imports only zod, so importing it cannot build a schema first.
import { z } from "zod";

z.config({ jitless: true });
