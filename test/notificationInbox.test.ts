import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("notificationInbox.test.ts");

const RUN = `notification-inbox-${randomUUID()}`;

let userId = "";
let otherUserId = "";
let firstId = "";
let secondId = "";
let otherNotificationId = "";

async function makeUser(name: string) {
  return prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash: "test-password-hash",
    },
  });
}

function auth(id = userId) {
  return {
    Authorization: `Bearer ${generateAccessToken(id)}`,
  };
}

before(async () => {
  userId = (await makeUser("user")).id;
  otherUserId = (await makeUser("other")).id;
});

beforeEach(async () => {
  await prisma.notification.deleteMany({
    where: {
      recipientId: { in: [userId, otherUserId] },
    },
  });

  const first = await prisma.notification.create({
    data: {
      recipientId: userId,
      actorId: otherUserId,
      type: "TASK_ASSIGNED",
      createdAt: new Date("2026-01-01T08:00:00Z"),
    },
  });

  const second = await prisma.notification.create({
    data: {
      recipientId: userId,
      actorId: otherUserId,
      type: "COMMENT_ADDED",
      createdAt: new Date("2026-01-01T09:00:00Z"),
    },
  });

  const other = await prisma.notification.create({
    data: {
      recipientId: otherUserId,
      actorId: userId,
      type: "MENTIONED",
    },
  });

  firstId = first.id;
  secondId = second.id;
  otherNotificationId = other.id;
});

after(async () => {
  try {
    await prisma.user.deleteMany({
      where: { email: { startsWith: RUN } },
    });
  } finally {
    await prisma.$disconnect();
  }
});

describe("Notification inbox API", () => {
  it("requires authentication", async () => {
    const responses = await Promise.all([
      request(app).get("/api/v1/notifications"),
      request(app).patch("/api/v1/notifications/read-all"),
      request(app).patch(
        `/api/v1/notifications/${firstId}/read`,
      ),
    ]);

    for (const response of responses) {
      assert.equal(response.status, 401);
    }
  });

  it("returns only the current user's notifications", async () => {
    const response = await request(app)
      .get("/api/v1/notifications")
      .set(auth());

    assert.equal(response.status, 200);
    assert.equal(response.body.unreadCount, 2);
    assert.equal(response.body.meta.total, 2);

    assert.deepEqual(
      response.body.data.map(
        (n: { id: string }) => n.id,
      ),
      [secondId, firstId],
    );
  });

  it("supports pagination", async () => {
    const response = await request(app)
      .get("/api/v1/notifications?page=2&pageSize=1")
      .set(auth());

    assert.equal(response.status, 200);
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.data[0].id, firstId);
    assert.equal(response.body.meta.total, 2);
    assert.equal(response.body.unreadCount, 2);
  });

  it("rejects invalid pagination", async () => {
    const response = await request(app)
      .get("/api/v1/notifications?page=0&pageSize=101")
      .set(auth());

    assert.equal(response.status, 400);
  });

  it("marks one notification as read", async () => {
    const response = await request(app)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set(auth());

    assert.equal(response.status, 200);
    assert.ok(response.body.data.readAt);

    const inbox = await request(app)
      .get("/api/v1/notifications")
      .set(auth());

    assert.equal(inbox.body.unreadCount, 1);
  });

  it("preserves the original read timestamp", async () => {
    const first = await request(app)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set(auth());

    const second = await request(app)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set(auth());

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(
      first.body.data.readAt,
      second.body.data.readAt,
    );
  });

  it("cannot mark another user's notification as read", async () => {
    const response = await request(app)
      .patch(
        `/api/v1/notifications/${otherNotificationId}/read`,
      )
      .set(auth());

    assert.equal(response.status, 404);

    const notification =
      await prisma.notification.findUniqueOrThrow({
        where: { id: otherNotificationId },
      });

    assert.equal(notification.readAt, null);
  });

  it("marks all own notifications as read", async () => {
    const response = await request(app)
      .patch("/api/v1/notifications/read-all")
      .set(auth());

    assert.equal(response.status, 200);
    assert.equal(response.body.data.updatedCount, 2);

    const inbox = await request(app)
      .get("/api/v1/notifications")
      .set(auth());

    assert.equal(inbox.body.unreadCount, 0);

    const other =
      await prisma.notification.findUniqueOrThrow({
        where: { id: otherNotificationId },
      });

    assert.equal(other.readAt, null);
  });
});
