import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID, createHash } from "node:crypto";
import request from "supertest";
import app from "../src/app";
import { prisma } from "../src/services/database";
import {
  setTestMailSender,
  type EmailMessage,
} from "../src/services/mail";

const prefix = `invite-test-${randomUUID()}`;
const password = "TestPassword123";

const emails: EmailMessage[] = [];

type TestUser = {
  id: string;
  email: string;
  authorization: string;
};

let owner: TestUser;
let admin: TestUser;
let member: TestUser;
let workspaceId = "";

setTestMailSender(async (message) => {
  emails.push(message);
});

function makeEmail() {
  return `${prefix}-${randomUUID()}@example.com`;
}

function hashToken(token: string) {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

async function registerUser(): Promise<TestUser> {
  const email = makeEmail();

  const response = await request(app)
    .post("/api/v1/auth/register")
    .send({
      name: "Invitation Test User",
      email,
      password,
    })
    .expect(201);

  return {
    id: response.body.data.user.id,
    email,
    authorization: `Bearer ${response.body.data.accessToken}`,
  };
}

function getInvitationToken(email: string): string {
  const message = emails
    .filter((item) => item.to === email)
    .at(-1);

  assert.ok(message);

  const match = message.text.match(
    /[?&]token=([a-f0-9]{64})/
  );

  assert.ok(match);

  const token = match[1];

  assert.ok(token);
  assert.ok(message.html.includes(token));

  return token;
}

function invitationPath() {
  return `/api/v1/workspaces/${workspaceId}/invitations`;
}

async function invite(
  sender: TestUser,
  email: string,
  role: "ADMIN" | "MEMBER" = "MEMBER"
) {
  return request(app)
    .post(invitationPath())
    .set("Authorization", sender.authorization)
    .send({ email, role })
    .expect(201);
}

before(async () => {
  owner = await registerUser();
  admin = await registerUser();
  member = await registerUser();

  const workspace = await prisma.workspace.create({
    data: {
      name: "Invitation Test Workspace",
      slug: prefix,
      ownerId: owner.id,
    },
  });

  workspaceId = workspace.id;

  await prisma.workspaceMember.createMany({
    data: [
      {
        workspaceId,
        userId: owner.id,
        role: "OWNER",
      },
      {
        workspaceId,
        userId: admin.id,
        role: "ADMIN",
      },
      {
        workspaceId,
        userId: member.id,
        role: "MEMBER",
      },
    ],
  });
});

after(async () => {
  setTestMailSender();

  try {
    if (workspaceId) {
      await prisma.invitation.deleteMany({
        where: { workspaceId },
      });

      await prisma.workspaceMember.deleteMany({
        where: { workspaceId },
      });

      await prisma.workspace.deleteMany({
        where: { id: workspaceId },
      });
    }

    await prisma.user.deleteMany({
      where: {
        email: { startsWith: prefix },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

test("workspace invitation permissions and pending list", async () => {
  const ownerInvite = await invite(
    owner,
    makeEmail(),
    "ADMIN"
  );

  assert.equal(ownerInvite.body.data.role, "ADMIN");

  const adminInvite = await invite(
    admin,
    makeEmail(),
    "MEMBER"
  );

  assert.equal(adminInvite.body.data.role, "MEMBER");

  const forbiddenAdmin = await request(app)
    .post(invitationPath())
    .set("Authorization", admin.authorization)
    .send({
      email: makeEmail(),
      role: "ADMIN",
    })
    .expect(403);

  assert.equal(
    forbiddenAdmin.body.error.code,
    "FORBIDDEN"
  );

  const forbiddenMember = await request(app)
    .post(invitationPath())
    .set("Authorization", member.authorization)
    .send({
      email: makeEmail(),
      role: "MEMBER",
    })
    .expect(403);

  assert.equal(
    forbiddenMember.body.error.code,
    "FORBIDDEN"
  );

  const list = await request(app)
    .get(invitationPath())
    .set("Authorization", owner.authorization)
    .expect(200);

  assert.equal(list.body.data.length, 2);
  assert.equal(list.body.meta.total, 2);
  assert.equal(list.body.meta.page, 1);
  assert.equal(list.body.meta.pageSize, 20);

  assert.ok(list.body.data[0].invitedBy);
  assert.ok(list.body.data[0].expiresAt);

  const paginated = await request(app)
    .get(`${invitationPath()}?page=1&pageSize=1`)
    .set("Authorization", owner.authorization)
    .expect(200);

  assert.equal(paginated.body.data.length, 1);
  assert.equal(paginated.body.meta.total, 2);
});

test("a promoted co-owner can send workspace invitations", async () => {
  const promotion = await request(app)
    .patch(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
    .set("Authorization", owner.authorization)
    .send({ role: "OWNER" })
    .expect(200);

  assert.equal(promotion.body.data.role, "OWNER");

  const response = await invite(member, makeEmail(), "MEMBER");

  assert.equal(response.body.data.role, "MEMBER");
  assert.equal(response.body.data.invitedBy.id, member.id);
});

test("invitation token is hashed, expires after seven days and is single use", async () => {
  const invitedUser = await registerUser();

  await prisma.user.update({
    where: { id: invitedUser.id },
    data: { emailNotifications: false },
  });

  const response = await invite(
    owner,
    invitedUser.email
  );

  const invitation = response.body.data;
  const token = getInvitationToken(invitedUser.email);

  assert.equal(invitation.status, "PENDING");
  assert.equal(invitation.invitedBy.id, owner.id);
  assert.equal(invitation.tokenHash, undefined);

  const stored = await prisma.invitation.findUniqueOrThrow({
    where: { id: invitation.id },
  });

  assert.equal(stored.tokenHash, hashToken(token));
  assert.notEqual(stored.tokenHash, token);

  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  const remaining = stored.expiresAt.getTime() - Date.now();

  assert.ok(remaining <= sevenDays);
  assert.ok(remaining > sevenDays - 60000);

  const mismatch = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", owner.authorization)
    .send({ token })
    .expect(409);

  assert.equal(
    mismatch.body.error.code,
    "INVITE_EMAIL_MISMATCH"
  );

  const accepted = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token })
    .expect(200);

  assert.equal(accepted.body.data.role, "MEMBER");

  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId: invitedUser.id,
      },
    },
  });

  assert.ok(membership);
  assert.equal(membership.role, "MEMBER");

  const reused = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token })
    .expect(409);

  assert.equal(reused.body.error.code, "INVITE_USED");
});

test("resending rotates the token and invalidates the old link", async () => {
  const invitedUser = await registerUser();

  const response = await invite(
    owner,
    invitedUser.email
  );

  const id = response.body.data.id;
  const oldToken = getInvitationToken(invitedUser.email);

  const oldExpiry = new Date(Date.now() + 60000);

  await prisma.invitation.update({
    where: { id },
    data: {
      expiresAt: oldExpiry,
    },
  });

  const resent = await request(app)
    .post(`/api/v1/invitations/${id}/resend`)
    .set("Authorization", owner.authorization)
    .expect(200);

  const newToken = getInvitationToken(invitedUser.email);

  assert.notEqual(newToken, oldToken);

  assert.ok(
    new Date(resent.body.data.expiresAt) > oldExpiry
  );

  const invalid = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token: oldToken })
    .expect(404);

  assert.equal(
    invalid.body.error.code,
    "INVITE_NOT_FOUND"
  );

  await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token: newToken })
    .expect(200);
});

test("cancelled invitation cannot be accepted", async () => {
  const invitedUser = await registerUser();

  const response = await invite(
    owner,
    invitedUser.email
  );

  const id = response.body.data.id;
  const token = getInvitationToken(invitedUser.email);

  await request(app)
    .delete(`/api/v1/invitations/${id}`)
    .set("Authorization", owner.authorization)
    .expect(200);

  const rejected = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token })
    .expect(409);

  assert.equal(
    rejected.body.error.code,
    "INVITE_CANCELLED"
  );

  const list = await request(app)
    .get(invitationPath())
    .set("Authorization", owner.authorization)
    .expect(200);

  assert.equal(
    list.body.data.some(
      (item: { id: string }) => item.id === id
    ),
    false
  );
});

test("expired invitation cannot be accepted", async () => {
  const invitedUser = await registerUser();

  const response = await invite(
    owner,
    invitedUser.email
  );

  const token = getInvitationToken(invitedUser.email);

  await prisma.invitation.update({
    where: {
      id: response.body.data.id,
    },
    data: {
      expiresAt: new Date(Date.now() - 60000),
    },
  });

  const rejected = await request(app)
    .post("/api/v1/invitations/accept")
    .set("Authorization", invitedUser.authorization)
    .send({ token })
    .expect(409);

  assert.equal(
    rejected.body.error.code,
    "INVITE_EXPIRED"
  );
});

test("resending an expired invitation cannot create duplicate active invitations", async () => {
  const email = makeEmail();

  const oldInvitation = await invite(owner, email);
  const oldId = oldInvitation.body.data.id;

  await prisma.invitation.update({
    where: { id: oldId },
    data: {
      expiresAt: new Date(Date.now() - 60000),
    },
  });

  await invite(owner, email);

  const rejected = await request(app)
    .post(`/api/v1/invitations/${oldId}/resend`)
    .set("Authorization", owner.authorization)
    .expect(409);

  assert.equal(
    rejected.body.error.code,
    "INVITE_ALREADY_EXISTS"
  );

  const active = await prisma.invitation.count({
    where: {
      workspaceId,
      email,
      status: "PENDING",
      expiresAt: { gt: new Date() },
    },
  });

  assert.equal(active, 1);
});

test("unauthenticated users cannot manage or accept invitations", async () => {
  await request(app)
    .get(invitationPath())
    .expect(401);

  await request(app)
    .post(invitationPath())
    .send({
      email: makeEmail(),
      role: "MEMBER",
    })
    .expect(401);

  await request(app)
    .post("/api/v1/invitations/accept")
    .send({
      token: "a".repeat(64),
    })
    .expect(401);
});