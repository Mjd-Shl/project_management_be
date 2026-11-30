import { after, test } from "node:test";
import request from "supertest";
import app from "../src/app";
import { prisma } from "../src/services/database";

after(async () => {
  await prisma.$disconnect();
});

test("an unknown route returns 404 with the agreed error body", async () => {
  await request(app)
    .get("/api/v1/missing")
    .expect(404)
    .expect({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
});

test("an invalid detail value returns 400 with a field message", async () => {
  await request(app)
    .get("/api/v1/health?detail=wrong")
    .expect(400)
    .expect({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        fields: {
          detail: "Choose brief or full",
        },
      },
    });
});

test("health returns 200 when the database responds", async () => {
  await request(app)
    .get("/api/v1/health")
    .expect(200)
    .expect({
      status: "ok",
      database: "up",
    });
});

test("invalid JSON returns 400 with the agreed error body", async () => {
  await request(app)
    .post("/api/v1/health")
    .set("Content-Type", "application/json")
    .send("{invalid}")
    .expect(400)
    .expect({
      error: {
        code: "INVALID_JSON",
        message: "Invalid JSON body",
      },
    });
});

test("oversized JSON returns 413 with the agreed error body", async () => {
  await request(app)
    .post("/api/v1/health")
    .send({
      data: "a".repeat(110 * 1024),
    })
    .expect(413)
    .expect({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large",
      },
    });
});

test("full health details include database response time", async () => {
  await request(app)
    .get("/api/v1/health?detail=full")
    .expect(200)
    .expect((res) => {
      if (
        res.body.status !== "ok" ||
        res.body.database !== "up" ||
        typeof res.body.responseTimeMs !== "number" ||
        res.body.responseTimeMs < 0
      ) {
        throw new Error("Invalid full health response");
      }
    });
});