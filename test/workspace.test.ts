import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("workspace.test.ts");

const RUN = `workspace-test-${randomUUID()}`;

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

before(async () => {
  ids.owner = await makeUser("owner");
  ids.admin = await makeUser("admin");
  ids.member = await makeUser("member");
  ids.viewer = await makeUser("viewer");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Workspace Test",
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
});

after(async () => {
  try {
    const testUsers = await prisma.user.findMany({
      where: {
        email: { startsWith: RUN },
      },
      select: {
        id: true,
      },
    });

    const testUserIds = testUsers.map((user) => user.id);

    await prisma.workspace.deleteMany({
      where: {
        OR: [{ slug: { startsWith: RUN } }, { ownerId: { in: testUserIds } }],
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

describe("GET /api/v1/workspaces/:workspaceId", () => {
  it("should allow the owner to access the workspace", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.equal(response.body.data.id, workspaceId);
    assert.equal(response.body.data.name, "Workspace Test");
  });
  it("should return 404 when a non-member accesses the workspace", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 404);
  });
  it("should return 401 when the user is not authenticated", async () => {
    const response = await request(app).get(
      `/api/v1/workspaces/${workspaceId}`,
    );

    assert.equal(response.status, 401);
  });
});
describe("POST /api/v1/workspaces", () => {
  it("should create a workspace and make the creator its OWNER", async () => {
    const response = await request(app)
      .post("/api/v1/workspaces")
      .set(auth(ids.outsider))
      .send({ name: "New Test Workspace" });

    assert.equal(response.status, 201);
    assert.equal(response.body.data.name, "New Test Workspace");
    assert.equal(response.body.data.ownerId, ids.outsider);

    const membership = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId: response.body.data.id,
        userId: ids.outsider,
      },
    });

    assert.equal(membership?.role, "OWNER");
  });

  it("should return 401 when an unauthenticated user creates a workspace", async () => {
    const response = await request(app)
      .post("/api/v1/workspaces")
      .send({ name: "Unauthorized Workspace" });

    assert.equal(response.status, 401);
  });

  it("should return 400 when the workspace name is empty", async () => {
    const response = await request(app)
      .post("/api/v1/workspaces")
      .set(auth(ids.outsider))
      .send({ name: "" });

    assert.equal(response.status, 400);
  });
});
describe("GET /api/v1/workspaces", () => {
  it("should return only workspaces where the user is a member", async () => {
    const response = await request(app)
      .get("/api/v1/workspaces")
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.body.data));

    const workspaceIds = response.body.data.map(
      (workspace: { id: string }) => workspace.id,
    );

    assert.ok(workspaceIds.includes(workspaceId));
  });

  it("should not return workspaces belonging to other users", async () => {
    const response = await request(app)
      .get("/api/v1/workspaces")
      .set(auth(ids.outsider));

    assert.equal(response.status, 200);

    const workspaceIds = response.body.data.map(
      (workspace: { id: string }) => workspace.id,
    );

    assert.ok(!workspaceIds.includes(workspaceId));
  });

  it("should return 401 when an unauthenticated user lists workspaces", async () => {
    const response = await request(app).get("/api/v1/workspaces");

    assert.equal(response.status, 401);
  });
});

describe("PATCH /api/v1/workspaces/:workspaceId", () => {
  it("should allow the OWNER to rename the workspace", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.owner))
      .send({ name: "Updated By Owner" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.name, "Updated By Owner");
  });

  it("should allow the ADMIN to rename the workspace", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.admin))
      .send({ name: "Updated By Admin" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.name, "Updated By Admin");
  });

  it("should return 403 when a MEMBER tries to rename the workspace", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.member))
      .send({ name: "Updated By Member" });

    assert.equal(response.status, 403);
  });

  it("should return 403 when a VIEWER tries to rename the workspace", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.viewer))
      .send({ name: "Updated By Viewer" });

    assert.equal(response.status, 403);
  });

  it("should return 404 when a non-member tries to rename the workspace", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.outsider))
      .send({ name: "Updated By Outsider" });

    assert.equal(response.status, 404);
  });
});

describe("DELETE /api/v1/workspaces/:workspaceId", () => {
  it("should return 403 when an ADMIN tries to delete the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.admin));

    assert.equal(response.status, 403);
  });

  it("should return 403 when a MEMBER tries to delete the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.member));

    assert.equal(response.status, 403);
  });

  it("should return 403 when a VIEWER tries to delete the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("should return 404 when a non-member tries to delete the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 404);
  });

  it("should allow the OWNER to delete the workspace", async () => {
    const workspace = await prisma.workspace.create({
      data: {
        name: "Workspace To Delete",
        slug: `${RUN}-workspace-to-delete`,
        ownerId: ids.owner,
        members: {
          create: {
            userId: ids.owner,
            role: "OWNER",
          },
        },
      },
    });

    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 204);

    const deletedWorkspace = await prisma.workspace.findUnique({
      where: { id: workspace.id },
    });

    assert.equal(deletedWorkspace, null);
  });

  it("should return 401 when an unauthenticated user tries to delete a workspace", async () => {
    const response = await request(app).delete(
      `/api/v1/workspaces/${workspaceId}`,
    );

    assert.equal(response.status, 401);
  });
});

describe("GET /api/v1/workspaces/:workspaceId/members", () => {
  it("should allow the OWNER to list workspace members", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.body.data));
    assert.equal(response.body.data.length, 4);
  });

  it("should allow the ADMIN to list workspace members", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);
  });

  it("should allow the MEMBER to list workspace members", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);
  });

  it("should allow the VIEWER to list workspace members", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 200);
  });

  it("should return 404 when a non-member tries to list workspace members", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/members`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 404);
  });
});

describe("PATCH /api/v1/workspaces/:workspaceId/members/:memberId", () => {
  it("should allow the OWNER to change a MEMBER's role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.owner))
      .send({ role: "VIEWER" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "VIEWER");

    // Restore the original role for the following tests.
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.member,
        },
      },
      data: { role: "MEMBER" },
    });
  });

  it("should allow an ADMIN to change a MEMBER to VIEWER", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.admin))
      .send({ role: "VIEWER" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "VIEWER");

    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.member,
        },
      },
      data: { role: "MEMBER" },
    });
  });

  it("should prevent an ADMIN from promoting a MEMBER to ADMIN", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.admin))
      .send({ role: "ADMIN" });

    assert.equal(response.status, 403);
  });

  it("should prevent an ADMIN from changing another ADMIN's role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.admin}`)
      .set(auth(ids.admin))
      .send({ role: "MEMBER" });

    assert.equal(response.status, 403);
  });

  it("should return 403 when a MEMBER tries to change another member's role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.viewer}`)
      .set(auth(ids.member))
      .send({ role: "MEMBER" });

    assert.equal(response.status, 403);
  });

  it("should return 403 when a VIEWER tries to change another member's role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.viewer))
      .send({ role: "VIEWER" });

    assert.equal(response.status, 403);
  });

  it("should return 404 when a non-member tries to change a role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.outsider))
      .send({ role: "VIEWER" });

    assert.equal(response.status, 404);
  });

  it("should allow the OWNER to promote a MEMBER to ADMIN", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.owner))
      .send({ role: "ADMIN" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "ADMIN");

    // Restore the original role.
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.member,
        },
      },
      data: { role: "MEMBER" },
    });
  });

  it("should allow the OWNER to promote a MEMBER to OWNER", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.owner))
      .send({ role: "OWNER" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "OWNER");

    // Restore the original role.
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.member,
        },
      },
      data: { role: "MEMBER" },
    });
    //restore the workspace original primary owner
    await prisma.workspace.update({
      where: { id: workspaceId },
      data: { ownerId: ids.owner },
    });
  });

  it("should allow the OWNER to demote an ADMIN to MEMBER", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.admin}`)
      .set(auth(ids.owner))
      .send({ role: "MEMBER" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "MEMBER");

    // Restore the original role.
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.admin,
        },
      },
      data: { role: "ADMIN" },
    });
  });

  it("should allow an ADMIN to promote a VIEWER to MEMBER", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.viewer}`)
      .set(auth(ids.admin))
      .send({ role: "MEMBER" });

    assert.equal(response.status, 200);
    assert.equal(response.body.data.role, "MEMBER");

    // Restore the original role.
    await prisma.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.viewer,
        },
      },
      data: { role: "VIEWER" },
    });
  });

  it("should prevent an ADMIN from changing an OWNER's role", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.owner}`)
      .set(auth(ids.admin))
      .send({ role: "MEMBER" });

    assert.equal(response.status, 403);
  });
});

describe("DELETE /api/v1/workspaces/:workspaceId/members/:memberId", () => {
  it("should allow the OWNER to remove a MEMBER", async () => {
    const targetId = await makeUser("owner-removal-target");

    await prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: targetId,
        role: "MEMBER",
      },
    });

    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${targetId}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 200);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: targetId,
        },
      },
    });

    assert.equal(membership, null);
  });

  it("should allow the ADMIN to remove a MEMBER", async () => {
    const targetId = await makeUser("admin-removal-target");

    await prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: targetId,
        role: "MEMBER",
      },
    });

    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${targetId}`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);
  });

  it("should prevent an ADMIN from removing another ADMIN", async () => {
    const anotherAdminId = await makeUser("another-admin");

    await prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: anotherAdminId,
        role: "ADMIN",
      },
    });

    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${anotherAdminId}`)
      .set(auth(ids.admin));

    assert.equal(response.status, 403);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: anotherAdminId,
        },
      },
    });

    assert.equal(membership?.role, "ADMIN");
  });

  it("should return 403 when a MEMBER tries to remove another member", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${ids.viewer}`)
      .set(auth(ids.member));

    assert.equal(response.status, 403);
  });

  it("should return 403 when a VIEWER tries to remove another member", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("should return 404 when a non-member tries to remove a member", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${ids.member}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 404);
  });
});

it("should remove project membership and open task assignments while preserving completed task assignments", async () => {
  // 1. Create a user who belongs to the workspace.
  const targetId = await makeUser("removal-side-effects-target");

  await prisma.workspaceMember.create({
    data: {
      workspaceId,
      userId: targetId,
      role: "MEMBER",
    },
  });

  // 2. Create a project through the API.
  const projectResponse = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(ids.member))
    .send({
      name: "Removal Side Effects Project",
      key: "RSE",
      color: "#2563EB",
    });

  assert.equal(
    projectResponse.status,
    201,
    JSON.stringify(projectResponse.body),
  );

  const projectId = projectResponse.body.data.id;

  // 3. Add the target user to the project.
  await prisma.projectMember.create({
    data: {
      projectId,
      userId: targetId,
      role: "MEMBER",
    },
  });

  // 4. Find the default To do and Done columns.
  const columns = await prisma.column.findMany({
    where: { projectId },
  });

  const todoColumn = columns.find((column) => !column.isDone);
  const doneColumn = columns.find((column) => column.isDone);

  assert.ok(todoColumn);
  assert.ok(doneColumn);

  // 5. Create one open task and one completed task.
  const openTask = await prisma.task.create({
    data: {
      projectId,
      columnId: todoColumn.id,
      number: 1,
      title: "Open task",
      position: "a0",
    },
  });

  const completedTask = await prisma.task.create({
    data: {
      projectId,
      columnId: doneColumn.id,
      number: 2,
      title: "Completed task",
      position: "a1",
      completedAt: new Date(),
    },
  });

  // 6. Assign the target user to both tasks.
  await prisma.taskAssignee.createMany({
    data: [
      { taskId: openTask.id, userId: targetId },
      { taskId: completedTask.id, userId: targetId },
    ],
  });

  // 7. Remove the user from the workspace.
  const response = await request(app)
    .delete(`/api/v1/workspaces/${workspaceId}/members/${targetId}`)
    .set(auth(ids.owner));

  assert.equal(response.status, 200);

  // 8. Their project membership must be deleted.
  const projectMembership = await prisma.projectMember.findUnique({
    where: {
      projectId_userId: {
        projectId,
        userId: targetId,
      },
    },
  });

  assert.equal(projectMembership, null);

  // 9. Their open task assignment must be deleted.
  const openAssignment = await prisma.taskAssignee.findUnique({
    where: {
      taskId_userId: {
        taskId: openTask.id,
        userId: targetId,
      },
    },
  });

  assert.equal(openAssignment, null);

  // 10. Their completed task assignment must remain.
  const completedAssignment = await prisma.taskAssignee.findUnique({
    where: {
      taskId_userId: {
        taskId: completedTask.id,
        userId: targetId,
      },
    },
  });

  assert.ok(completedAssignment);
});

describe("DELETE /api/v1/workspaces/:workspaceId/leave", () => {
  it("should allow a MEMBER to leave the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/leave`)
      .set(auth(ids.member));

    assert.equal(response.status, 200);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.member,
        },
      },
    });

    assert.equal(membership, null);
  });

  it("should allow a VIEWER to leave the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/leave`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 200);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.viewer,
        },
      },
    });

    assert.equal(membership, null);
  });

  it("should allow an ADMIN to leave the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/leave`)
      .set(auth(ids.admin));

    assert.equal(response.status, 200);
  });

  it("should prevent the only OWNER from leaving the workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/leave`)
      .set(auth(ids.owner));

    assert.equal(response.status, 409);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.owner,
        },
      },
    });

    assert.equal(membership?.role, "OWNER");
  });

  it("should return 404 when a non-member tries to leave a workspace", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/leave`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 404);
  });

  it("should return 401 when an unauthenticated user tries to leave", async () => {
    const response = await request(app).delete(
      `/api/v1/workspaces/${workspaceId}/leave`,
    );

    assert.equal(response.status, 401);
  });
});

describe("Workspace ownership protection", () => {
  it("should prevent the only OWNER from demoting themselves", async () => {
    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.owner}`)
      .set(auth(ids.owner))
      .send({ role: "ADMIN" });

    assert.equal(response.status, 409);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.owner,
        },
      },
    });

    assert.equal(membership?.role, "OWNER");
  });

  it("should prevent the only OWNER from removing themselves", async () => {
    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${ids.owner}`)
      .set(auth(ids.owner));

    assert.equal(response.status, 409);

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.owner,
        },
      },
    });

    assert.equal(membership?.role, "OWNER");
  });

  it("should allow another OWNER to be assigned and update ownerId when the primary OWNER is demoted", async () => {
    const secondOwnerId = await makeUser("second-owner");

    await prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: secondOwnerId,
        role: "OWNER",
      },
    });

    const response = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${ids.owner}`)
      .set(auth(ids.owner))
      .send({ role: "ADMIN" });

    assert.equal(response.status, 200);

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
    });

    const oldOwnerMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: ids.owner,
        },
      },
    });

    const newOwnerMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: secondOwnerId,
        },
      },
    });

    assert.equal(oldOwnerMembership?.role, "ADMIN");
    assert.equal(newOwnerMembership?.role, "OWNER");
    assert.equal(workspace?.ownerId, secondOwnerId);
  });
});

describe("Ownership transfer when removing the primary OWNER", () => {
  it("should transfer ownership to another OWNER when the primary OWNER is removed", async () => {
    const primaryOwnerId = await makeUser("primary-owner");
    const secondOwnerId = await makeUser("second-owner-removal");

    const workspace = await prisma.workspace.create({
      data: {
        name: "Ownership Transfer Test",
        slug: `${RUN}-ownership-transfer`,
        ownerId: primaryOwnerId,
        members: {
          create: [
            { userId: primaryOwnerId, role: "OWNER" },
            { userId: secondOwnerId, role: "OWNER" },
          ],
        },
      },
    });

    const response = await request(app)
      .delete(`/api/v1/workspaces/${workspace.id}/members/${primaryOwnerId}`)
      .set(auth(secondOwnerId));

    assert.equal(response.status, 200);

    const updatedWorkspace = await prisma.workspace.findUnique({
      where: { id: workspace.id },
    });

    const removedMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: workspace.id,
          userId: primaryOwnerId,
        },
      },
    });

    const remainingMembership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: workspace.id,
          userId: secondOwnerId,
        },
      },
    });

    assert.equal(removedMembership, null);
    assert.equal(remainingMembership?.role, "OWNER");
    assert.equal(updatedWorkspace?.ownerId, secondOwnerId);
  });
});
