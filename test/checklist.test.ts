import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

const RUN = `checklist-test-${randomUUID()}`;

const auth = (userId: string) => ({
  Authorization: `Bearer ${generateAccessToken(userId)}`,
});

const ids = {
  owner: "",
  member: "",
  viewer: "",
  outsider: "",
};

let workspaceId = "";
let projectId = "";
let taskId = "";
let columnId = "";

async function makeUser(name: string) {
  return prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash: "test-password-hash",
    },
  });
}

async function createTask(title: string) {
  const response = await request(app)
    .post(`/api/v1/projects/${projectId}/tasks`)
    .set(auth(ids.member))
    .send({
      title,
      columnId,
      priority: "MEDIUM",
    });

  assert.equal(
    response.status,
    201,
    `Task creation failed: ${JSON.stringify(response.body)}`,
  );

  return response.body.data;
}

async function createChecklistItem(
  content = `${RUN} Checklist item`,
  userId = ids.member,
) {
  const response = await request(app)
    .post(`/api/v1/tasks/${taskId}/checklist`)
    .set(auth(userId))
    .send({ content });

  assert.equal(
    response.status,
    201,
    `Checklist item creation failed: ${JSON.stringify(response.body)}`,
  );

  return response.body.data;
}

before(async () => {
  assertNotProduction("checklist.test.ts");

  try {
    // Create users
    const owner = await makeUser("owner");
    const member = await makeUser("member");
    const viewer = await makeUser("viewer");
    const outsider = await makeUser("outsider");

    ids.owner = owner.id;
    ids.member = member.id;
    ids.viewer = viewer.id;
    ids.outsider = outsider.id;

    // Create workspace
    const workspace = await prisma.workspace.create({
      data: {
        name: `${RUN} Workspace`,
        slug: `${RUN}-workspace`,
        ownerId: ids.owner,
        members: {
          create: [
            { userId: ids.owner, role: "OWNER" },
            { userId: ids.member, role: "MEMBER" },
            { userId: ids.viewer, role: "MEMBER" },
          ],
        },
      },
    });

    workspaceId = workspace.id;

    // Create project
    const projectResponse = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(ids.member))
      .send({
        name: `${RUN} Project`,
        key: "CHK",
        color: "#156778",
      });

    assert.equal(
      projectResponse.status,
      201,
      `Project creation failed: ${JSON.stringify(projectResponse.body)}`,
    );

    projectId = projectResponse.body.data.id;

    const todoColumn = projectResponse.body.data.columns.find(
      (column: { name: string }) => column.name === "To do",
    );

    assert.ok(todoColumn, "To do column was not created");

    columnId = todoColumn.id;

    // Add viewer to project
    await prisma.projectMember.upsert({
      where: {
        projectId_userId: {
          projectId,
          userId: ids.viewer,
        },
      },
      create: {
        projectId,
        userId: ids.viewer,
        role: "VIEWER",
      },
      update: {
        role: "VIEWER",
      },
    });

    // Create task
    const task = await createTask(`${RUN} Main Task`);
    taskId = task.id;
  } catch (error) {
    console.error("CHECKLIST SETUP ERROR:", error);
    throw error;
  }
});

after(async () => {
  try {
    await prisma.workspace.deleteMany({
      where: {
        slug: { startsWith: RUN },
      },
    });

    await prisma.user.deleteMany({
      where: {
        email: { startsWith: RUN },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

describe("Checklist Items", () => {
  describe("getting task checklists", () => {
    it("allows a project member to get checklist items", async () => {
      const first = await createChecklistItem("First item");
      const second = await createChecklistItem("Second item");

      const response = await request(app)
        .get(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.member));

      assert.equal(response.status, 200);

      const itemIds = response.body.data.map((item: { id: string }) => item.id);

      assert.ok(itemIds.includes(first.id));
      assert.ok(itemIds.includes(second.id));
    });

    it("returns an empty array when the task has no checklist items", async () => {
      const emptyTask = await createTask(`${RUN} Empty Task`);

      const response = await request(app)
        .get(`/api/v1/tasks/${emptyTask.id}/checklist`)
        .set(auth(ids.member));

      assert.equal(response.status, 200);
      assert.deepEqual(response.body.data, []);
    });

    it("allows a viewer to read checklist items", async () => {
      const response = await request(app)
        .get(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.viewer));

      assert.equal(response.status, 200);
    });

    it("rejects an unauthenticated request", async () => {
      const response = await request(app).get(
        `/api/v1/tasks/${taskId}/checklist`,
      );

      assert.equal(response.status, 401);
    });
  });

  describe("adding task checklists", () => {
    it("rejects an unauthenticated request when creating an item", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .send({ content: "Unauthenticated item" });

      assert.equal(response.status, 401);
    });
    it("rejects an outsider from creating a checklist item", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.outsider))
        .send({ content: "Outsider item" });

      assert.equal(response.status, 403);
    });

    it("allows a project member to create a checklist item", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.member))
        .send({
          content: "Write tests",
        });

      assert.equal(response.status, 201);
      assert.equal(response.body.data.content, "Write tests");
      assert.equal(response.body.data.taskId, taskId);
      assert.equal(response.body.data.isChecked, false);
      assert.ok(response.body.data.position);
    });

    it("rejects empty content", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.member))
        .send({ content: "" });

      assert.equal(response.status, 400);
    });

    it("rejects whitespace-only content", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.member))
        .send({ content: "   " });

      assert.equal(response.status, 400);
    });

    it("rejects content longer than 500 characters", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.member))
        .send({ content: "a".repeat(501) });

      assert.equal(response.status, 400);
    });

    it("rejects a viewer from creating a checklist item", async () => {
      const response = await request(app)
        .post(`/api/v1/tasks/${taskId}/checklist`)
        .set(auth(ids.viewer))
        .send({ content: "Viewer item" });

      assert.equal(response.status, 403);
    });

    it("returns 404 when the task does not exist", async () => {
      const response = await request(app)
        .post("/api/v1/tasks/non-existing-task/checklist")
        .set(auth(ids.member))
        .send({ content: "Test item" });

      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "TASK_NOT_FOUND");
    });
  });

  describe("updating task checklist", () => {
    it("rejects updating a checklist item on an archived task", async () => {
      const task = await createTask("Archived checklist task");

      const itemResponse = await request(app)
        .post(`/api/v1/tasks/${task.id}/checklist`)
        .set(auth(ids.member))
        .send({ content: "Archived task item" });

      assert.equal(itemResponse.status, 201);

      const archiveResponse = await request(app)
        .post(`/api/v1/tasks/${task.id}/archive`)
        .set(auth(ids.member));

      assert.equal(archiveResponse.status, 200);

      const response = await request(app)
        .patch(`/api/v1/tasks/${task.id}/checklist/${itemResponse.body.data.id}`)
        .set(auth(ids.member))
        .send({ content: "Updated archived item" });

      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "TASK_ARCHIVED");
    });
    it("rejects updating an item through a different task URL", async () => {
      const firstTask = await createTask("First task");
      const secondTask = await createTask("Second task");

      const itemResponse = await request(app)
        .post(`/api/v1/tasks/${firstTask.id}/checklist`)
        .set(auth(ids.member))
        .send({ content: "First task item" });

      assert.equal(itemResponse.status, 201);

      const response = await request(app)
        .patch(`/api/v1/tasks/${secondTask.id}/checklist/${itemResponse.body.data.id}`)
        .set(auth(ids.member))
        .send({ content: "Trying to update from another task" });

      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "CHECKLIST_ITEM_NOT_FOUND");
    });
    it("rejects an outsider from updating an item", async () => {
      const item = await createChecklistItem();

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.outsider))
        .send({ content: "Outsider update" });

      assert.equal(response.status, 403);
    });
    it("allows a project member to update item content", async () => {
      const item = await createChecklistItem("Old content");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({ content: "Updated content" });

      assert.equal(response.status, 200);
      assert.equal(response.body.data.content, "Updated content");
    });

    it("allows a project member to check an item", async () => {
      const item = await createChecklistItem("Check item");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({ isChecked: true });

      assert.equal(response.status, 200);
      assert.equal(response.body.data.isChecked, true);
    });

    it("allows a project member to uncheck an item", async () => {
      const item = await createChecklistItem("Uncheck item");

      await prisma.checklistItem.update({
        where: { id: item.id },
        data: { isChecked: true },
      });

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({ isChecked: false });

      assert.equal(response.status, 200);
      assert.equal(response.body.data.isChecked, false);
    });

    it("allows updating content and isChecked together", async () => {
      const item = await createChecklistItem("Original content");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({
          content: "New content",
          isChecked: true,
        });

      assert.equal(response.status, 200);
      assert.equal(response.body.data.content, "New content");
      assert.equal(response.body.data.isChecked, true);
    });

    it("rejects an empty update body", async () => {
      const item = await createChecklistItem();

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({});

      assert.equal(response.status, 400);
    });

    it("rejects an invalid isChecked value", async () => {
      const item = await createChecklistItem();

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member))
        .send({ isChecked: "true" });

      assert.equal(response.status, 400);
    });

    it("rejects a viewer from updating an item", async () => {
      const item = await createChecklistItem();

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.viewer))
        .send({ content: "Viewer update" });

      assert.equal(response.status, 403);
    });

    it("returns 404 when the checklist item does not exist", async () => {
      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/non-existing-item`)
        .set(auth(ids.member))
        .send({ content: "Updated content" });

      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "CHECKLIST_ITEM_NOT_FOUND");
    });
  });

  describe("deleting task checklists", () => {
    it("rejects an outsider from deleting an item", async () => {
      const item = await createChecklistItem();

      const response = await request(app)
        .delete(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.outsider));

      assert.equal(response.status, 403);
    });
    it("allows a project member to delete an item", async () => {
      const item = await createChecklistItem("Delete this item");

      const response = await request(app)
        .delete(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.member));

      assert.equal(response.status, 200);
      assert.equal(response.body.data, "Checklist item deleted successfully");

      const deletedItem = await prisma.checklistItem.findUnique({
        where: { id: item.id },
      });

      assert.equal(deletedItem, null);
    });

    it("rejects a viewer from deleting an item", async () => {
      const item = await createChecklistItem("Viewer cannot delete");

      const response = await request(app)
        .delete(`/api/v1/tasks/${taskId}/checklist/${item.id}`)
        .set(auth(ids.viewer));

      assert.equal(response.status, 403);
    });

    it("returns 404 when the checklist item does not exist", async () => {
      const response = await request(app)
        .delete(`/api/v1/tasks/${taskId}/checklist/non-existing-item`)
        .set(auth(ids.member));

      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, "CHECKLIST_ITEM_NOT_FOUND");
    });
  });

  describe("reording checklist", () => {
    it("rejects an unauthenticated request when reordering items", async () => {
      const first = await createChecklistItem("First");
      const second = await createChecklistItem("Second");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .send({ itemIds: [second.id, first.id] });

      assert.equal(response.status, 401);
    });
    it("allows a project member to reorder checklist items", async () => {
      // Create a new task specifically for this test
      const taskResponse = await request(app)
        .post(`/api/v1/projects/${projectId}/tasks`)
        .set(auth(ids.member))
        .send({
          title: "Task for checklist reorder",
          columnId,
          priority: "MEDIUM",
        });

      assert.equal(taskResponse.status, 201, JSON.stringify(taskResponse.body));

      const reorderTaskId = taskResponse.body.data.id;

      // Create three checklist items on this new task
      const createItem = async (content: string) => {
        const response = await request(app)
          .post(`/api/v1/tasks/${reorderTaskId}/checklist`)
          .set(auth(ids.member))
          .send({ content });

        assert.equal(response.status, 201, JSON.stringify(response.body));

        return response.body.data;
      };

      const item1 = await createItem("First item");
      const item2 = await createItem("Second item");
      const item3 = await createItem("Third item");

      // Reorder the items
      const response = await request(app)
        .patch(`/api/v1/tasks/${reorderTaskId}/checklist/order`)
        .set(auth(ids.member))
        .send({
          itemIds: [item3.id, item1.id, item2.id],
        });

      assert.equal(response.status, 200, JSON.stringify(response.body));

      const orderedIds = response.body.data.map(
        (item: { id: string }) => item.id,
      );

      assert.deepEqual(orderedIds, [item3.id, item1.id, item2.id]);
    });

    it("rejects an incomplete order", async () => {
      const first = await createChecklistItem("First");
      await createChecklistItem("Second");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .set(auth(ids.member))
        .send({ itemIds: [first.id] });

      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "INVALID_CHECKLIST_ORDER");
    });

    it("rejects duplicate item IDs", async () => {
      const first = await createChecklistItem("First");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .set(auth(ids.member))
        .send({ itemIds: [first.id, first.id] });

      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "INVALID_CHECKLIST_ORDER");
    });

    it("rejects an item ID that does not belong to the task", async () => {
      const first = await createChecklistItem("First");
      await createChecklistItem("Second");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .set(auth(ids.member))
        .send({ itemIds: [first.id, "non-existing-item"] });

      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, "INVALID_CHECKLIST_ORDER");
    });

    it("rejects an empty itemIds array", async () => {
      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .set(auth(ids.member))
        .send({ itemIds: [] });

      assert.equal(response.status, 400);
    });

    it("rejects a viewer from reordering items", async () => {
      const first = await createChecklistItem("First");
      const second = await createChecklistItem("Second");

      const response = await request(app)
        .patch(`/api/v1/tasks/${taskId}/checklist/order`)
        .set(auth(ids.viewer))
        .send({ itemIds: [second.id, first.id] });

      assert.equal(response.status, 403);
    });
  });
});
