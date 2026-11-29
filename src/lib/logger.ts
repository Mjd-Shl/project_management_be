import pino from "pino";
import { env } from "../config/env";

const runningTests =
  env.NODE_ENV === "test" ||
  process.env.NODE_TEST_CONTEXT !== undefined;

export const logger = pino({
  level: runningTests ? "silent" : env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
    ],
    censor: "[REDACTED]",
  },
});