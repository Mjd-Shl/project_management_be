import { after, before, beforeEach, describe, it } from "node:test";
import { setTestMailSender, type EmailMessage } from "../src/services/mail";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("comment.test.ts");

const emails: EmailMessage[] = [];

const RUN = `comment-test-${randomUUID()}`;

const ids = {
  owner: "",
  admin: "",
  member: "",
  viewer: "",
  outsider: "",
};

let workspaceId = "";
let projectId = "";
let taskId = "";

const passwordHash = "test-password-hash";

async function makeUser(name: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash,
      emailNotifications: true,
    },
  });

  return user.id;
}

function auth(userId: string) {
  return {
    Authorization: `Bearer ${generateAccessToken(userId)}`,
  };
}

async function createComment(userId: string, body: string) {
  return request(app)
    .post(`/api/v1/tasks/${taskId}/comments`)
    .set(auth(userId))
    .send({ body });
}

before(async () => {
  ids.owner = await makeUser("owner");
  ids.admin = await makeUser("admin");
  ids.member = await makeUser("member");
  ids.viewer = await makeUser("viewer");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Comment Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId: ids.owner,
      members: {
        create: [
          { userId: ids.owner, role: "OWNER" },
          { userId: ids.admin, role: "ADMIN" },
          { userId: ids.member, role: "MEMBER" },
          { userId: ids.viewer, role: "VIEWER" },
        ],
      },
    },
  });

  workspaceId = workspace.id;

  const projectResponse = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(ids.owner))
    .send({
      name: "Comment Test Project",
      key: "CMT",
      color: "#2563EB",
    });

  assert.equal(projectResponse.status, 201);
  projectId = projectResponse.body.data.id;

  await prisma.projectMember.createMany({
    data: [
      { projectId, userId: ids.admin, role: "ADMIN" },
      { projectId, userId: ids.member, role: "MEMBER" },
      { projectId, userId: ids.viewer, role: "VIEWER" },
    ],
  });

  const column = await prisma.column.findFirst({
    where: { projectId, name: "To do" },
  });

  assert.ok(column);

  const task = await prisma.task.create({
    data: {
      projectId,
      columnId: column.id,
      number: 1,
      title: "Comment Test Task",
      position: "a0",
      creatorId: ids.owner,
    },
  });

  taskId = task.id;
});

beforeEach(() => {
  emails.length = 0;
  setTestMailSender(async (message) => {
    emails.push(message);
  });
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
    setTestMailSender();
    await prisma.$disconnect();
  }
});

describe("comments", () => {
  it("allows a viewer to create a comment", async () => {
    const response = await createComment(ids.viewer, "Viewer comment");

    assert.equal(response.status, 201);
    assert.equal(response.body.data.body, "Viewer comment");
    assert.equal(response.body.data.authorId, ids.viewer);
  });

  it("lists comments in chronological order with pagination", async () => {
    await createComment(ids.member, "First comment");
    await new Promise((resolve) => setTimeout(resolve, 10));
    await createComment(ids.member, "Second comment");

    const response = await request(app)
      .get(`/api/v1/tasks/${taskId}/comments?page=1&pageSize=2`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.length, 2);
    assert.equal(response.body.meta.page, 1);
    assert.equal(response.body.meta.pageSize, 2);
    assert.equal(response.body.meta.total, 3);

    assert.deepEqual(
      response.body.data.map((comment: { body: string }) => comment.body),
      ["Viewer comment", "First comment"],
    );
  });

  it("allows an author to edit their own comment and sets editedAt", async () => {
    const created = await createComment(ids.member, "Original comment");
    const commentId = created.body.data.id;

    const response = await request(app)
      .patch(`/api/v1/comments/${commentId}`)
      .set(auth(ids.member))
      .send({ body: "Updated comment" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.body, "Updated comment");
    assert.ok(response.body.data.editedAt);
  });

  it("does not allow another member to edit someone else's comment", async () => {
    const created = await createComment(ids.member, "Private edit test");
    const commentId = created.body.data.id;

    const response = await request(app)
      .patch(`/api/v1/comments/${commentId}`)
      .set(auth(ids.admin))
      .send({ body: "Unauthorized edit" });

    assert.equal(response.status, 403);
  });

  it("allows an author to delete their own comment", async () => {
    const created = await createComment(ids.member, "Delete my comment");
    const commentId = created.body.data.id;

    const response = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);

    const deleted = await prisma.comment.findUnique({
      where: { id: commentId },
    });

    assert.equal(deleted, null);
  });

  it("allows a project admin to delete another member's comment", async () => {
    const created = await createComment(ids.member, "Admin delete test");
    const commentId = created.body.data.id;

    const response = await request(app)
      .delete(`/api/v1/comments/${commentId}`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);
  });

  it("does not allow an unrelated user to access comments", async () => {
    const response = await request(app)
      .get(`/api/v1/tasks/${taskId}/comments`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("stores valid project mentions and ignores users outside the project", async () => {
    const body =
      `Hello @[Member](${ids.member}) ` + `and @[Outsider](${ids.outsider})`;

    const created = await createComment(ids.viewer, body);

    assert.equal(created.status, 201);

    const mentions = await prisma.mention.findMany({
      where: { commentId: created.body.data.id },
    });

    assert.equal(mentions.length, 1);
    assert.equal(mentions[0]?.mentionedUserId, ids.member);
  });

  it("supports display names containing square brackets in mentions", async () => {
    const body = `Hello @[Member [QA]](${ids.member})`;

    const created = await createComment(ids.viewer, body);

    assert.equal(created.status, 201);

    const mentions = await prisma.mention.findMany({
      where: { commentId: created.body.data.id },
    });

    assert.equal(mentions.length, 1);
    assert.equal(mentions[0]?.mentionedUserId, ids.member);
  });

  it("creates a notification for a valid mention", async () => {
    const created = await createComment(
      ids.member,
      `Hello @[Viewer](${ids.viewer})`,
    );

    assert.equal(created.status, 201);

    const notification = await prisma.notification.findFirst({
      where: {
        commentId: created.body.data.id,
        recipientId: ids.viewer,
        type: "MENTIONED",
      },
    });

    assert.ok(notification);

    assert.equal(emails.length, 1);
    assert.equal(emails[0]?.to, `${RUN}-viewer@test.local`);
    assert.equal(emails[0]?.subject, "You have been mentioned");
  });

  it("notifies only newly mentioned users when a comment is edited", async () => {
    //Create a comment mentioning the viewer
    const created = await createComment(
      ids.member,
      `Hello @[Viewer](${ids.viewer})`,
    );

    const emailsBeforeUpdate = emails.length;

    assert.equal(emailsBeforeUpdate, 1);
    assert.equal(emails[0]?.to, `${RUN}-viewer@test.local`);

    assert.equal(created.status, 201);

    const commentId = created.body.data.id;

    //Edit the comment keeping the viewer and adding the admin
    const updated = await request(app)
      .patch(`/api/v1/comments/${commentId}`)
      .set(auth(ids.member))
      .send({
        body: `Hello @[Viewer](${ids.viewer}) and @[Admin](${ids.admin})`,
      });

    assert.equal(updated.status, 200);

    assert.equal(emails.length, emailsBeforeUpdate + 1);

    assert.equal(emails[emails.length - 1]?.to, `${RUN}-admin@test.local`);
    //Retrieve all mention notifications for this comment
    const notifications = await prisma.notification.findMany({
      where: {
        commentId,
        type: "MENTIONED",
      },
      select: {
        recipientId: true,
      },
    });

    //The viewer should have one notification, not two
    //The admin should receive one new notification
    assert.equal(
      notifications.filter((n) => n.recipientId === ids.viewer).length,
      1,
    );

    assert.equal(
      notifications.filter((n) => n.recipientId === ids.admin).length,
      1,
    );

    assert.equal(notifications.length, 2);
  });

  it("does not allow creating, editing, or deleting comments on an archived task", async () => {
    const commentToEdit = await createComment(
      ids.member,
      "Comment that cannot be edited",
    );

    const commentToDelete = await createComment(
      ids.member,
      "Comment that cannot be deleted",
    );

    assert.equal(commentToEdit.status, 201);
    assert.equal(commentToDelete.status, 201);

    // Archive the task directly.
    await prisma.task.update({
      where: { id: taskId },
      data: { archivedAt: new Date() },
    });

    try {
      // Try to create a comment.
      const createResponse = await createComment(
        ids.member,
        "Trying to comment on an archived task",
      );

      assert.equal(createResponse.status, 409);
      assert.equal(createResponse.body.error.code, "TASK_ARCHIVED");

      // Try to edit an existing comment.
      const editResponse = await request(app)
        .patch(`/api/v1/comments/${commentToEdit.body.data.id}`)
        .set(auth(ids.member))
        .send({ body: "Trying to edit an archived task comment" });

      assert.equal(editResponse.status, 409);
      assert.equal(editResponse.body.error.code, "TASK_ARCHIVED");

      // Try to delete an existing comment.
      const deleteResponse = await request(app)
        .delete(`/api/v1/comments/${commentToDelete.body.data.id}`)
        .set(auth(ids.member));

      assert.equal(deleteResponse.status, 409);
      assert.equal(deleteResponse.body.error.code, "TASK_ARCHIVED");
    } finally {
      // Restore the task so other tests are not affected.
      await prisma.task.update({
        where: { id: taskId },
        data: { archivedAt: null },
      });
    }
  });

  it("does not allow editing or deleting comments in an archived project", async () => {
    //Create both comments before archiving the project
    const commentToEdit = await createComment(
      ids.member,
      "Comment that cannot be edited",
    );

    const commentToDelete = await createComment(
      ids.member,
      "Comment that cannot be deleted",
    );

    assert.equal(commentToEdit.status, 201);
    assert.equal(commentToDelete.status, 201);

    //Archive the project
    const archived = await request(app)
      .post(`/api/v1/projects/${projectId}/archive`)
      .set(auth(ids.member));

    assert.equal(archived.status, 200);
    try {
      //Try to edit an existing comment
      const editResponse = await request(app)
        .patch(`/api/v1/comments/${commentToEdit.body.data.id}`)
        .set(auth(ids.member))
        .send({ body: "Trying to edit an archived comment" });

      assert.equal(editResponse.status, 409);
      assert.equal(editResponse.body.error.code, "PROJECT_ARCHIVED");

      //Try to delete an existing comment
      const deleteResponse = await request(app)
        .delete(`/api/v1/comments/${commentToDelete.body.data.id}`)
        .set(auth(ids.member));

      assert.equal(deleteResponse.status, 409);
      assert.equal(deleteResponse.body.error.code, "PROJECT_ARCHIVED");
    } finally {
      //always restore the project even if an assertion fails
      await prisma.project.update({
        where: { id: projectId },
        data: { archivedAt: null },
      });
    }
  });

  it("returns 404 when a comment is deleted concurrently", async () => {
    const created = await createComment(
      ids.owner,
      "Comment to delete concurrently",
    );

    assert.equal(created.status, 201);
    const originalDelete = prisma.comment.delete;

    Object.defineProperty(prisma.comment, "delete", {
      configurable: true,
      writable: true,
      value: async () => {
        throw Object.assign(new Error("Record not found"), {
          code: "P2025",
        });
      },
    });
    try {
      const response = await request(app)
        .delete(`/api/v1/comments/${created.body.data.id}`)
        .set(auth(ids.owner));

      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "COMMENT_NOT_FOUND");
    } finally {
      Object.defineProperty(prisma.comment, "delete", {
        configurable: true,
        writable: true,
        value: originalDelete,
      });
    }
  });
});
