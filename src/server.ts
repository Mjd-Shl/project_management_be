import { env } from "./config/env";
import app from "./app";
import { prisma } from "./services/database";
import { startDueTomorrowJob } from "./jobs/dueTomorrow";

const port = env.PORT;

const server = app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});

const stopDueTomorrowJob = startDueTomorrowJob();

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log("Graceful shutdown started");

  const jobStopped = stopDueTomorrowJob();

  server.close(async (error) => {
    if (error) {
      console.error("Could not close the HTTP server", error);
      process.exitCode = 1;
    } else {
      console.log("HTTP server closed successfully");
    }

    try {
      await jobStopped;
      await prisma.$disconnect();
      console.log("Prisma disconnected successfully");
    } catch (error) {
      console.error("Could not complete shutdown", error);
      process.exitCode = 1;
    }
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
