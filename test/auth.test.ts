import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import request from "supertest";
import * as argon2 from "argon2";
import app from "../src/app";
import { prisma } from "../src/services/database";
import { hashRefreshToken } from "../src/lib/tokens";

const prefix = `auth-test-${randomUUID()}`;
const password = "TestPassword123";

function makeEmail() {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function registerUser(email = makeEmail()) {
  return request(app)
    .post("/api/v1/auth/register")
    .send({
      name: "Test User",
      email,
      password,
    })
    .expect(201);
}

function getCookie(response: {
  headers: Record<string, unknown>;
}): string {
  const cookies = response.headers["set-cookie"];

  assert.ok(Array.isArray(cookies));

  return cookies[0].split(";")[0];
}

function getToken(cookie: string): string {
  return cookie.slice("refreshToken=".length);
}

after(async () => {
  try {
    await prisma.user.deleteMany({
      where: {
        email: { startsWith: prefix },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

test("register creates a user and sets a secure refresh cookie", async () => {
  const response = await registerUser();

  assert.ok(response.body.data.accessToken);
  assert.ok(response.body.data.user.id);
  assert.equal(response.body.data.user.passwordHash, undefined);

  const cookies = response.headers["set-cookie"];

  assert.match(String(cookies), /HttpOnly/i);
  assert.match(String(cookies), /Secure/i);
  assert.match(String(cookies), /SameSite=Lax/i);
  assert.match(String(cookies), /Max-Age=604800/i);

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: response.body.data.user.id },
  });

  assert.notEqual(user.passwordHash, password);
  assert.ok(await argon2.verify(user.passwordHash, password));

  const token = getToken(getCookie(response));

  const storedToken = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(token) },
  });

  assert.ok(storedToken);
});

test("login succeeds with correct credentials", async () => {
  const email = makeEmail();

  await registerUser(email);

  const response = await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password })
    .expect(200);

  assert.ok(response.body.data.accessToken);
  assert.equal(response.body.data.user.email, email);
  assert.ok(getCookie(response));
});

test("login rejects an incorrect password", async () => {
  const email = makeEmail();

  await registerUser(email);

  await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password: "WrongPassword" })
    .expect(401);
});

test("register rejects duplicate email", async () => {
  const email = makeEmail();

  await registerUser(email);

  const response = await request(app)
    .post("/api/v1/auth/register")
    .send({ name: "Test User", email, password })
    .expect(409);

  assert.equal(response.body.error.code, "EMAIL_TAKEN");
  assert.ok(response.body.error.fields.email);
});

test("register rejects passwords shorter than eight characters", async () => {
  const response = await request(app)
    .post("/api/v1/auth/register")
    .send({
      name: "Test User",
      email: makeEmail(),
      password: "123",
    })
    .expect(400);

  assert.ok(response.body.error.fields.password);
});

test("refresh rejects an expired token", async () => {
  const registration = await registerUser();
  const cookie = getCookie(registration);

  await prisma.refreshToken.update({
    where: {
      tokenHash: hashRefreshToken(getToken(cookie)),
    },
    data: {
      expiresAt: new Date(Date.now() - 1000),
    },
  });

  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", cookie)
    .expect(401);
});

test("refresh rotates tokens and reuse revokes all sessions", async () => {
  const email = makeEmail();
  const registration = await registerUser(email);
  const oldCookie = getCookie(registration);

  const login = await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password })
    .expect(200);

  const otherCookie = getCookie(login);

  const refreshed = await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", oldCookie)
    .expect(200);

  const newCookie = getCookie(refreshed);

  assert.notEqual(newCookie, oldCookie);
  assert.ok(refreshed.body.data.accessToken);

  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", oldCookie)
    .expect(401);

  const activeTokens = await prisma.refreshToken.count({
    where: {
      userId: registration.body.data.user.id,
      revokedAt: null,
    },
  });

  assert.equal(activeTokens, 0);

  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", newCookie)
    .expect(401);

  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", otherCookie)
    .expect(401);
});

test("logout revokes the refresh token and clears the cookie", async () => {
  const registration = await registerUser();
  const cookie = getCookie(registration);

  const response = await request(app)
    .post("/api/v1/auth/logout")
    .set("Cookie", cookie)
    .expect(200);

  assert.match(
    String(response.headers["set-cookie"]),
    /refreshToken=;/
  );

  const storedToken = await prisma.refreshToken.findUniqueOrThrow({
    where: {
      tokenHash: hashRefreshToken(getToken(cookie)),
    },
  });

  assert.ok(storedToken.revokedAt);

  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", cookie)
    .expect(401);
});

test("user can view and update their profile but cannot change email", async () => {
  const registration = await registerUser();
  const accessToken = registration.body.data.accessToken;

  await request(app)
    .get("/api/v1/me")
    .expect(401);

  await request(app)
    .get("/api/v1/me")
    .set("Authorization", `Bearer ${accessToken}`)
    .expect(200);

  const response = await request(app)
    .patch("/api/v1/me")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({
      name: "Updated Name",
      emailNotifications: false,
    })
    .expect(200);

  assert.equal(response.body.data.name, "Updated Name");
  assert.equal(response.body.data.emailNotifications, false);

  await request(app)
    .patch("/api/v1/me")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({ email: "another@example.com" })
    .expect(400);
});

test("login is limited to five attempts per minute", async () => {
  // Three login attempts were made by the previous tests.
  for (let i = 0; i < 2; i++) {
    await request(app)
      .post("/api/v1/auth/login")
      .send({
        email: makeEmail(),
        password,
      })
      .expect(401);
  }

  await request(app)
    .post("/api/v1/auth/login")
    .send({
      email: makeEmail(),
      password,
    })
    .expect(429);
});