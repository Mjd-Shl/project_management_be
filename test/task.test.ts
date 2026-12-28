import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("task.test.ts");

const RUN = `task-test-${randomUUID()}`;

const ids = {
  owner: "",
  member: "",
  memberB: "",
  viewer: "",
  outsider: "",
};

let workspaceId = "";
let projectId = "";
let otherProjectId = "";

let columns: {
  todo: string;
  inProgress: string;
  inReview: string;
  done: string;
};

const passwordHash = "test-password-hash";

async function makeUser(name: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      name,
      email: `${RUN}-${name}@test.local`,
      passwordHash,
    },
  });

  return user.id;
}

function auth(userId: string) {
  return {
    Authorization: `Bearer ${generateAccessToken(userId)}`,
  };
}

async function createProject(key: string) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(ids.member))
    .send({
      name: `Project ${key}`,
      key,
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data as { id: string; key: string };
}

async function getColumns(id = projectId) {
  return request(app)
    .get(`/api/v1/projects/${id}/columns`)
    .set(auth(ids.member));
}

async function getColumnId(name: string, id = projectId): Promise<string> {
  const response = await getColumns(id);

  assert.equal(response.status, 200, JSON.stringify(response.body));

  const column = response.body.data.find(
    (item: { name: string }) => item.name === name,
  );

  assert.ok(column, `Column "${name}" was not found`);

  return column.id;
}

async function makeViewer(id = projectId): Promise<void> {
  await prisma.projectMember.upsert({
    where: {
      projectId_userId: {
        projectId: id,
        userId: ids.viewer,
      },
    },
    create: {
      projectId: id,
      userId: ids.viewer,
      role: "VIEWER",
    },
    update: {
      role: "VIEWER",
    },
  });
}

async function makeProjectMember(
  userId: string,
  id = projectId,
): Promise<void> {
  await prisma.projectMember.upsert({
    where: {
      projectId_userId: {
        projectId: id,
        userId,
      },
    },
    create: {
      projectId: id,
      userId,
      role: "MEMBER",
    },
    update: {
      role: "MEMBER",
    },
  });
}

async function createTask(
  title = "Test task",
  id = projectId,
  columnName = "To do",
) {
  const response = await request(app)
    .post(`/api/v1/projects/${id}/tasks`)
    .set(auth(ids.member))
    .send({
      title,
      columnId: await getColumnId(columnName, id),
      description: "Task test description",
      priority: "MEDIUM",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data;
}

async function moveTask(
  taskId: string,
  body: { columnId: string; beforeId: string | null; afterId: string | null },
  actorId = ids.member,
) {
  return request(app)
    .post(`/api/v1/tasks/${taskId}/move`)
    .set(auth(actorId))
    .send(body);
}

async function readMoveState(taskId: string) {
  return prisma.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      columnId: true,
      position: true,
      completedAt: true,
      completedById: true,
    },
  });
}

async function assertMoveRejected(
  taskId: string,
  body: { columnId: string; beforeId: string | null; afterId: string | null },
  status: number,
  actorId = ids.member,
) {
  const before = await readMoveState(taskId);
  const response = await moveTask(taskId, body, actorId);
  assert.equal(response.status, status, JSON.stringify(response.body));
  assert.deepEqual(await readMoveState(taskId), before);
  return response;
}

before(async () => {
  ids.owner = await makeUser("owner");
  ids.member = await makeUser("member");
  ids.memberB = await makeUser("memberB");
  ids.viewer = await makeUser("viewer");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Task Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId: ids.owner,
      members: {
        create: [
          { userId: ids.owner, role: "OWNER" },
          { userId: ids.member, role: "MEMBER" },
          { userId: ids.memberB, role: "MEMBER" },
          { userId: ids.viewer, role: "MEMBER" },
        ],
      },
    },
  });

  workspaceId = workspace.id;

  const project = await createProject("TSK");
  projectId = project.id;

  const otherProject = await createProject("OTH");
  otherProjectId = otherProject.id;

  const response = await getColumns();

  assert.equal(response.status, 200, JSON.stringify(response.body));

  const initialColumns = response.body.data;

  assert.equal(initialColumns.length, 4);

  columns = {
    todo: initialColumns.find(
      (column: { name: string }) => column.name === "To do",
    ).id,

    inProgress: initialColumns.find(
      (column: { name: string }) => column.name === "In progress",
    ).id,

    inReview: initialColumns.find(
      (column: { name: string }) => column.name === "In review",
    ).id,

    done: initialColumns.find(
      (column: { name: string }) => column.name === "Done",
    ).id,
  };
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
/*
describe("task authentication and access", () => {
  it("rejects a request without a token", async () => {
    const response = await request(app).get(
      `/api/v1/projects/${projectId}/tasks`,
    );

    assert.equal(response.status, 401);
  });

  it("rejects an invalid token", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks`)
      .set("Authorization", "Bearer invalid-token");

    assert.equal(response.status, 401);
  });

  it("rejects a user who is not a project/workspace member", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
});
describe("creating tasks", () => {
  it("allows a project member to create a task", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.member))
      .send({
        title: "New task",
        columnId: columns.todo,
        description: "Task description",
        priority: "MEDIUM",
      });

    assert.equal(response.status, 201, JSON.stringify(response.body));

    assert.equal(response.body.data.title, "New task");
    assert.equal(response.body.data.columnId, columns.todo);
  });

  it("creates tasks with different sequential numbers", async () => {
    const first = await createTask("First task");
    const second = await createTask("Second task");

    assert.notEqual(first.number, second.number);
  });

  it("generates the task reference using the project key and task number", async () => {
    const task = await createTask("Reference task");

    const expectedReference = `TSK-${task.number}`;

    assert.equal(`TSK-${task.number}`, expectedReference);
  });

  it("rejects an empty task title", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.member))
      .send({
        title: "",
        columnId: columns.todo,
      });

    assert.equal(response.status, 400);
  });

  it("rejects a task with a column belonging to another project", async () => {
    const otherColumnId = await getColumnId("To do", otherProjectId);

    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.member))
      .send({
        title: "Invalid column task",
        columnId: otherColumnId,
      });

    assert.equal(response.status, 404);
  });

  it("does not allow a project viewer to create a task", async () => {
    await makeViewer();

    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.viewer))
      .send({
        title: "Viewer task",
        columnId: columns.todo,
      });

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to create a task", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.outsider))
      .send({
        title: "Outsider task",
        columnId: columns.todo,
      });

    assert.equal(response.status, 403);
  });
  it("marks a task as completed when created in a done column", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.member))
      .send({
        columnId: columns.done,
        title: "Already completed task",
      });

    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.ok(response.body.data.completedAt);
    assert.equal(response.body.data.completedById, ids.member);
  });

  it("does not mark a task as completed when created in a non-done column", async () => {
    const task = await createTask("Not completed task");

    assert.equal(task.completedAt, null);
    assert.equal(task.completedById, null);
  });
});
describe("listing tasks", () => {
  it("returns tasks belonging to the requested project", async () => {
    await createTask("First list task");
    await createTask("Second list task");

    const response = await getTasks();

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.ok(Array.isArray(response.body.data));

    assert.ok(
      response.body.data.some(
        (task: { title: string }) => task.title === "First list task",
      ),
    );

    assert.ok(
      response.body.data.some(
        (task: { title: string }) => task.title === "Second list task",
      ),
    );
  });

  it("returns only tasks belonging to the requested project", async () => {
    await createTask("Main project task");

    const otherTask = await createTask("Other project task", otherProjectId);

    const response = await getTasks();

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.equal(
      response.body.data.some(
        (task: { id: string }) => task.id === otherTask.id,
      ),
      false,
    );
  });

  it("does not allow an outsider to list tasks", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("allows a project viewer to list tasks", async () => {
    await makeViewer();

    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 200);
  });
  it("returns archived tasks when archived=true", async () => {
    const task = await createTask("Archived list task");

    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );
    const archivedTask = await prisma.task.findUnique({
      where: { id: task.id },
      select: { id: true, archivedAt: true },
    });

    assert.ok(archivedTask?.archivedAt);

    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks?archived=true`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.ok(
      response.body.data.some((item: { id: string }) => item.id === task.id),
    );
  });

  it("filters tasks by columnId", async () => {
    const marker = `column-filter-${randomUUID()}`;
    const inProgressTask = await createTask(
      `${marker}-in-progress`,
      projectId,
      "In progress",
    );
    await createTask(`${marker}-todo`);

    const response = await getTasks(
      `columnId=${encodeURIComponent(columns.inProgress)}&search=${encodeURIComponent(marker)}&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(
      response.body.data.some(
        (task: { id: string }) => task.id === inProgressTask.id,
      ),
    );
    assert.ok(
      response.body.data.every(
        (task: { columnId: string }) => task.columnId === columns.inProgress,
      ),
    );
  });

  it("filters tasks by assigneeId", async () => {
    const marker = `assignee-filter-${randomUUID()}`;
    const task = await createTask(`${marker}-assigned`);
    await createTask(`${marker}-unassigned`);
    await makeProjectMember(ids.memberB);

    const assignResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.equal(
      assignResponse.status,
      200,
      JSON.stringify(assignResponse.body),
    );

    const response = await getTasks(
      `assigneeId=${encodeURIComponent(ids.memberB)}&search=${encodeURIComponent(marker)}&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(
      response.body.data.some((item: { id: string }) => item.id === task.id),
    );
    assert.ok(
      response.body.data.every((item: { assignees: { id: string }[] }) =>
        item.assignees?.some((assignee) => assignee.id === ids.memberB),
      ),
    );
  });

  it("filters tasks by priority", async () => {
    const marker = `priority-filter-${randomUUID()}`;
    const highTask = await createTask(`${marker}-high`);
    await createTask(`${marker}-medium`);

    const updateResponse = await request(app)
      .patch(`/api/v1/tasks/${highTask.id}`)
      .set(auth(ids.member))
      .send({ priority: "HIGH" });

    assert.equal(
      updateResponse.status,
      200,
      JSON.stringify(updateResponse.body),
    );

    const response = await getTasks(
      `priority=HIGH&search=${encodeURIComponent(marker)}&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(
      response.body.data.some(
        (item: { id: string }) => item.id === highTask.id,
      ),
    );
    assert.ok(
      response.body.data.every(
        (item: { priority: string }) => item.priority === "HIGH",
      ),
    );
  });

  it("searches task titles and descriptions", async () => {
    const marker = `task-search-${randomUUID()}`;
    const titleMatch = await createTask(`${marker}-title`);
    const descriptionMatch = await createTask("Description-only search task");

    const updateResponse = await request(app)
      .patch(`/api/v1/tasks/${descriptionMatch.id}`)
      .set(auth(ids.member))
      .send({ description: `Description contains ${marker}` });

    assert.equal(
      updateResponse.status,
      200,
      JSON.stringify(updateResponse.body),
    );

    await createTask("A task that should not match this search");

    const response = await getTasks(
      `search=${encodeURIComponent(marker)}&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const returnedIds = response.body.data.map(
      (item: { id: string }) => item.id,
    );
    assert.ok(returnedIds.includes(titleMatch.id));
    assert.ok(returnedIds.includes(descriptionMatch.id));
    assert.equal(
      response.body.data.some(
        (item: { title: string }) =>
          item.title === "A task that should not match this search",
      ),
      false,
    );
  });

  it("sorts tasks by title in ascending order", async () => {
    const marker = `title-sort-${randomUUID()}`;
    await createTask(`${marker}-Charlie`);
    await createTask(`${marker}-Alpha`);
    await createTask(`${marker}-Bravo`);

    const response = await getTasks(
      `search=${encodeURIComponent(marker)}&sortBy=title&sortOrder=asc&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const titles = response.body.data.map(
      (task: { title: string }) => task.title,
    );
    assert.deepEqual(
      titles,
      [...titles].sort((a: string, b: string) => a.localeCompare(b)),
    );
  });

  it("sorts tasks by title in descending order", async () => {
    const marker = `title-sort-desc-${randomUUID()}`;
    await createTask(`${marker}-Alpha`);
    await createTask(`${marker}-Charlie`);
    await createTask(`${marker}-Bravo`);

    const response = await getTasks(
      `search=${encodeURIComponent(marker)}&sortBy=title&sortOrder=desc&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const titles = response.body.data.map(
      (task: { title: string }) => task.title,
    );
    assert.deepEqual(
      titles,
      [...titles].sort((a: string, b: string) => b.localeCompare(a)),
    );
  });

  it("uses position ascending when sorting parameters are omitted", async () => {
    const marker = `default-sort-${randomUUID()}`;
    await createTask(`${marker}-first`);
    await createTask(`${marker}-second`);
    await createTask(`${marker}-third`);

    const response = await getTasks(
      `search=${encodeURIComponent(marker)}&pageSize=100`,
    );

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const positions = response.body.data.map(
      (task: { position: string }) => task.position,
    );
    assert.deepEqual(positions, [...positions].sort());
  });

  it("returns pagination metadata", async () => {
    const response = await getTasks("page=1&pageSize=2");

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.meta.page, 1);
    assert.equal(response.body.meta.pageSize, 2);
    assert.equal(typeof response.body.meta.total, "number");
    assert.equal(typeof response.body.meta.totalPages, "number");
    assert.equal(response.body.data.length <= 2, true);
  });

  it("accepts every documented sort field", async () => {
    const marker = `supported-sort-${randomUUID()}`;
    await createTask(`${marker}-one`);
    await createTask(`${marker}-two`);

    const sortFields = [
      "createdAt",
      "updatedAt",
      "dueDate",
      "title",
      "priority",
      "position",
    ];

    for (const sortBy of sortFields) {
      const response = await getTasks(
        `search=${encodeURIComponent(marker)}&sortBy=${sortBy}&sortOrder=asc&pageSize=100`,
      );

      assert.equal(
        response.status,
        200,
        `sortBy=${sortBy}: ${JSON.stringify(response.body)}`,
      );
      assert.ok(Array.isArray(response.body.data));
    }
  });

  it("rejects invalid sorting query values", async () => {
    const invalidSortBy = await getTasks("sortBy=unknown");
    assert.equal(invalidSortBy.status, 400, JSON.stringify(invalidSortBy.body));

    const invalidSortOrder = await getTasks("sortOrder=random");
    assert.equal(
      invalidSortOrder.status,
      400,
      JSON.stringify(invalidSortOrder.body),
    );
  });
});

describe("getting a task by ID", () => {
  it("returns a task by its ID", async () => {
    const task = await createTask("Get task by ID");

    const response = await request(app)
      .get(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.equal(response.body.data.id, task.id);
    assert.equal(response.body.data.title, task.title);
  });

  it("returns 404 when the task does not exist", async () => {
    const response = await request(app)
      .get("/api/v1/tasks/00000000-0000-4000-8000-000000000000")
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });

  it("does not allow an outsider to get a task", async () => {
    const task = await createTask("Private task");

    const response = await request(app)
      .get(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("allows a project viewer to get a task", async () => {
    const task = await createTask("Viewer read task");

    await makeViewer();

    const response = await request(app)
      .get(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 200);
  });
});

describe("getting a task by reference", () => {
  it("returns a task by its reference", async () => {
    const task = await createTask("Get task by reference");

    const reference = `TSK-${task.number}`;

    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks/${reference}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.equal(response.body.data.id, task.id);
    assert.equal(response.body.data.number, task.number);
  });

  it("returns 404 for an unknown task reference", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks/TSK-999999`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });

  it("returns 404 when the reference belongs to another project", async () => {
    const task = await createTask("Other project reference", otherProjectId);

    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks/OTH-${task.number}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });

  it("does not allow an outsider to get a task by reference", async () => {
    const task = await createTask("Private reference task");

    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/tasks/TSK-${task.number}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
});

describe("updating tasks", () => {
  it("allows a project member to update a task title", async () => {
    const task = await createTask("Old title");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        title: "Updated title",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.title, "Updated title");
  });

  it("allows a project member to update a task description", async () => {
    const task = await createTask("Description task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        description: "Updated description",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.description, "Updated description");
  });

  it("allows a project member to update task priority", async () => {
    const task = await createTask("Priority task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        priority: "HIGH",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.priority, "HIGH");
  });

  it("supports partial task updates", async () => {
    const task = await createTask("Partial update task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        title: "Only title changed",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.equal(response.body.data.title, "Only title changed");
    assert.equal(response.body.data.description, "Task test description");
  });

  it("rejects an empty update body", async () => {
    const task = await createTask("Empty update task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({});

    assert.equal(response.status, 400);
  });

  it("does not allow a viewer to update a task", async () => {
    const task = await createTask("Viewer update task");

    await makeViewer();

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.viewer))
      .send({
        title: "Viewer updated title",
      });

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to update a task", async () => {
    const task = await createTask("Outsider update task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.outsider))
      .send({
        title: "Outsider updated title",
      });

    assert.equal(response.status, 403);
  });

  it("returns 404 when updating a task that does not exist", async () => {
    const response = await request(app)
      .patch("/api/v1/tasks/00000000-0000-4000-8000-000000000000")
      .set(auth(ids.member))
      .send({
        title: "Unknown task",
      });

    assert.equal(response.status, 404);
  });
  it("allows clearing a task description with null", async () => {
    const task = await createTask("Clear description task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        description: null,
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.description, null);
  });
  it("allows setting and clearing a task due date", async () => {
    const task = await createTask("Due date task");

    const dueDate = "2027-01-15T00:00:00.000Z";

    const setResponse = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        dueDate,
      });

    assert.equal(setResponse.status, 200, JSON.stringify(setResponse.body));

    assert.equal(
      new Date(setResponse.body.data.dueDate).toISOString(),
      dueDate,
    );

    const clearResponse = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        dueDate: null,
      });

    assert.equal(clearResponse.status, 200, JSON.stringify(clearResponse.body));

    assert.equal(clearResponse.body.data.dueDate, null);
  });
});

describe("archiving and restoring tasks", () => {
  it("allows a project member to archive a task", async () => {
    const task = await createTask();

    const archivedResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archivedResponse.status,
      200,
      JSON.stringify(archivedResponse.body),
    );

    const restoreResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/restore`)
      .set(auth(ids.member));

    assert.equal(
      restoreResponse.status,
      200,
      JSON.stringify(restoreResponse.body),
    );
  });

  it("allows a project member to restore an archived task", async () => {
    const task = await createTask();

    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );

    const restoreResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/restore`)
      .set(auth(ids.member));

    assert.equal(
      restoreResponse.status,
      200,
      JSON.stringify(restoreResponse.body),
    );
    assert.equal(restoreResponse.body.data.archivedAt, null);
  });

  it("does not allow a viewer to archive a task", async () => {
    const task = await createTask("Viewer archive task");

    await makeViewer();

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to archive a task", async () => {
    const task = await createTask("Outsider archive task");

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("does not allow updating an archived task", async () => {
    const task = await createTask();

    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );

    const updateResponse = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.member))
      .send({
        title: "updated title",
      });

    assert.equal(updateResponse.status, 409);
    assert.equal(updateResponse.body.error.code, "TASK_ARCHIVED");
  });

  it("excludes archived tasks from the default task list", async () => {
    const task = await createTask();

    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );

    const response = await getTasks();

    assert.equal(response.status, 200);

    const archivedTask = response.body.data.find(
      (item: { id: string }) => item.id === task.id,
    );

    assert.equal(archivedTask, undefined);
  });
});
describe("assigning task members", () => {
  it("allows assigning a project member to a task", async () => {
    const task = await createTask("Task assignment");

    await makeProjectMember(ids.memberB);

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.ok(
      [200, 201].includes(response.status),
      JSON.stringify(response.body),
    );
  });

  it("rejects assigning a user who is not a project member", async () => {
    const task = await createTask("Invalid assignment");

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.outsider}`)
      .set(auth(ids.member));

    assert.equal(response.status, 400);
  });

  it("does not allow a viewer to assign a task", async () => {
    const task = await createTask("Viewer assignment");

    await makeViewer();
    await makeProjectMember(ids.memberB);

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to assign a task", async () => {
    const task = await createTask("Outsider assignment");

    await makeProjectMember(ids.memberB);

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("does not allow assigning a user to an archived task", async () => {
    const task = await createTask();

    // Archive the task
    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );

    // Try to assign a user
    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "TASK_ARCHIVED");
  });
  it("does not allow assigning the same user twice", async () => {
    const task = await createTask("Duplicate assignment");

    await makeProjectMember(ids.memberB);

    const firstResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.ok([200, 201].includes(firstResponse.status));

    const secondResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.equal(secondResponse.status, 409);
  });
  it("creates a notification for the newly assigned user", async () => {
    const task = await createTask();

    await prisma.user.update({
      where: { id: ids.member },
      data: {
        emailNotifications: true,
      },
    });

    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.member}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    // 1. Verify task assignment.
    const assignment = await prisma.taskAssignee.findUnique({
      where: {
        taskId_userId: {
          taskId: task.id,
          userId: ids.member,
        },
      },
    });

    assert.ok(assignment, "Task assignment was not created");

    // 2. Verify notification.
    const notification = await prisma.notification.findFirst({
      where: {
        taskId: task.id,
        recipientId: ids.member,
        actorId: ids.owner,
        type: "TASK_ASSIGNED",
      },
    });

    assert.ok(notification, "TASK_ASSIGNED notification was not created");

    assert.equal(notification.recipientId, ids.member);
    assert.equal(notification.actorId, ids.owner);
    assert.equal(notification.type, "TASK_ASSIGNED");
    assert.equal(notification.taskId, task.id);
  });
});

describe("unassigning task members", () => {
  it("allows removing an assignee from a task", async () => {
    const task = await createTask("Task unassignment");

    await makeProjectMember(ids.memberB);

    const assignResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.ok(
      [200, 201].includes(assignResponse.status),
      JSON.stringify(assignResponse.body),
    );

    const response = await request(app)
      .delete(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.ok(
      [200, 204].includes(response.status),
      JSON.stringify(response.body),
    );
  });

  it("does not allow a viewer to remove an assignee", async () => {
    const task = await createTask("Viewer unassignment");

    await makeProjectMember(ids.memberB);

    await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    await makeViewer();

    const response = await request(app)
      .delete(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to remove an assignee", async () => {
    const task = await createTask("Outsider unassignment");

    await makeProjectMember(ids.memberB);

    await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    const response = await request(app)
      .delete(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("does not allow removing an assignee from an archived task", async () => {
    const task = await createTask();

    // First assign the user
    const assignResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.equal(
      assignResponse.status,
      200,
      JSON.stringify(assignResponse.body),
    );

    // Archive the task
    const archiveResponse = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));

    assert.equal(
      archiveResponse.status,
      200,
      JSON.stringify(archiveResponse.body),
    );

    // Try to remove the assignee
    const response = await request(app)
      .delete(`/api/v1/tasks/${task.id}/assignees/${ids.memberB}`)
      .set(auth(ids.member));

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "TASK_ARCHIVED");
  });
});
*/
describe("moving tasks", () => {
  it("moves a task to an empty column", async () => {
    const task = await createTask("Move to empty column", otherProjectId);
    const destinationId = await getColumnId("In progress", otherProjectId);

    const response = await moveTask(task.id, {
      columnId: destinationId,
      beforeId: null,
      afterId: null,
    });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    const saved = await readMoveState(task.id);
    assert.equal(saved.columnId, destinationId);
    assert.equal(typeof saved.position, "string");
    assert.ok(saved.position.length > 0);
    assert.equal(saved.completedAt, null);
    assert.equal(saved.completedById, null);
  });

  it("moves a task between two neighbours in the same column", async () => {
    const first = await createTask("Move first");
    const second = await createTask("Move second");
    const third = await createTask("Move third");
    const firstState = await readMoveState(first.id);
    const secondState = await readMoveState(second.id);

    const response = await moveTask(third.id, {
      columnId: columns.todo,
      beforeId: first.id,
      afterId: second.id,
    });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    const moved = await readMoveState(third.id);
    assert.ok(firstState.position < moved.position);
    assert.ok(moved.position < secondState.position);
    assert.deepEqual(await readMoveState(first.id), firstState);
    assert.deepEqual(await readMoveState(second.id), secondState);
  });

  it("moves a task to the beginning of a column", async () => {
    const moving = await createTask("Beginning moving");

    // Find the actual first active task in the column.
    const actualFirst = await prisma.task.findFirst({
      where: {
        columnId: columns.todo,
        archivedAt: null,
        id: { not: moving.id },
      },
      orderBy: { position: "asc" },
    });

    assert.ok(actualFirst);

    const response = await moveTask(moving.id, {
      columnId: columns.todo,
      beforeId: null,
      afterId: actualFirst.id,
    });

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const movingState = await readMoveState(moving.id);
    const firstState = await readMoveState(actualFirst.id);

    assert.ok(
      movingState.position < firstState.position,
      "Moving task should be positioned before the first task",
    );
  });

  it("moves a task to the end of a column", async () => {
    const first = await createTask("End first", otherProjectId);
    const moving = await createTask("End moving", otherProjectId);
    const destinationId = await getColumnId("In review", otherProjectId);
    const initialMove = await moveTask(first.id, {
      columnId: destinationId,
      beforeId: null,
      afterId: null,
    });
    assert.equal(initialMove.status, 200, JSON.stringify(initialMove.body));

    const response = await moveTask(moving.id, {
      columnId: destinationId,
      beforeId: first.id,
      afterId: null,
    });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(
      (await readMoveState(first.id)).position <
        (await readMoveState(moving.id)).position,
    );
  });

  it("sets completion fields when moving into Done", async () => {
    const task = await createTask("Move into Done");
    const response = await moveTask(task.id, {
      columnId: columns.done,
      beforeId: null,
      afterId: null,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const saved = await readMoveState(task.id);
    assert.equal(saved.columnId, columns.done);
    assert.ok(saved.completedAt instanceof Date);
    assert.equal(saved.completedById, ids.member);
  });

  it("clears completion fields when moving out of Done", async () => {
    const task = await createTask("Move out of Done", projectId, "Done");
    const response = await moveTask(task.id, {
      columnId: columns.inProgress,
      beforeId: null,
      afterId: null,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const saved = await readMoveState(task.id);
    assert.equal(saved.columnId, columns.inProgress);
    assert.equal(saved.completedAt, null);
    assert.equal(saved.completedById, null);
  });

  it("preserves completion fields when reordering inside Done", async () => {
    const task = await createTask("Reorder completed task", projectId, "Done");
    const before = await readMoveState(task.id);
    const response = await moveTask(task.id, {
      columnId: columns.done,
      beforeId: null,
      afterId: null,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const saved = await readMoveState(task.id);
    assert.deepEqual(saved.completedAt, before.completedAt);
    assert.equal(saved.completedById, before.completedById);
  });

  it("allows another project MEMBER to move a task", async () => {
    await makeProjectMember(ids.memberB);
    const task = await createTask("Member B move");
    const response = await moveTask(
      task.id,
      {
        columnId: columns.inReview,
        beforeId: null,
        afterId: null,
      },
      ids.memberB,
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal((await readMoveState(task.id)).columnId, columns.inReview);
  });

  it("rejects a project VIEWER", async () => {
    await makeViewer();
    const task = await createTask("Viewer move");
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.inProgress,
        beforeId: null,
        afterId: null,
      },
      403,
      ids.viewer,
    );
  });

  it("rejects an outsider", async () => {
    const task = await createTask("Outsider move");
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.inProgress,
        beforeId: null,
        afterId: null,
      },
      403,
      ids.outsider,
    );
  });

  it("rejects an unauthenticated request", async () => {
    const task = await createTask("Unauthenticated move");
    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/move`)
      .send({ columnId: columns.inProgress, beforeId: null, afterId: null });
    assert.equal(response.status, 401, JSON.stringify(response.body));
  });

  it("rejects a destination column belonging to another project", async () => {
    const task = await createTask("Cross-project move");
    await assertMoveRejected(
      task.id,
      {
        columnId: await getColumnId("To do", otherProjectId),
        beforeId: null,
        afterId: null,
      },
      400,
    );
  });

  it("rejects an archived task", async () => {
    const task = await createTask("Archived move");
    const archive = await request(app)
      .post(`/api/v1/tasks/${task.id}/archive`)
      .set(auth(ids.member));
    assert.equal(archive.status, 200, JSON.stringify(archive.body));
    const response = await assertMoveRejected(
      task.id,
      {
        columnId: columns.inProgress,
        beforeId: null,
        afterId: null,
      },
      409,
    );
    assert.equal(response.body.error.code, "TASK_ARCHIVED");
  });

  it("rejects a missing destination column", async () => {
    const task = await createTask("Missing destination move");
    await assertMoveRejected(
      task.id,
      {
        columnId: randomUUID(),
        beforeId: null,
        afterId: null,
      },
      404,
    );
  });

  it("rejects a neighbour from a different column", async () => {
    const task = await createTask("Wrong column move");
    const neighbour = await createTask(
      "Wrong column neighbour",
      projectId,
      "In review",
    );
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.inProgress,
        beforeId: neighbour.id,
        afterId: null,
      },
      400,
    );
  });

  it("rejects a neighbour from another project", async () => {
    const task = await createTask("Wrong project neighbour");
    const neighbour = await createTask(
      "Other project neighbour",
      otherProjectId,
    );
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.inProgress,
        beforeId: neighbour.id,
        afterId: null,
      },
      400,
    );
  });

  it("rejects using the moved task as its own neighbour", async () => {
    const task = await createTask("Self neighbour move");
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.todo,
        beforeId: task.id,
        afterId: null,
      },
      400,
    );
  });

  it("rejects the same task as both neighbours", async () => {
    const task = await createTask("Duplicate neighbours move");
    const neighbour = await createTask("Duplicate neighbour");
    await assertMoveRejected(
      task.id,
      {
        columnId: columns.todo,
        beforeId: neighbour.id,
        afterId: neighbour.id,
      },
      400,
    );
  });

  it("rejects an invalid request body", async () => {
    const task = await createTask("Invalid move body");
    const before = await readMoveState(task.id);
    const response = await request(app)
      .post(`/api/v1/tasks/${task.id}/move`)
      .set(auth(ids.member))
      .send({});
    assert.equal(response.status, 400, JSON.stringify(response.body));
    assert.deepEqual(await readMoveState(task.id), before);
  });

  it("returns 404 when the task does not exist", async () => {
    const response = await moveTask(randomUUID(), {
      columnId: columns.todo,
      beforeId: null,
      afterId: null,
    });
    assert.equal(response.status, 404, JSON.stringify(response.body));
  });

  it("supports repeated moves without changing other tasks", async () => {
    const moving = await createTask("Repeated move");
    const untouched = await createTask(
      "Untouched move task",
      projectId,
      "In review",
    );
    const untouchedBefore = await readMoveState(untouched.id);
    for (let i = 0; i < 20; i++) {
      const columnId = i % 2 === 0 ? columns.inProgress : columns.todo;
      const response = await moveTask(moving.id, {
        columnId,
        beforeId: null,
        afterId: null,
      });
      assert.equal(
        response.status,
        200,
        `Move ${i}: ${JSON.stringify(response.body)}`,
      );
      assert.equal((await readMoveState(moving.id)).columnId, columnId);
    }
    assert.deepEqual(await readMoveState(untouched.id), untouchedBefore);
  });
});
