import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";
import {
  getTomorrowDate,
  runDueTomorrowNotifications,
} from "../src/jobs/dueTomorrow";

assertNotProduction("notificationDue.test.ts");

const RUN = `notification-due-${randomUUID()}`;

let ownerId = "";
let memberId = "";
let projectId = "";
let todoId = "";
let doneId = "";
let activeTaskId = "";

const now = new Date("2099-01-01T06:00:00Z");
const tomorrow = getTomorrowDate(now);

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

async function makeTask(
  number: number,
  columnId: string,
  dueDate: Date,
  assignees: string[],
  completedAt: Date | null = null,
) {
  return prisma.task.create({
    data: {
      projectId,
      columnId,
      number,
      title: `Test task ${number}`,
      position: `a${number}`,
      dueDate,
      completedAt,
      creatorId: ownerId,
      assignees: {
        create: assignees.map((userId) => ({ userId })),
      },
    },
  });
}

before(async () => {
  const owner = await makeUser("owner");
  const member = await makeUser("member");

  ownerId = owner.id;
  memberId = member.id;

  const workspace = await prisma.workspace.create({
    data: {
      name: "Notification Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId,
      members: {
        create: [
          { userId: ownerId, role: "OWNER" },
          { userId: memberId, role: "MEMBER" },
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
      name: "Notification Test Project",
      key: "NTF",
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  projectId = response.body.data.id;

  const todo = await prisma.column.findFirstOrThrow({
    where: { projectId, name: "To do" },
  });

  const done = await prisma.column.findFirstOrThrow({
    where: { projectId, isDone: true },
  });

  todoId = todo.id;
  doneId = done.id;

  const active = await makeTask(
    1, todoId, tomorrow, [ownerId, memberId],
  );

  activeTaskId = active.id;

  await makeTask(2, doneId, tomorrow, [memberId]);
  await makeTask(3, todoId, tomorrow, [memberId], now);
  await makeTask(4, todoId, tomorrow, []);
  await makeTask(
    5,
    todoId,
    new Date("2099-01-03T00:00:00Z"),
    [memberId],
  );
});

after(async () => {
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

describe("Daily notification job", () => {
  it("calculates tomorrow using Beirut winter time", () => {
    const result = getTomorrowDate(
      new Date("2026-12-31T22:30:00Z"),
    );

    assert.equal(
      result.toISOString(),
      "2027-01-02T00:00:00.000Z",
    );
  });

  it("calculates tomorrow using Beirut summer time", () => {
    const result = getTomorrowDate(
      new Date("2026-07-01T21:30:00Z"),
    );

    assert.equal(
      result.toISOString(),
      "2026-07-03T00:00:00.000Z",
    );
  });

  it("notifies only assignees of unfinished tasks due tomorrow", async () => {
    await runDueTomorrowNotifications(now);

    const notifications = await prisma.notification.findMany({
      where: {
        projectId,
        type: "TASK_DUE_SOON",
      },
    });

    assert.equal(notifications.length, 2);

    assert.deepEqual(
      notifications.map((n) => n.recipientId).sort(),
      [ownerId, memberId].sort(),
    );

    for (const notification of notifications) {
      assert.equal(notification.taskId, activeTaskId);
      assert.equal(notification.actorId, null);
      assert.equal(notification.readAt, null);
      assert.equal(notification.emailedAt, null);
      assert.ok(notification.deduplicationKey);
    }
  });

  it("does not create duplicate daily reminders", async () => {
    await runDueTomorrowNotifications(now);

    await Promise.all([
      runDueTomorrowNotifications(now),
      runDueTomorrowNotifications(now),
    ]);

    const count = await prisma.notification.count({
      where: {
        projectId,
        type: "TASK_DUE_SOON",
      },
    });

    assert.equal(count, 2);
  });
});
