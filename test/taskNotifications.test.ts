import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";
import { sendNotificationEmails } from "../src/services/notification";
import {
  notifyTaskAssignments,
  notifyTaskComment,
  notifyTaskMentions,
} from "../src/services/taskNotifications";
import { setTestMailSender, type EmailMessage } from "../src/services/mail";

assertNotProduction("taskNotifications.test.ts");

const RUN = `task-notifications-${randomUUID()}`;

let ownerId = "";
let memberId = "";
let otherId = "";
let projectId = "";
let taskId = "";

const emails: EmailMessage[] = [];

async function makeUser(name: string) {
  return prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash: "test-password-hash",
      emailNotifications: true,
    },
  });
}

before(async () => {
  ownerId = (await makeUser("owner")).id;
  memberId = (await makeUser("member")).id;
  otherId = (await makeUser("other")).id;

  const workspace = await prisma.workspace.create({
    data: {
      name: "Task Notification Test",
      slug: `${RUN}-workspace`,
      ownerId,
      members: {
        create: [
          { userId: ownerId, role: "OWNER" },
          { userId: memberId, role: "MEMBER" },
          { userId: otherId, role: "MEMBER" },
        ],
      },
    },
  });

  const response = await request(app)
    .post(`/api/v1/workspaces/${workspace.id}/projects`)
    .set({
      Authorization: `Bearer ${generateAccessToken(memberId)}`,
    })
    .send({
      name: "Task Notification Project",
      key: "TNT",
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  projectId = response.body.data.id;

  const column = await prisma.column.findFirstOrThrow({
    where: { projectId, name: "To do" },
  });

  const task = await prisma.task.create({
    data: {
      projectId,
      columnId: column.id,
      title: "Notification test task",
      number: 1,
      position: "a0",
      creatorId: ownerId,
      assignees: {
        create: [{ userId: ownerId }, { userId: memberId }],
      },
    },
  });

  taskId = task.id;
});

beforeEach(async () => {
  emails.length = 0;

  await prisma.notification.deleteMany({
    where: { projectId },
  });

  setTestMailSender(async (message) => {
    emails.push(message);
  });
});

after(async () => {
  setTestMailSender();

  try {
    await prisma.workspace.deleteMany({
      where: { slug: { startsWith: RUN } },
    });

    await prisma.user.deleteMany({
      where: { email: { startsWith: RUN } },
    });
  } finally {
    await prisma.$disconnect();
  }
});

describe("Task notification integration helpers", () => {
  it("notifies newly assigned users except the actor", async () => {
    const ids = await prisma.$transaction(async (tx) => {
      const result = await notifyTaskAssignments(tx, taskId, ownerId, [
        ownerId,
        memberId,
        memberId,
        otherId,
      ]);

      assert.equal(emails.length, 0);

      return result;
    });

    await sendNotificationEmails(ids);

    const notifications = await prisma.notification.findMany({
      where: { projectId, type: "TASK_ASSIGNED" },
    });

    assert.equal(notifications.length, 1);
    assert.equal(notifications[0]?.recipientId, memberId);
    assert.equal(notifications[0]?.taskId, taskId);
    assert.equal(emails.length, 1);
  });

  it("notifies task assignees when someone comments", async () => {
    const result = await prisma.$transaction(async (tx) => {
      const comment = await tx.comment.create({
        data: {
          taskId,
          authorId: ownerId,
          body: "Test comment",
        },
      });

      const ids = await notifyTaskComment(tx, comment.id);

      return { ids, commentId: comment.id };
    });

    await sendNotificationEmails(result.ids);

    const notifications = await prisma.notification.findMany({
      where: { projectId, type: "COMMENT_ADDED" },
    });

    assert.equal(notifications.length, 1);
    assert.equal(notifications[0]?.recipientId, memberId);
    assert.equal(notifications[0]?.commentId, result.commentId);
    assert.equal(notifications[0]?.taskId, taskId);
    assert.equal(emails.length, 0);
  });

  it("notifies newly mentioned users except the author", async () => {
    const result = await prisma.$transaction(async (tx) => {
      const comment = await tx.comment.create({
        data: {
          taskId,
          authorId: ownerId,
          body: "Test mentions",
          mentions: {
            create: [
              { mentionedUserId: ownerId },
              { mentionedUserId: memberId },
              { mentionedUserId: otherId },
            ],
          },
        },
      });

      const ids = await notifyTaskMentions(tx, comment.id, [
        ownerId,
        otherId,
        otherId,
      ]);

      assert.equal(emails.length, 0);

      return { ids, commentId: comment.id };
    });

    await sendNotificationEmails(result.ids);

    const notifications = await prisma.notification.findMany({
      where: { projectId, type: "MENTIONED" },
    });

    assert.equal(notifications.length, 1);
    assert.equal(notifications[0]?.recipientId, otherId);
    assert.equal(notifications[0]?.commentId, result.commentId);
    assert.equal(emails.length, 1);
  });
});

it("does not create duplicate mention notifications for the same user and comment", async () => {
  const result = await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: {
        taskId,
        authorId: ownerId,
        body: "Test duplicate mentions",
        mentions: {
          create: [{ mentionedUserId: memberId }],
        },
      },
    });

    const firstIds = await notifyTaskMentions(tx, comment.id, [memberId]);

    const secondIds = await notifyTaskMentions(tx, comment.id, [memberId]);

    return { firstIds, secondIds, commentId: comment.id };
  });

  assert.equal(result.firstIds.filter(Boolean).length, 1);
  assert.equal(result.secondIds.filter(Boolean).length, 0);

  const notifications = await prisma.notification.findMany({
    where: {
      projectId,
      type: "MENTIONED",
      commentId: result.commentId,
      recipientId: memberId,
    },
  });

  assert.equal(notifications.length, 1);
});
