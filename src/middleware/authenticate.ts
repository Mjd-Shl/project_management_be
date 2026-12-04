import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

export const authenticate: RequestHandler = (req, res, next) => {
  const authorization = req.headers.authorization;

  try {
    if (!authorization?.startsWith("Bearer ")) {
      throw new Error("Missing access token");
    }

    const token = authorization.slice(7);

    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"],
    });

    if (typeof decoded === "string" || !decoded.sub) {
      throw new Error("Invalid access token");
    }

    res.locals.userId = decoded.sub;
  } catch {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Invalid or expired access token",
      },
    });
    return;
  }

  next();
};