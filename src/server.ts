import { env } from "./config/env";
import app from "./app";
import { prisma } from "./services/database";
import { logger } from "./lib/logger";

const port = env.PORT;

const server = app.listen(port, (error) => {
  if (error) {
    logger.error({ err: error }, "Server failed to start");
    process.exit(1);
  }

  console.log(`Server running at http://localhost:${port}`);
});

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log("Graceful shutdown started");

  server.close(async (error) => {
    if (error) {
      console.error("Could not close the HTTP server", error);
      process.exitCode = 1;
    } else {
      console.log("HTTP server closed successfully");
    }

    try {
      await prisma.$disconnect();
      console.log("Prisma disconnected successfully");
    } catch (error) {
      console.error("Could not disconnect Prisma", error);
      process.exitCode = 1;
    }
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);