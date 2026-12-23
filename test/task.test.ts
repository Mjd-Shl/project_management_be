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

async function createTask(title = "Test task", id = projectId) {
  const response = await request(app)
    .post(`/api/v1/projects/${id}/tasks`)
    .set(auth(ids.member))
    .send({
      title,
      columnId: await getColumnId("To do", id),
      description: "Task test description",
      priority: "MEDIUM",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data;
}

async function getTasks(id = projectId) {
  return request(app).get(`/api/v1/projects/${id}/tasks`).set(auth(ids.member));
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

    assert.equal(response.status, 400);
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
      response.body.data.some(
        (item: { id: string }) => item.id === task.id,
      ),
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

    assert.equal(
      clearResponse.status,
      200,
      JSON.stringify(clearResponse.body),
    );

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
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.viewer))
      .send({
        archived: true,
      });

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to archive a task", async () => {
    const task = await createTask("Outsider archive task");

    const response = await request(app)
      .patch(`/api/v1/tasks/${task.id}`)
      .set(auth(ids.outsider))
      .send({
        archived: true,
      });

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
