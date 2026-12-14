
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("column.test.ts");

const RUN = `column-test-${randomUUID()}`;

const ids = {
  owner: "",
  member: "",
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

  return response.body.data as { id: string };
}

async function getColumns(id = projectId) {
  return request(app)
    .get(`/api/v1/projects/${id}/columns`)
    .set(auth(ids.member));
}

before(async () => {
  ids.owner = await makeUser("owner");
  ids.member = await makeUser("member");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Column Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId: ids.owner,
      members: {
        create: [
          { userId: ids.owner, role: "OWNER" },
          { userId: ids.member, role: "MEMBER" },
        ],
      },
    },
  });

  workspaceId = workspace.id;

  const project = await createProject("COL");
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

describe("column authentication and access", () => {
  it("rejects a request without a token", async () => {
    const response = await request(app).get(
      `/api/v1/projects/${projectId}/columns`,
    );

    assert.equal(response.status, 401);
  });

  it("rejects an invalid token", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/columns`)
      .set("Authorization", "Bearer invalid-token");

    assert.equal(response.status, 401);
  });

  it("rejects a user who is not a project/workspace member", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/columns`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
});

describe("listing columns", () => {
  it("returns the four default columns in their correct order", async () => {
    const response = await getColumns();

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const result = response.body.data;

    assert.deepEqual(
      result.map((column: { name: string }) => column.name),
      ["To do", "In progress", "In review", "Done"],
    );

    assert.deepEqual(
      result.map((column: { isDone: boolean }) => column.isDone),
      [false, false, false, true],
    );
  });

  it("returns only columns belonging to the requested project", async () => {
    const response = await getColumns(otherProjectId);

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.length, 4);
  });
});

describe("adding a column", () => {
  it("rejects an empty column name", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/columns`)
      .set(auth(ids.member))
      .send({ name: "" });

    assert.equal(response.status, 400);
  });

  it("does not allow an outsider to add a column", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/columns`)
      .set(auth(ids.outsider))
      .send({ name: "Blocked" });

    assert.equal(response.status, 403);
  });
  it("allows a project member to add a column at the end", async () => {
    const response = await request(app)
      .post(`/api/v1/projects/${projectId}/columns`)
      .set(auth(ids.member))
      .send({ name: "Blocked" });

    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.data.name, "Blocked");
    assert.equal(response.body.data.isDone, false);

    const listResponse = await getColumns();

    assert.equal(listResponse.status, 200);

    const result = listResponse.body.data;

    assert.equal(result.length, 5);
    assert.equal(result[4].id, response.body.data.id);
    assert.equal(result[4].name, "Blocked");
  });
});

describe("renaming a column", () => {
  it("allows a project member to rename a column", async () => {
    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/${columns.todo}`)
      .set(auth(ids.member))
      .send({ name: "Backlog" });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.name, "Backlog");
  });
  it("rejects an empty column name", async () => {
    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/${columns.todo}`)
      .set(auth(ids.member))
      .send({ name: "" });

    assert.equal(response.status, 400);
  });

  it("does not allow an outsider to rename a column", async () => {
    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/${columns.todo}`)
      .set(auth(ids.outsider))
      .send({ name: "Unauthorized" });

    assert.equal(response.status, 403);
  });
  it("allows renaming the Done column", async () => {
    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/${columns.done}`)
      .set(auth(ids.member))
      .send({ name: "Completed" });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.name, "Completed");
    assert.equal(response.body.data.isDone, true);
  });

  it("returns 404 when the column does not belong to the project", async () => {
    const otherColumns = await getColumns(otherProjectId);
    const otherColumnId = otherColumns.body.data[0].id;

    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/${otherColumnId}`)
      .set(auth(ids.member))
      .send({ name: "Wrong Project" });

    assert.equal(response.status, 404);
  });
});

describe("reordering columns", () => {
  it("reorders all columns according to the supplied IDs", async () => {
    const currentResponse = await getColumns();
    const currentIds = currentResponse.body.data.map(
      (column: { id: string }) => column.id,
    );

    const newOrder = [...currentIds].reverse();

    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/order`)
      .set(auth(ids.member))
      .send({ columnIds: newOrder });

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.deepEqual(
      response.body.data.map((column: { id: string }) => column.id),
      newOrder,
    );
  });

  it("rejects an order with missing columns", async () => {
    const currentResponse = await getColumns();
    const currentIds = currentResponse.body.data.map(
      (column: { id: string }) => column.id,
    );

    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/order`)
      .set(auth(ids.member))
      .send({ columnIds: currentIds.slice(1) });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_COLUMN_ORDER");
  });

  it("rejects duplicate column IDs", async () => {
    const currentResponse = await getColumns();
    const currentIds = currentResponse.body.data.map(
      (column: { id: string }) => column.id,
    );

    const invalidOrder = [...currentIds];
    invalidOrder[1] = invalidOrder[0];

    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/order`)
      .set(auth(ids.member))
      .send({ columnIds: invalidOrder });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_COLUMN_ORDER");
  });

  it("rejects a column ID belonging to another project", async () => {
    const otherColumns = await getColumns(otherProjectId);
    const otherColumnId = otherColumns.body.data[0].id;

    const currentResponse = await getColumns();
    const currentIds = currentResponse.body.data.map(
      (column: { id: string }) => column.id,
    );

    const invalidOrder = [...currentIds];
    invalidOrder[0] = otherColumnId;

    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/columns/order`)
      .set(auth(ids.member))
      .send({ columnIds: invalidOrder });

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_COLUMN_ORDER");
  });
});
describe("deleting a column", () => {
  it("deletes an empty column", async () => {
    const response = await request(app)
      .delete(`/api/v1/projects/${projectId}/columns/${columns.inReview}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual(response.body.data, {
      message: "Column deleted successfully",
    });
    const listResponse = await getColumns();

    assert.equal(
      listResponse.body.data.some(
        (column: { id: string }) => column.id === columns.inReview,
      ),
      false,
    );
  });
  it("does not allow an outsider to delete a column", async () => {
    const response = await request(app)
      .delete(`/api/v1/projects/${projectId}/columns/${columns.inReview}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
  it("does not allow deleting the Done column", async () => {
    const response = await request(app)
      .delete(`/api/v1/projects/${projectId}/columns/${columns.done}`)
      .set(auth(ids.member));

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "DONE_COLUMN_UNDELETABLE");
  });

  it("returns 404 when the column does not exist in the project", async () => {
    const otherColumns = await getColumns(otherProjectId);
    const otherColumnId = otherColumns.body.data[0].id;

    const response = await request(app)
      .delete(`/api/v1/projects/${projectId}/columns/${otherColumnId}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, "COLUMN_NOT_FOUND");
  });
});
