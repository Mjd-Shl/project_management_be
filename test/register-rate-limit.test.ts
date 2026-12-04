import { test } from "node:test";
import request from "supertest";
import app from "../src/app";

test("registration returns 429 on the 11th attempt from the same IP", async () => {
  for (let attempt = 1; attempt <= 10; attempt++) {
    await request(app)
      .post("/api/v1/auth/register")
      .send({})
      .expect(400);
  }

  const response = await request(app)
    .post("/api/v1/auth/register")
    .send({})
    .expect(429);

  // Check that the response came from the rate limiter.
  if (response.body.error.code !== "RATE_LIMIT_EXCEEDED") {
    throw new Error("Expected RATE_LIMIT_EXCEEDED");
  }
});