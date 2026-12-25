import { prisma } from "../services/database";
import { notify } from "../services/notification";
import { logger } from "../lib/logger";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function getBeirutDate(now: Date) {
  const parts = formatter.formatToParts(now);

  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
  };
}

export function getTomorrowDate(now = new Date()): Date {
  const { year, month, day } = getBeirutDate(now);

  return new Date(Date.UTC(year, month - 1, day + 1));
}

export async function runDueTomorrowNotifications(
  now = new Date(),
): Promise<number> {
  const tomorrow = getTomorrowDate(now);
  const dateKey = tomorrow.toISOString().slice(0, 10);

  return prisma.$transaction(async (tx) => {
    const tasks = await tx.task.findMany({
      where: {
        dueDate: tomorrow,
        completedAt: null,
        column: {
          isDone: false,
        },
        archivedAt: null,
      },
      select: {
        id: true,
        projectId: true,
        assignees: {
          select: {
            userId: true,
          },
        },
      },
    });

    let createdCount = 0;

    for (const task of tasks) {
      for (const assignee of task.assignees) {
        const id = await notify({
          recipientId: assignee.userId,
          type: "TASK_DUE_SOON",
          projectId: task.projectId,
          taskId: task.id,
          deduplicationKey:
            `TASK_DUE_SOON:${assignee.userId}:${task.id}:${dateKey}`,
        }, tx);

        if (id) createdCount++;
      }
    }

    return createdCount;
  }, {
    timeout: 30000,
  });
}

export function startDueTomorrowJob() {
  let lastRunDay = "";
  let active: Promise<void> | undefined;

  function tick() {
    const now = new Date();
    const { year, month, day, hour } = getBeirutDate(now);

    const today = `${year}-${month}-${day}`;

    if (hour < 8 || lastRunDay === today || active) {
      return;
    }

    active = runDueTomorrowNotifications(now)
      .then((count) => {
        lastRunDay = today;

        logger.info(
          { count },
          "Daily due tomorrow notification job completed",
        );
      })
      .catch((error) => {
        logger.error(
          { err: error },
          "Daily notification job failed",
        );
      })
      .finally(() => {
        active = undefined;
      });
  }

  const timer = setInterval(tick, 30000);

  tick();

  return async () => {
    clearInterval(timer);
    await active;
  };
}
