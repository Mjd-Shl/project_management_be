import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";

import app from "../src/app";
import { prisma } from "../src/services/database";
import { generateAccessToken } from "../src/lib/tokens";
import { assertNotProduction } from "../prisma/guard";

assertNotProduction("label.test.ts");

const RUN = `label-test-${randomUUID()}`;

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

const passwordHash = "test-password-hash";

type LabelResponse = {
  id: string;
  name: string;
  color: string;
};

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
      name: "Label Test Project",
      key: "LBL",
      color: "#2563EB",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data;
}

async function createTask() {
  const response = await request(app)
    .post(`/api/v1/projects/${projectId}/tasks`)
    .set(auth(ids.member))
    .send({
      title: `Task ${randomUUID()}`,
      columnId,
      priority: "MEDIUM",
    });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data;
}

async function createLabel(
  name = `Label ${randomUUID()}`,
  color = "#2563EB",
) {
  const response = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/labels`)
    .set(auth(ids.member))
    .send({ name, color });

  assert.equal(response.status, 201, JSON.stringify(response.body));

  return response.body.data as LabelResponse;
}

async function getLabels(userId = ids.member) {
  return request(app)
    .get(`/api/v1/workspaces/${workspaceId}/labels`)
    .set(auth(userId));
}

async function beforeSetup() {
  ids.owner = await makeUser("owner");
  ids.member = await makeUser("member");
  ids.viewer = await makeUser("viewer");
  ids.outsider = await makeUser("outsider");

  const workspace = await prisma.workspace.create({
    data: {
        name: `${RUN} Workspace`,
        slug: `${RUN}-workspace`,
        ownerId: ids.owner,
        members: {
        create: [
            {
            userId: ids.owner,
            role: "OWNER",
            },
            {
            userId: ids.member,
            role: "MEMBER",
            },
            {
            userId: ids.viewer,
            role: "VIEWER",
            },
        ],
        },
    },
    });

  workspaceId = workspace.id;

  const project = await createProject();

  projectId = project.id;

  const todoColumn = project.columns.find(
    (column: { name: string }) => column.name === "To do",
  );

  assert.ok(todoColumn, "Default To do column was not created");

  columnId = todoColumn.id;

  const task = await createTask();

  taskId = task.id;
}

before(async () => {
  await beforeSetup();
});

after(async () => {
  try {
    await prisma.workspace.deleteMany({
      where: {
        slug: {
          startsWith: RUN,
        },
      },
    });

    await prisma.user.deleteMany({
      where: {
        email: {
          startsWith: RUN,
        },
      },
    });
  } finally {
    await prisma.$disconnect();
  }
});

describe("getting workspace labels", () => {
  it("allows a workspace member to list labels", async () => {
    const label = await createLabel();

    const response = await getLabels();

    assert.equal(response.status, 200);

    assert.ok(
      response.body.data.some(
        (item: LabelResponse) => item.id === label.id,
      ),
    );
  });

  it("allows the workspace owner to list labels", async () => {
    const response = await getLabels(ids.owner);

    assert.equal(response.status, 200);
  });

  it("does not allow an outsider to list labels", async () => {
    const response = await getLabels(ids.outsider);

    assert.equal(response.status, 403);
  });

  it("does not allow an unauthenticated user to list labels", async () => {
    const response = await request(app).get(
      `/api/v1/workspaces/${workspaceId}/labels`,
    );

    assert.equal(response.status, 401);
  });

  it("returns 403 for an unknown workspace", async () => {
    const response = await request(app)
      .get(`/api/v1/workspaces/${randomUUID()}/labels`)
      .set(auth(ids.member));

    assert.equal(response.status, 403);
  });
});

describe("adding workspace labels", () => {
  it("does not allow creating two labels with the same name in a workspace", async () => {
    const name = `Duplicate ${randomUUID()}`;

    await createLabel(name);

    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.member))
      .send({
        name,
        color: "#EF4444",
      });

    assert.equal(response.status, 409);
  });
  it("does not allow a workspace viewer to create a label", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.viewer))
      .send({
        name: `Viewer Label ${randomUUID()}`,
        color: "#EF4444",
      });

    assert.equal(response.status, 403);
  });
  it("allows a workspace member to create a label", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.member))
      .send({
        name: `Bug ${randomUUID()}`,
        color: "#EF4444",
      });

    assert.equal(response.status, 201, JSON.stringify(response.body));

    assert.equal(response.body.data.name.startsWith("Bug "), true);
    assert.equal(response.body.data.color, "#EF4444");
  });

  it("allows the workspace owner to create a label", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.owner))
      .send({
        name: `Feature ${randomUUID()}`,
        color: "#22C55E",
      });

    assert.equal(response.status, 201, JSON.stringify(response.body));
  });

  it("does not allow an outsider to create a label", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.outsider))
      .send({
        name: "Unauthorized",
        color: "#EF4444",
      });

    assert.equal(response.status, 404);
  });

  it("does not allow an unauthenticated user to create a label", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .send({
        name: "Unauthorized",
        color: "#EF4444",
      });

    assert.equal(response.status, 401);
  });

  it("does not allow creating a label with an empty name", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.member))
      .send({
        name: "",
        color: "#EF4444",
      });

    assert.equal(response.status, 400);
  });

  it("does not allow creating a label with an invalid color", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/labels`)
      .set(auth(ids.member))
      .send({
        name: `Invalid Color ${randomUUID()}`,
        color: "red",
      });

    assert.equal(response.status, 400);
  });

  it("returns 404 when creating a label in an unknown workspace", async () => {
    const response = await request(app)
      .post(`/api/v1/workspaces/${randomUUID()}/labels`)
      .set(auth(ids.member))
      .send({
        name: "Unknown Workspace",
        color: "#EF4444",
      });

    assert.equal(response.status, 404);
  });
});

describe("updating a label", () => {
  it("does not allow a workspace viewer to update a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.viewer))
      .send({
        name: `Unauthorized ${randomUUID()}`,
      });

    assert.equal(response.status, 403);

    const unchangedLabel = await prisma.label.findUnique({
      where: { id: label.id },
    });

    assert.equal(unchangedLabel?.name, label.name);
  });
  it("does not allow renaming a label to an existing label name", async () => {
    const firstLabel = await createLabel(`First ${randomUUID()}`);
    const secondLabel = await createLabel(`Second ${randomUUID()}`);

    const response = await request(app)
      .patch(`/api/v1/labels/${firstLabel.id}`)
      .set(auth(ids.member))
      .send({
        name: secondLabel.name,
      });

    assert.equal(response.status, 409);

    const unchangedLabel = await prisma.label.findUnique({
      where: { id: firstLabel.id },
    });

    assert.equal(unchangedLabel?.name, firstLabel.name);
  });
  it("allows a workspace member to update a label name", async () => {
    const label = await createLabel();

    const newName = `Updated ${randomUUID()}`;

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member))
      .send({
        name: newName,
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.name, newName);
  });

  it("allows a workspace member to update a label color", async () => {
    const label = await createLabel();

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member))
      .send({
        color: "#22C55E",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.color, "#22C55E");
  });

  it("allows updating both label name and color", async () => {
    const label = await createLabel();

    const newName = `Updated ${randomUUID()}`;

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member))
      .send({
        name: newName,
        color: "#F59E0B",
      });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.data.name, newName);
    assert.equal(response.body.data.color, "#F59E0B");
  });

  it("does not allow updating a label with an empty name", async () => {
    const label = await createLabel();

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member))
      .send({
        name: "",
      });

    assert.equal(response.status, 400);
  });

  it("does not allow updating a label with an invalid color", async () => {
    const label = await createLabel();

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member))
      .send({
        color: "blue",
      });

    assert.equal(response.status, 400);
  });

  it("does not allow an outsider to update a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .patch(`/api/v1/labels/${label.id}`)
      .set(auth(ids.outsider))
      .send({
        name: "Unauthorized",
      });

    assert.equal(response.status, 403);
  });

  it("returns 404 when updating an unknown label", async () => {
    const response = await request(app)
      .patch(`/api/v1/labels/${randomUUID()}`)
      .set(auth(ids.member))

    assert.equal(response.status, 404);
  });
});

describe("deleting a label", () => {
  it("does not allow a workspace viewer to delete a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .delete(`/api/v1/labels/${label.id}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);

    const existingLabel = await prisma.label.findUnique({
      where: { id: label.id },
    });

    assert.ok(existingLabel);
  });
  it("allows a workspace member to delete a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .delete(`/api/v1/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const deletedLabel = await prisma.label.findUnique({
      where: { id: label.id },
    });

    assert.equal(deletedLabel, null);
  });

  it("does not allow an outsider to delete a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .delete(`/api/v1/labels/${label.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("returns 404 when deleting an unknown label", async () => {
    const response = await request(app)
      .delete(`/api/v1/labels/${randomUUID()}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });
});

describe("assign task label", () => {
  it("allows a project member to attach a label to a task", async () => {
    const label = await createLabel();

    const response = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 201, JSON.stringify(response.body));

    const attachedLabel = await prisma.taskLabel.findUnique({
      where: {
        taskId_labelId: {
          taskId,
          labelId: label.id,
        },
      },
    });

    assert.ok(attachedLabel);
  });

  it("does not allow attaching the same label twice", async () => {
    const label = await createLabel();

    const firstResponse = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(
      firstResponse.status,
      201,
      JSON.stringify(firstResponse.body),
    );

    const secondResponse = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(secondResponse.status, 409);
  });

  it("does not allow a viewer to attach a label", async () => {
    const label = await createLabel();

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

    const response = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to attach a label", async () => {
    const label = await createLabel();

    const response = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("returns 404 when attaching an unknown task", async () => {
    const label = await createLabel();

    const response = await request(app)
      .post(`/api/v1/tasks/${randomUUID()}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });

  it("returns 404 when attaching an unknown label", async () => {
    const response = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${randomUUID()}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });
});

describe("unassign task label", () => {
  it("allows a project member to remove a label from a task", async () => {
    const label = await createLabel();

    const attachResponse = await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(
      attachResponse.status,
      201,
      JSON.stringify(attachResponse.body),
    );

    const response = await request(app)
      .delete(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 200, JSON.stringify(response.body));

    const removedLabel = await prisma.taskLabel.findUnique({
      where: {
        taskId_labelId: {
          taskId,
          labelId: label.id,
        },
      },
    });

    assert.equal(removedLabel, null);
  });

  it("does not allow a viewer to remove a label", async () => {
    const label = await createLabel();

    await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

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

    const response = await request(app)
      .delete(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.viewer));

    assert.equal(response.status, 403);
  });

  it("does not allow an outsider to remove a label", async () => {
    const label = await createLabel();

    await request(app)
      .post(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    const response = await request(app)
      .delete(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.outsider));

    assert.equal(response.status, 403);
  });

  it("returns 404 when removing a label that is not attached", async () => {
    const label = await createLabel();

    const response = await request(app)
      .delete(`/api/v1/tasks/${taskId}/labels/${label.id}`)
      .set(auth(ids.member));

    assert.equal(response.status, 404);
  });
});
