import { prisma } from "./database";
import { conflict, notFound, prismaCode } from "../errors/httpError";
import { UpdateLabelInput } from "../validators/label";
import { ensureTaskNotArchived } from "../utils/ensureTaskNotArchived";
import { CreateLabelInput } from "../validators/label";

export const getWorkspaceLabels = async (workspaceId: string) => {
  return prisma.label.findMany({
    where: { workspaceId },
    orderBy: { name: "asc" },
  });
};

export const createLabel = async (
  workspaceId: string,
  data: CreateLabelInput,
) => {
  const existing = await prisma.label.findUnique({
    where: {
      workspaceId_name: {
        workspaceId,
        name: data.name,
      },
    },
  });

  if (existing) {
    throw conflict(
      "LABEL_ALREADY_EXISTS",
      "A label with this name already exists",
    );
  }

  try{
    const label = await prisma.label.create({
      data: {
        workspaceId,
        name: data.name,
        color: data.color,
      },
    });

    return label;

  }catch(error){
    if(prismaCode(error) === "P2002")
      throw conflict("LABEL_ALREADY_EXISTS", "This label is already exists in workspace")
    throw error
  }
};

export const updateLabel = async (labelId: string, data: UpdateLabelInput) => {
  const label = await prisma.label.findUnique({
    where: { id: labelId },
  });

  if (!label) {
    throw notFound("LABEL_NOT_FOUND", "Label not found");
  }

  if (data.name && data.name !== label.name) {
    const existing = await prisma.label.findUnique({
      where: {
        workspaceId_name: {
          workspaceId: label.workspaceId,
          name: data.name,
        },
      },
    });

    if (existing) {
      throw conflict(
        "LABEL_ALREADY_EXISTS",
        "A label with this name already exists",
      );
    }
  }

  try{
    return await prisma.label.update({
      where: { id: labelId },
      data: {
        ...(data.name !== undefined && {
          name: data.name,
        }),
        ...(data.color !== undefined && {
          color: data.color,
        }),
      },
    });
  }catch(error){
    if(prismaCode(error) === "P2002")
      throw conflict("LABEL_ALREADY_EXISTS", "This label name is already exists in workspace")
    throw error
  }
};

export const deleteLabel = async (labelId: string) => {
  const label = await prisma.label.findUnique({
    where: { 
      id: labelId
    },
  });

  if (!label) {
    throw notFound("LABEL_NOT_FOUND", "Label not found");
  }

  // TaskLabel records are removed by the database cascade.
  return await prisma.label.delete({
    where: { id: labelId },
  });
};

export const attachLabelToTask = async (taskId: string, labelId: string) => {
  const [task, label] = await prisma.$transaction([
    prisma.task.findUnique({
      where: { id: taskId },
      select: { 
        id: true, 
        archivedAt: true,
        project: { 
          select: { 
            workspaceId: true 
          } 
        } 
      },
    }),
    prisma.label.findUnique({
      where: { 
        id: labelId 
      },
      select: { 
        id: true, 
        workspaceId: true 
      },
    }),
  ]);

  if (!task) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }
  
  if (task.archivedAt !== null) {
    throw conflict("TASK_ARCHIVED", "Archived task cannot be modified");
  }

  if (!label) {
    throw notFound("LABEL_NOT_FOUND", "Label not found");
  }

  if (task.project.workspaceId !== label.workspaceId) {
    throw conflict(
      "LABEL_WORKSPACE_MISMATCH",
      "The label does not belong to this task's workspace",
    );
  }

  const existing = await prisma.taskLabel.findUnique({
    where: {
      taskId_labelId: { taskId, labelId },
    },
  });

  if (existing) {
    throw conflict(
      "LABEL_ALREADY_ATTACHED",
      "This label is already attached to the task",
    );
  }

  try{
    return await prisma.taskLabel.create({
      data: { taskId, labelId },
      include: { label: true },
    });
  }catch(error){
    if(prismaCode(error) === "P2002")
      throw conflict("LABEL_ALREADY_EXISTS", "This label name is already exists in workspace")
    throw error
  }
};

export const removeLabelFromTask = async (taskId: string, labelId: string) => {
  await ensureTaskNotArchived(taskId);
  const taskLabel = await prisma.taskLabel.findUnique({
    where: {
      taskId_labelId: { taskId, labelId },
    },
  });

  if (!taskLabel) {
    throw notFound(
      "TASK_LABEL_NOT_FOUND",
      "This label is not attached to the task",
    );
  }

  await prisma.taskLabel.delete({
    where: {
      taskId_labelId: { taskId, labelId },
    },
  });

  return { message: "Label removed from task successfully" };
};
