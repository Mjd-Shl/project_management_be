import type { RequestHandler } from "express";
import { prisma } from "../services/database";
import { Prisma } from "../generated/prisma/client";

const userSelect = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
  emailNotifications: true,
} as const;

export const getMe: RequestHandler = async (_req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: res.locals.userId },
    select: userSelect,
  });

  if (!user) {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "User not found",
      },
    });
    return;
  }

  res.status(200).json({ data: user });
};

export const updateMe: RequestHandler = async (_req, res) => {
  try {
    const user = await prisma.user.update({
      where: { id: res.locals.userId },
      data: res.locals.validated,
      select: userSelect,
    });

    res.status(200).json({ data: user });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      res.status(401).json({
        error: {
          code: "UNAUTHORIZED",
          message: "User not found",
        },
      });
      return;
    }

    throw error;
  }
};