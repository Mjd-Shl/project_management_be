import type { Request, Response } from "express";
import type { z } from "zod";
import { checkDatabase } from "../services/database";
import type { healthQuerySchema } from "../validators/health";

type HealthQuery = z.infer<typeof healthQuerySchema>;

export async function getHealth(_req: Request, res: Response) {
  const { detail } = res.locals.validated as HealthQuery;
  const start = performance.now();

  try {
    await checkDatabase();

    const responseTimeMs = Math.round(performance.now() - start);

    res.status(200).json({
      status: "ok",
      database: "up",
      ...(detail === "full" ? { responseTimeMs } : {}),
    });
  } catch {
    res.status(503).json({
      status: "error",
      database: "down",
    });
  }
}