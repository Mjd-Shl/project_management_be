import { test } from "node:test";
import { createRequire } from "node:module";
import request from "supertest";

process.env.DATABASE_URL =
  "postgresql://test:test@127.0.0.1:1/test";

const load = createRequire(__filename);

const { default: app } = load("../src/app") as typeof import("../src/app");

const { prisma } = load("../src/services/database") as typeof import("../src/services/database");

test("health returns 503 when the database is unavailable", async () => {
  try {
    await request(app)
      .get("/api/v1/health")
      .expect(503)
      .expect({
        status: "error",
        database: "down",
      });
  } finally {
    await prisma.$disconnect();
  }
});