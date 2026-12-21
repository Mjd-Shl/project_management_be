import {
  after,
  before,
  beforeEach,
  describe,
  it,
} from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../src/services/database";
import {
  notify,
  sendNotificationEmails,
} from "../src/services/notification";
import {
  setTestMailSender,
  type EmailMessage,
} from "../src/services/mail";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("notificationEmail.test.ts");

const RUN = `notification-email-${randomUUID()}`;

let actorId = "";
let enabledId = "";
let disabledId = "";

const emails: EmailMessage[] = [];

async function makeUser(
  name: string,
  emailNotifications: boolean,
) {
  return prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash: "test-password-hash",
      emailNotifications,
    },
  });
}

before(async () => {
  actorId = (await makeUser("actor", true)).id;
  enabledId = (await makeUser("enabled", true)).id;
  disabledId = (await makeUser("disabled", false)).id;
});

beforeEach(async () => {
  emails.length = 0;

  await prisma.notification.deleteMany({
    where: {
      recipientId: {
        in: [actorId, enabledId, disabledId],
      },
    },
  });

  setTestMailSender(async (message) => {
    emails.push(message);
  });
});

after(async () => {
  setTestMailSender();

  try {
    await prisma.user.deleteMany({
      where: {
        email: { startsWith: RUN },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

describe("Notification email delivery", () => {
  it("sends an email for task assignment", async () => {
    const id = await notify({
      recipientId: enabledId,
      actorId,
      type: "TASK_ASSIGNED",
    });

    assert.ok(id);
    assert.equal(emails.length, 1);
    assert.equal(
      emails[0]?.subject,
      "You have been assigned to a task",
    );

    const notification =
      await prisma.notification.findUniqueOrThrow({
        where: { id },
      });

    assert.ok(notification.emailedAt);
  });

  it("sends an email for a mention", async () => {
    const id = await notify({
      recipientId: enabledId,
      actorId,
      type: "MENTIONED",
    });

    assert.ok(id);
    assert.equal(emails.length, 1);
    assert.equal(
      emails[0]?.subject,
      "You have been mentioned",
    );
  });

  it("respects disabled email preferences", async () => {
    const id = await notify({
      recipientId: disabledId,
      actorId,
      type: "TASK_ASSIGNED",
    });

    assert.ok(id);
    assert.equal(emails.length, 0);

    const notification =
      await prisma.notification.findUniqueOrThrow({
        where: { id },
      });

    assert.equal(notification.emailedAt, null);
  });

  it("does not email comment notifications", async () => {
    const id = await notify({
      recipientId: enabledId,
      actorId,
      type: "COMMENT_ADDED",
    });

    assert.ok(id);
    assert.equal(emails.length, 0);
  });

  it("does not email due tomorrow reminders", async () => {
    const id = await notify({
      recipientId: enabledId,
      type: "TASK_DUE_SOON",
    });

    assert.ok(id);
    assert.equal(emails.length, 0);
  });

  it("prevents notifications about own actions", async () => {
    const id = await notify({
      recipientId: enabledId,
      actorId: enabledId,
      type: "TASK_ASSIGNED",
    });

    assert.equal(id, null);
    assert.equal(emails.length, 0);

    const count = await prisma.notification.count({
      where: { recipientId: enabledId },
    });

    assert.equal(count, 0);
  });

  it("sends email only after transaction commits", async () => {
    let committedAtDelivery = false;

    setTestMailSender(async (message) => {
      const notification =
        await prisma.notification.findFirst({
          where: {
            recipientId: enabledId,
            type: "TASK_ASSIGNED",
          },
        });

      committedAtDelivery = notification !== null;
      emails.push(message);
    });

    const id = await prisma.$transaction(async (tx) => {
      const notificationId = await notify({
        recipientId: enabledId,
        actorId,
        type: "TASK_ASSIGNED",
      }, tx);

      assert.ok(notificationId);
      assert.equal(emails.length, 0);

      return notificationId;
    });

    assert.equal(emails.length, 0);

    await sendNotificationEmails([id]);

    assert.equal(emails.length, 1);
    assert.equal(committedAtDelivery, true);
  });

  it("does not notify when a transaction rolls back", async () => {
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await notify({
          recipientId: enabledId,
          actorId,
          type: "MENTIONED",
        }, tx);

        throw new Error("Test rollback");
      }),
      /Test rollback/,
    );

    assert.equal(emails.length, 0);

    const count = await prisma.notification.count({
      where: { recipientId: enabledId },
    });

    assert.equal(count, 0);
  });

  it("does not resend an already delivered email", async () => {
    const id = await notify({
      recipientId: enabledId,
      actorId,
      type: "TASK_ASSIGNED",
    });

    assert.ok(id);

    await sendNotificationEmails([id, id]);

    assert.equal(emails.length, 1);
  });

  it("preserves the notification if email delivery fails", async () => {
    setTestMailSender(async () => {
      throw new Error("Simulated email failure");
    });

    const id = await notify({
      recipientId: enabledId,
      actorId,
      type: "TASK_ASSIGNED",
    });

    assert.ok(id);

    const notification =
      await prisma.notification.findUniqueOrThrow({
        where: { id },
      });

    assert.equal(notification.emailedAt, null);
  });
});
