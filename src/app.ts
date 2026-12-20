import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { logger } from "./lib/logger";
import healthRouter from "./routes/health";
import authRouter from "./routes/auth";
import meRouter from "./routes/me";
import projectRouter from "./routes/project";
import columnRouter from "./routes/column";
import memberRouter from "./routes/projectMember";
import taskRouter from "./routes/task";
import labelRouter from "./routes/label";
import checkListRouter from "./routes/checklist";
import { errorHandler } from "./middleware/errorHandler";

const app = express();

app.set(
  "trust proxy",
  env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === "production" ? 1 : 0)
);

const allowedOrigins = env.CORS_ORIGIN
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(pinoHttp({ logger }));
app.use(helmet());
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.use("/api/v1", healthRouter);
app.use("/api/v1", authRouter);
app.use("/api/v1", meRouter);
app.use("/api/v1", projectRouter);
app.use("/api/v1", columnRouter);
app.use("/api/v1", memberRouter);
app.use("/api/v1", taskRouter);
app.use("/api/v1", labelRouter);
app.use("/api/v1", checkListRouter);
app.get("/", (_req, res) => {
  res.send("API is running");
});

app.use((_req, res) => {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found",
    },
  });
});

app.use(errorHandler);

export default app;