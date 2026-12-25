import { prisma } from "./database";
import { generateNKeysBetween } from "fractional-indexing";
import { badRequest, conflict, notFound, prismaCode } from "../errors/httpError";
import { TaskPriority } from "../generated/prisma/enums";
import {
  CreateTaskInput,
  ListTasksQuery,
  UpdateTaskInput,
} from "../validators/task";
import { notifyTaskAssignments } from "./taskNotifications";
import { sendNotificationEmails } from "./notification";
import { ensureTaskNotArchived } from "../utils/ensureTaskNotArchived";
import { Prisma } from "../generated/prisma/client";

const taskInclude = {
  project: {
    select: {
      key: true,
    },
  },
  column: {
    select: {
      id: true,
      name: true,
    },
  },
  assignees: {
    select: {
      assignedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  },
  labels: {
    select: {
      label: {
        select: {
          id: true,
          name: true,
          color: true,
        },
      },
    },
  },
};

type TaskWithRelations = {
  id: string;
  projectId: string;
  columnId: string;
  number: number;
  title: string;
  description: string | null;
  priority: TaskPriority;
  position: string;
  dueDate: Date | null;
  creatorId: string | null;
  completedAt: Date | null;
  completedById: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  project: {
    key: string;
  };
  column: {
    id: string;
    name: string;
  };
  assignees: {
    assignedAt: Date;
    user: {
      id: string;
      name: string;
      email: string;
    };
  }[];
  labels: {
    label: {
      id: string;
      name: string;
      color: string;
    };
  }[];
};

const presentTask = (task: TaskWithRelations) => {
  const { project, assignees, labels, ...data } = task;

  return {
    ...data,
    reference: `${project.key}-${task.number}`,
    assignees: assignees.map((assignment) => ({
      id: assignment.user.id,
      name: assignment.user.name,
      email: assignment.user.email,
      assignedAt: assignment.assignedAt,
    })),

    labels: labels.map((taskLabel) => ({
      id: taskLabel.label.id,
      name: taskLabel.label.name,
      color: taskLabel.label.color,
    })),
  };
};

export const getAllTasks = async (
  projectId: string,
  query: ListTasksQuery,
) => {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const sortBy = query.sortBy ?? "position";
  const sortOrder = query.sortOrder ?? "asc";

  const where: Prisma.TaskWhereInput = {
    projectId,
    archivedAt: query.archived === true ? { not: null } : null,

    ...(query.columnId && {
      columnId: query.columnId,
    }),

    ...(query.assigneeId && {
      assignees: {
        some: {
          userId: query.assigneeId,
        },
      },
    }),

    ...(query.priority && {
      priority: query.priority,
    }),

    ...(query.search && {
      OR: [
        {
          title: {
            contains: query.search,
            mode: "insensitive",
          },
        },
        {
          description: {
            contains: query.search,
            mode: "insensitive",
          },
        },
      ],
    }),
  };

  const orderBy: Prisma.TaskOrderByWithRelationInput[] = [
    { columnId: "asc" },
    { [sortBy]: sortOrder },
  ];

  const [tasks, total] = await prisma.$transaction([
    prisma.task.findMany({
      where,
      include: taskInclude,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.task.count({ where }),
  ]);

  return {
    data: tasks.map((task) => presentTask(task)),
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

export const getTaskById = async (taskId: string) => {
  const task = await prisma.task.findUnique({
    where: {
      id: taskId,
    },
    include: taskInclude,
  });

  if (!task) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  return presentTask(task);
};

export const getTaskByReference = async (
  projectId: string,
  reference: string,
) => {
  // 1. Check if project exists
  const project = await prisma.project.findUnique({
    where: {
      id: projectId,
    },
    select: {
      key: true,
    },
  });

  if (!project) {
    throw notFound("PROJECT_NOT_FOUND", "Project not found");
  }

  // 2. Extract the reference parts using RegExp (project key, number)
  const match = new RegExp(/^([A-Z]{2,5})-(\d+)$/).exec(reference);

  if (match?.[1] !== project.key) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  const number = Number(match[2]);

  // 3. Find the task using the compound unique key
  const task = await prisma.task.findUnique({
    where: {
      projectId_number: {
        projectId,
        number,
      },
    },
    include: taskInclude,
  });

  if (!task) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  return presentTask(task);
};

export const createTask = async (
  projectId: string,
  userId: string,
  data: CreateTaskInput,
) => {
  return prisma.$transaction(async (tx) => {
    // 1. Check that the column belongs to this project.
    const column = await tx.column.findFirst({
      where: {
        id: data.columnId,
        projectId,
      },
      select: {
        id: true,
        isDone: true,
      },
    });

    if (!column) {
      throw notFound("COLUMN_NOT_FOUND", "Column not found in this project");
    }

    // 2. Atomically reserve the next task number.
    const project = await tx.project.update({
      where: {
        id: projectId,
      },
      data: {
        nextTaskNumber: {
          increment: 1,
        },
      },
      select: {
        key: true,
        nextTaskNumber: true,
      },
    });

    const number = project.nextTaskNumber - 1;

    // 3. Find the last task in this column.
    const lastTask = await tx.task.findFirst({
      where: {
        projectId,
        columnId: data.columnId,
      },
      orderBy: {
        position: "desc",
      },
      select: {
        position: true,
      },
    });

    // 4. Generate a position after the last task.
    const positions = generateNKeysBetween(lastTask?.position ?? null, null, 1);

    const position = positions[0];

    if (!position) {
      throw new Error("Failed to generate task position");
    }

    // 5. Create the task.
    const task = await tx.task.create({
      data: {
        projectId,
        columnId: data.columnId,
        number,
        title: data.title,
        description: data.description ?? null,
        priority: data.priority ?? "MEDIUM",
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        position,
        creatorId: userId,
        completedAt: column.isDone ? new Date() : null,
        completedById: column.isDone ? userId : null,
      },
      include: taskInclude,
    });

    return presentTask(task);
  });
};

export const updateTask = async (taskId: string, data: UpdateTaskInput) => {
  const existingTask = await prisma.task.findUnique({
    where: {
      id: taskId,
    },
    select: {
      id: true,
      archivedAt: true,
    },
  });

  if (!existingTask) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  // An archived task can only be restored.
  if (existingTask.archivedAt !== null) {
    throw conflict("TASK_ARCHIVED", "Archived task cannot be modified");
  }

  const task = await prisma.task.update({
    where: {
      id: taskId,
    },
    data: {
      ...(data.title !== undefined && {
        title: data.title,
      }),
      ...(data.description !== undefined && {
        description: data.description,
      }),
      ...(data.priority !== undefined && {
        priority: data.priority,
      }),
      ...(data.dueDate !== undefined && {
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
      }),
    },
    include: taskInclude,
  });

  return presentTask(task);
};

export const deleteTask = async (taskId: string) => {
  const existingTask = await prisma.task.findUnique({
    where: {
      id: taskId,
    },
    select: {
      id: true,
    },
  });

  if (!existingTask) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  return await prisma.task.delete({
    where: {
      id: taskId,
    },
  });
};

export const archiveTask = async (taskId: string) => {
  const existingTask = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      archivedAt: true,
    },
  });

  if (!existingTask) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  if (existingTask.archivedAt !== null) {
    throw conflict("TASK_ALREADY_ARCHIVED", "Task is already archived");
  }

  const task = await prisma.task.update({
    where: { id: taskId },
    data: {
      archivedAt: new Date(),
    },
    include: taskInclude,
  });
  return presentTask(task);
};

export const restoreTask = async (taskId: string) => {
  const existingTask = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      archivedAt: true,
    },
  });

  if (!existingTask) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  if (existingTask.archivedAt === null) {
    throw conflict("TASK_NOT_ARCHIVED", "Task is not archived");
  }

  const task = await prisma.task.update({
    where: { id: taskId },
    data: {
      archivedAt: null,
    },
    include: taskInclude,
  });

  return presentTask(task);
};

export const assignTask = async (
  taskId: string,
  userId: string,
  actorId: string,
) => {
  // 1. Check whether the task exists
  const task = await ensureTaskNotArchived(taskId);

  // 2. Check whether the user belongs to the task's project
  const projectMember = await prisma.projectMember.findFirst({
    where: {
      projectId: task.projectId,
      userId,
    },
    select: {
      id: true,
    },
  });

  if (!projectMember) {
    throw badRequest(
      "USER_NOT_PROJECT_MEMBER",
      "Assignee must be a member of this project",
    );
  }

  // 3. Check whether the user is already assigned
  const existingAssignment = await prisma.taskAssignee.findFirst({
    where: {
      taskId,
      userId,
    },
  });

  if (existingAssignment) {
    throw conflict(
      "ALREADY_ASSIGNED",
      "User is already assigned to this task",
    );
  }

  // 4. Create the assignment 
  let notificationIds: (string | null)[];
  try {
    notificationIds = await prisma.$transaction(async (tx) => {
      await tx.taskAssignee.create({
        data: {
          taskId,
          userId,
        },
      });

      return notifyTaskAssignments(
        tx,
        taskId,
        actorId,
        [userId],
      );
    });
  } catch (error) {
    if (prismaCode(error) === "P2002")
      throw conflict("ALREADY_ASSIGNED", "User is already assigned to this task");
    throw error;
  }
  // 5. Send emails only after the transaction commits.
  await sendNotificationEmails(notificationIds);
  
  // 6. Return the updated task
  const updatedTask = await prisma.task.findUniqueOrThrow({
    where: { id: taskId },
    include: taskInclude,
  });

  return presentTask(updatedTask);
};

export const unassignTask = async (
  taskId: string,
  userId: string,
) => {
  // 1. Check whether the task exists
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      archivedAt: true,
    },
  });

  if (!task) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  if (task.archivedAt !== null) {
    throw conflict(
      "TASK_ARCHIVED",
      "Archived task cannot be modified",
    );
  }

  // 2. Check whether this assignment exists
  const assignment = await prisma.taskAssignee.findFirst({
    where: {
      taskId,
      userId,
    },
  });

  if (!assignment) {
    throw notFound(
      "ASSIGNMENT_NOT_FOUND",
      "This user is not assigned to the task",
    );
  }

  // 3. Delete the assignment
  await prisma.taskAssignee.delete({
    where: {
      taskId_userId: {
        taskId,
        userId,
      },
    },
  });

  // 4. Return the updated task
  const updatedTask = await prisma.task.findUniqueOrThrow({
    where: { id: taskId },
    include: taskInclude,
  });

  return presentTask(updatedTask);
};
