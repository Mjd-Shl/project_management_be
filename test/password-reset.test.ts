import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID, createHash } from "node:crypto";
import request from "supertest";
import app from "../src/app";
import { prisma } from "../src/services/database";
import {
  setTestMailSender,
  type EmailMessage,
} from "../src/services/mail";

const prefix = `reset-test-${randomUUID()}`;
const password = "TestPassword123";
const newPassword = "NewPassword456";

const emails: EmailMessage[] = [];

setTestMailSender(async (message) => {
  emails.push(message);
});

function makeEmail() {
  return `${prefix}-${randomUUID()}@example.com`;
}

function hashToken(token: string) {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

async function registerUser() {
  const email = makeEmail();

  const response = await request(app)
    .post("/api/v1/auth/register")
    .send({
      name: "Reset Test",
      email,
      password,
    })
    .expect(201);

  return {
    email,
    id: response.body.data.user.id as string,
  };
}

async function getResetToken(email: string) {
  await request(app)
    .post("/api/v1/auth/forgot-password")
    .send({ email })
    .expect(200);

  const message = emails
    .filter((item) => item.to === email)
    .at(-1);

  assert.ok(message);

  const match = message.text.match(
    /[?&]token=([a-f0-9]{64})/
  );

   assert.ok(match);

  const token = match[1];

  assert.ok(token);
  assert.ok(message.html.includes(token));

  return token;
}

after(async () => {
  setTestMailSender();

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

test("forgot password returns the same response for known and unknown emails", async () => {
  const user = await registerUser();

  await prisma.user.update({
    where: { id: user.id },
    data: { emailNotifications: false },
  });

  const before = emails.length;

  const known = await request(app)
    .post("/api/v1/auth/forgot-password")
    .send({ email: user.email })
    .expect(200);

  const unknown = await request(app)
    .post("/api/v1/auth/forgot-password")
    .send({ email: makeEmail() })
    .expect(200);

  assert.deepEqual(known.body, unknown.body);
  assert.equal(emails.length, before + 1);
  assert.equal(emails.at(-1)?.to, user.email);
});

test("reset token is hashed and expires after one hour", async () => {
  const user = await registerUser();
  const token = await getResetToken(user.email);

  assert.equal(token.length, 64);

  const stored = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { tokenHash: hashToken(token) },
  });

  assert.equal(stored.userId, user.id);
  assert.notEqual(stored.tokenHash, token);
  assert.equal(stored.usedAt, null);

  const remaining = stored.expiresAt.getTime() - Date.now();

  assert.ok(remaining > 59 * 60 * 1000);
  assert.ok(remaining <= 60 * 60 * 1000);
});

test("password reset revokes all refresh tokens and rejects token reuse", async () => {
  const user = await registerUser();

  await request(app)
    .post("/api/v1/auth/login")
    .send({
      email: user.email,
      password,
    })
    .expect(200);

  const before = await prisma.refreshToken.count({
    where: {
      userId: user.id,
      revokedAt: null,
    },
  });

  assert.equal(before, 2);

  const token = await getResetToken(user.email);

  await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token, newPassword })
    .expect(200);

  const activeTokens = await prisma.refreshToken.count({
    where: {
      userId: user.id,
      revokedAt: null,
    },
  });

  assert.equal(activeTokens, 0);

  const stored = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { tokenHash: hashToken(token) },
  });

  assert.ok(stored.usedAt);

  await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token, newPassword })
    .expect(401);

  await request(app)
    .post("/api/v1/auth/login")
    .send({
      email: user.email,
      password,
    })
    .expect(401);

  await request(app)
    .post("/api/v1/auth/login")
    .send({
      email: user.email,
      password: newPassword,
    })
    .expect(200);
});

test("expired password reset token is rejected", async () => {
  const user = await registerUser();
  const token = await getResetToken(user.email);

  await prisma.passwordResetToken.update({
    where: { tokenHash: hashToken(token) },
    data: {
      expiresAt: new Date(Date.now() - 60000),
    },
  });

  const response = await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token, newPassword })
    .expect(401);

  assert.equal(
    response.body.error.code,
    "INVALID_RESET_TOKEN"
  );
});

test("invalid password reset token is rejected", async () => {
  await request(app)
    .post("/api/v1/auth/reset-password")
    .send({
      token: "a".repeat(64),
      newPassword,
    })
    .expect(401);
});

test("concurrent reset requests cannot use the same token twice", async () => {
  const user = await registerUser();
  const token = await getResetToken(user.email);

  const responses = await Promise.all([
    request(app)
      .post("/api/v1/auth/reset-password")
      .send({ token, newPassword }),

    request(app)
      .post("/api/v1/auth/reset-password")
      .send({ token, newPassword }),
  ]);

  const statuses = responses
    .map((response) => response.status)
    .sort();

  assert.deepEqual(statuses, [200, 401]);
});