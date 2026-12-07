import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("project.test.ts");

const RUN = `project-test-${randomUUID()}`;

const ids = {
  owner: "",
  admin: "",
  member: "",
  viewer: "",
  outsider: "",
};

let workspaceId = "";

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

async function createProject() {
  return request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(ids.member))
    .send({
      name: "Test Project",
      key: "TST",
      color: "#2563EB",
    });
}

before(async () => {
  ids.owner = await makeUser("owner");
  ids.admin = await makeUser("admin");
  ids.member = await makeUser("member");
  ids.viewer = await makeUser("viewer");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId: ids.owner,
      members: {
        create: [
          { userId: ids.owner, role: "OWNER" },
          { userId: ids.admin, role: "ADMIN" },
          { userId: ids.member, role: "MEMBER" },
          { userId: ids.viewer, role: "MEMBER" },
        ],
      },
    },
  });

  workspaceId = workspace.id;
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

describe("project authentication", () => {
  it("rejects a request without a token", async () => {
    const response = await request(app).get(
      `/api/v1/workspaces/${workspaceId}/projects`,
    );

    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, "UNAUTHORIZED");
  });

  it("rejects a garbage token", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects`)
      .set("Authorization", "Bearer not-a-jwt");

    assert.equal(response.status, 401);
  });
});

describe("creating a project", () => {
  it("a member can create a project, joins it, and gets four default columns", async () => {
    const response = await createProject();

    assert.equal(response.status, 201, JSON.stringify(response.body));

    const project = response.body.data;

    assert.ok(project.id);
    assert.equal(project.key, "TST");

    // Check the default columns.
    const columnsResponse = await request(app)
      .get(`/api/v1/projects/${project.id}/columns`)
      .set(auth(ids.member));

    assert.equal(
      columnsResponse.status,
      200,
      JSON.stringify(columnsResponse.body),
    );

    const columns = columnsResponse.body.data;

    assert.deepEqual(
      columns.map((column: { name: string }) => column.name),
      ["To do", "In progress", "In review", "Done"],
    );

    assert.deepEqual(
      columns.map((column: { isDone: boolean }) => column.isDone),
      [false, false, false, true],
    );

    // Check that the creator was automatically added as a project member.
    const membersResponse = await request(app)
      .get(`/api/v1/projects/${project.id}/members`)
      .set(auth(ids.member));

    assert.equal(
      membersResponse.status,
      200,
      JSON.stringify(membersResponse.body),
    );

    const members = membersResponse.body.data;

    assert.equal(members.length, 1);
    assert.equal(members[0].user.id, ids.member);
  });
});

async function createProjectWithKey(
  key: string,
  userId = ids.member,
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(userId))
    .send({
      name: `Project ${key}`,
      key,
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data as {
    id: string;
    name: string;
    key: string;
    archivedAt: string | null;
  };
}

async function addViewer(projectId: string) {
  await prisma.projectMember.create({
    data: {
      projectId,
      userId: ids.viewer,
      role: "VIEWER",
    },
  });
}

describe("listing projects", () => {
  it("allows workspace owners and admins to see all projects", async () => {
    const project = await createProjectWithKey("LST");

    for (const userId of [ids.owner, ids.admin]) {
      const response = await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/projects`)
        .set(auth(userId));

      assert.equal(response.status, 200);

      const projects = response.body.data;

      assert.ok(
        projects.some(
          (item: { id: string }) => item.id === project.id,
        ),
      );

      assert.equal(response.body.meta.page, 1);
      assert.equal(response.body.meta.pageSize, 20);
    }
  });

  it("allows a project member to see their projects", async () => {
    const project = await createProjectWithKey("LMB");

    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);

    assert.ok(
      response.body.data.some(
        (item: { id: string }) => item.id === project.id,
      ),
    );
  });

  it("does not allow an outsider to list workspace projects", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("supports pagination", async () => {
    await createProjectWithKey("PG1");
    await createProjectWithKey("PG2");

    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects?page=1&pageSize=1`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.length, 1);
    assert.equal(response.body.meta.page, 1);
    assert.equal(response.body.meta.pageSize, 1);
    assert.ok(response.body.meta.total >= 2);
  });
});

describe("getting a project", () => {
  it("allows a project member to view a project", async () => {
    const project = await createProjectWithKey("GET");

    const response = await request(app)
      .get(`/api/v1/projects/${project.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.id, project.id);
    assert.equal(response.body.data.key, "GET");

    assert.ok(Array.isArray(response.body.data.columns));
    assert.ok(Array.isArray(response.body.data.members));
  });

  it("allows a viewer to read a project", async () => {
    const project = await createProjectWithKey("VWR");
    await addViewer(project.id);

    const response = await request(app)
      .get(`/api/v1/projects/${project.id}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 200);
  });

  it("rejects a user who is not a project member", async () => {
    const project = await createProjectWithKey("OUT");

    const response = await request(app)
      .get(`/api/v1/projects/${project.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
});

describe("updating a project", () => {
  it("allows a project member to update project details", async () => {
    const project = await createProjectWithKey("UPD");

    const response = await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set(auth(ids.member))
      .send({
        name: "Updated Project",
        color: "#156778",
        description: "Updated description",
      });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.name, "Updated Project");
    assert.equal(response.body.data.color, "#156778");
    assert.equal(response.body.data.description, "Updated description");
  });

  it("allows workspace owners and admins to update any project", async () => {
    const project = await createProjectWithKey("ADM");

    for (const userId of [ids.owner, ids.admin]) {
      const response = await request(app)
        .patch(`/api/v1/projects/${project.id}`)
        .set(auth(userId))
        .send({ name: "Updated by workspace admin" });

      assert.equal(response.status, 200);
    }
  });

  it("does not allow viewers to update a project", async () => {
    const project = await createProjectWithKey("VUP");
    await addViewer(project.id);

    const response = await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set(auth(ids.viewer))
      .send({ name: "Viewer update" });

    assert.equal(response.status, 403);
  });

  it("rejects an empty update body", async () => {
    const project = await createProjectWithKey("EMP");

    const response = await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set(auth(ids.member))
      .send({});

    assert.equal(response.status, 400);
  });
});

describe("archiving and restoring projects", () => {
  it("allows a project member to archive a project", async () => {
    const project = await createProjectWithKey("ARC");

    const response = await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);
    assert.ok(response.body.data.archivedAt);
  });

  it("shows archived projects when archived=true", async () => {
    const project = await createProjectWithKey("ARL");

    await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.member));

    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/projects?archived=true`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);

    assert.ok(
      response.body.data.some(
        (item: { id: string }) => item.id === project.id,
      ),
    );
  });

  it("does not allow viewers to archive a project", async () => {
    const project = await createProjectWithKey("VAR");
    await addViewer(project.id);

    const response = await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow a project member to restore a project", async () => {
    const project = await createProjectWithKey("RES");

    await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.member));

    const response = await request(app)
      .post(`/api/v1/projects/${project.id}/unarchive`)
      .set(auth(ids.member));

    assert.equal(response.status, 403);
  });

  it("allows workspace owners and admins to restore a project", async () => {
    const project = await createProjectWithKey("RST");

    await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.member));

    const response = await request(app)
      .post(`/api/v1/projects/${project.id}/unarchive`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.archivedAt, null);
  });

  it("allows workspace admins to restore a project", async () => {
    const project = await createProjectWithKey("RAD");

    await request(app)
      .post(`/api/v1/projects/${project.id}/archive`)
      .set(auth(ids.member));

    const response = await request(app)
      .post(`/api/v1/projects/${project.id}/unarchive`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.archivedAt, null);
  });
});

describe("deleting a project", () => {
  it("does not allow a project member to delete a project", async () => {
    const project = await createProjectWithKey("DMB");

    const response = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 403);

    const existingProject = await prisma.project.findUnique({
      where: { id: project.id },
    });

    assert.ok(existingProject);
  });

  it("allows a workspace owner to delete a project", async () => {
    const project = await createProjectWithKey("DEL");

    const response = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.equal(response.body.data, "Deleted Successfully");

    const deletedProject = await prisma.project.findUnique({
      where: { id: project.id },
    });

    assert.equal(deletedProject, null);
  });

  it("allows a workspace admin to delete a project", async () => {
    const project = await createProjectWithKey("DAD");

    const response = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);

    const deletedProject = await prisma.project.findUnique({
      where: { id: project.id },
    });

    assert.equal(deletedProject, null);
  });

  it("does not allow an outsider to delete a project", async () => {
    const project = await createProjectWithKey("DOT");

    const response = await request(app)
      .delete(`/api/v1/projects/${project.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });
});
