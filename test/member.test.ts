import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("member.test.ts");

const RUN = `member-test-${randomUUID()}`;

const ids = {
  owner: "",
  member: "",
  viewer: "",
  target: "",
  outsider: "",
  projectMember: "",
};

let workspaceId = "";
let projectId = "";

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
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set(auth(ids.member))
    .send({
      name: "Member Test Project",
      key: "MBT",
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data as { id: string };
}

async function getMembers(userId = ids.member) {
  return request(app)
    .get(`/api/v1/projects/${projectId}/members`)
    .set(auth(userId));
}

async function addMember(
  userId: string,
  role?: "ADMIN" | "MEMBER" | "VIEWER",
  requesterId = ids.member,
) {
  return request(app)
    .post(`/api/v1/projects/${projectId}/members`)
    .set(auth(requesterId))
    .send({
      userId,
      ...(role ? { role } : {}),
    });
}

async function removeMember(targetUserId: string, requesterId = ids.member) {
  return request(app)
    .delete(`/api/v1/projects/${projectId}/members/${targetUserId}`)
    .set(auth(requesterId));
}

async function updateMemberRole(
  targetUserId: string,
  role: "ADMIN" | "MEMBER" | "VIEWER",
  requesterId = ids.member,
) {
  return request(app)
    .patch(`/api/v1/projects/${projectId}/members/${targetUserId}`)
    .set(auth(requesterId))
    .send({ role });
}

before(async () => {
  ids.owner = await makeUser("owner");
  ids.member = await makeUser("member");
  ids.viewer = await makeUser("viewer");
  ids.target = await makeUser("target");
  ids.outsider = await makeUser("outsider");
  ids.projectMember = await makeUser("project-member");

  const workspace = await prisma.workspace.create({
    data: {
      name: "Member Test Workspace",
      slug: `${RUN}-workspace`,
      ownerId: ids.owner,
      members: {
        create: [
          { userId: ids.owner, role: "OWNER" },
          { userId: ids.member, role: "MEMBER" },
          { userId: ids.viewer, role: "MEMBER" },
          { userId: ids.target, role: "MEMBER" },
          { userId: ids.projectMember, role: "MEMBER" },
        ],
      },
    },
  });

  workspaceId = workspace.id;

  projectId = (await createProject()).id;

  // Add a viewer to the project for read-only permission tests.
  await prisma.projectMember.create({
    data: {
      projectId,
      userId: ids.viewer,
      role: "VIEWER",
    },
  });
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

describe("member authentication", () => {
  it("rejects a request without a token", async () => {
    const response = await request(app).get(
      `/api/v1/projects/${projectId}/members`,
    );

    assert.equal(response.status, 401);
  });

  it("rejects a garbage token", async () => {
    const response = await request(app)
      .get(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", "Bearer not-a-jwt");

    assert.equal(response.status, 401);
  });

  it("rejects a user who does not belong to the project", async () => {
    const response = await getMembers(ids.outsider);

    assert.equal(response.status, 403);
  });
});

describe("getting project members", () => {
  it("returns the project members", async () => {
    const response = await getMembers();

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const members = response.body.data;

    assert.equal(members.length, 2);

    assert.ok(
      members.some(
        (member: { user: { id: string } }) => member.user.id === ids.member,
      ),
    );

    assert.ok(
      members.some(
        (member: { user: { id: string } }) => member.user.id === ids.viewer,
      ),
    );
  });

  it("includes each member's role and user information", async () => {
    const response = await getMembers();

    assert.equal(response.status, 200);

    const member = response.body.data.find(
      (item: { user: { id: string } }) => item.user.id === ids.member,
    );

    assert.ok(member);
    assert.equal(member.role, "ADMIN");
    assert.equal(member.user.id, ids.member);
    assert.equal(member.user.name, "member");
    assert.ok(member.joinedAt);
  });

  it("allows a viewer to read the member list", async () => {
    const response = await getMembers(ids.viewer);

    assert.equal(response.status, 200, JSON.stringify(response.body));
  });
});

describe("adding project members", () => {
  it("adds a member with the default MEMBER role", async () => {
    const response = await addMember(ids.target);

    assert.equal(response.status, 201, JSON.stringify(response.body));

    assert.equal(response.body.data.role, "MEMBER");
    assert.equal(response.body.data.user.id, ids.target);
    assert.equal(response.body.data.user.name, "target");

    const membersResponse = await getMembers();

    assert.equal(membersResponse.status, 200);

    assert.ok(
      membersResponse.body.data.some(
        (member: { user: { id: string } }) => member.user.id === ids.target,
      ),
    );
  });

  it("rejects adding the same member twice", async () => {
    const response = await addMember(ids.target);

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "ALREADY_MEMBER");
  });

  it("rejects adding a user who is not in the workspace", async () => {
    const response = await addMember(ids.outsider);

    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "USER_NOT_IN_WORKSPACE");
  });

  it("allows adding a member with a specified role", async () => {
    const anotherUserId = await makeUser("another");

    await prisma.workspaceMember.create({
      data: {
        workspaceId,
        userId: anotherUserId,
        role: "MEMBER",
      },
    });

    const response = await addMember(anotherUserId, "VIEWER");

    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.data.role, "VIEWER");
    assert.equal(response.body.data.user.id, anotherUserId);
  });

  it("rejects a viewer from adding members", async () => {
    const response = await addMember(ids.target, "MEMBER", ids.viewer);

    assert.equal(response.status, 403);
  });
});

describe("removing project members", () => {
  it("prevents a project MEMBER from removing a project ADMIN", async () => {
    const response = await removeMember(
      ids.member,
      ids.projectMember,
    );

    assert.equal(response.status, 403);

    // Verify the ADMIN is still a project member.
    const membership = await prisma.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId: ids.member,
        },
      },
    });

    assert.ok(membership);
    assert.equal(membership.role, "ADMIN");
  });
  it("removes an existing project member", async () => {
    const response = await removeMember(ids.target);

    assert.equal(response.status, 200, JSON.stringify(response.body));

    assert.deepEqual(response.body.data, {
      message: "Member removed successfully",
    });

    const membersResponse = await getMembers();

    assert.equal(membersResponse.status, 200);

    assert.equal(
      membersResponse.body.data.some(
        (member: { user: { id: string } }) => member.user.id === ids.target,
      ),
      false,
    );
  });

  it("returns 404 when the user is not a project member", async () => {
    const response = await removeMember(ids.outsider);

    assert.equal(response.status, 404, JSON.stringify(response.body));
    assert.equal(response.body.error.code, "MEMBER_NOT_FOUND");
  });

  it("rejects a viewer from removing members", async () => {
    const response = await removeMember(ids.viewer, ids.viewer);

    assert.equal(response.status, 403);
  });
});

describe("updating project member roles", () => {
  it("prevents a project MEMBER from adding someone as ADMIN", async () => {
    // Create a real project MEMBER.
    await prisma.projectMember.create({
      data: {
        projectId,
        userId: ids.projectMember,
        role: "MEMBER",
      },
    });

    // ids.target belongs to the workspace but is not in the project.
    const response = await addMember(
      ids.target,
      "ADMIN",
      ids.projectMember,
    );

    assert.equal(response.status, 403);

    // Verify that the target was not added.
    const membership = await prisma.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId: ids.target,
        },
      },
    });

    assert.equal(membership, null);
  });

  it("allows a project ADMIN to change a MEMBER role to VIEWER", async () => {
    // Add target as a MEMBER first.
    const added = await addMember(ids.target, "MEMBER");

    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.data.role, "MEMBER");

    // Change MEMBER to VIEWER.
    const response = await updateMemberRole(ids.target, "VIEWER");

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.role, "VIEWER");

    // Verify the database.
    const updatedMember = await prisma.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: {
          projectId,
          userId: ids.target,
        },
      },
    });

    assert.equal(updatedMember.role, "VIEWER");
  });

  it("returns 404 when updating a user who is not a project member", async () => {
    const response = await updateMemberRole(ids.outsider, "VIEWER");

    assert.equal(response.status, 404);
    assert.equal(response.body.error.code, "MEMBER_NOT_FOUND");
  });

  it("rejects a viewer from changing member roles", async () => {
    const response = await updateMemberRole(ids.member, "VIEWER", ids.viewer);

    assert.equal(response.status, 403);
  });

  it("rejects an invalid project role", async () => {
    const response = await request(app)
      .patch(`/api/v1/projects/${projectId}/members/${ids.member}`)
      .set(auth(ids.member))
      .send({ role: "OWNER" });

    assert.equal(response.status, 400);
  });

  it("prevents the last project ADMIN from being demoted", async () => {
    const response = await updateMemberRole(ids.member, "MEMBER");

    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "LAST_ADMIN");
  });
});
