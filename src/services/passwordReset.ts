import { randomBytes, createHash } from "node:crypto";
import * as argon2 from "argon2";
import { prisma } from "./database";
import { sendMail } from "./mail";
import { passwordResetTemplate } from "./mailTemplates";
import { env } from "../config/env";
import { logger } from "../lib/logger";

const RESET_TOKEN_EXPIRY = 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function createResetUrl(token: string): string {
  const frontendUrl =
    env.FRONTEND_URL ??
    (env.NODE_ENV === "production"
      ? undefined
      : "http://localhost:5173");

  if (!frontendUrl) {
    throw new Error("FRONTEND_URL is not configured");
  }

  const url = new URL("/reset-password", frontendUrl);

  if (
    !["http:", "https:"].includes(url.protocol) ||
    (env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new Error("Invalid frontend URL");
  }

  url.searchParams.set("token", token);

  return url.toString();
}

export async function forgotPassword(email: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: {
      email: email.toLowerCase(),
    },
    select: {
      id: true,
      name: true,
      email: true,
      passwordHash: true,
    },
  });

  if (!user) {
    return;
  }

  const token = randomBytes(32).toString("hex");

  let resetUrl: string;

  try {
    resetUrl = createResetUrl(token);
  } catch {
    logger.error("Password reset URL configuration is invalid");
    return;
  }

 const created = await prisma.$transaction(async (tx) => {
  await tx.$queryRaw`
    SELECT id FROM "user"
    WHERE id = ${user.id}
    FOR UPDATE
  `;

  const currentUser = await tx.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });

  if (
    !currentUser ||
    currentUser.passwordHash !== user.passwordHash
  ) {
    return false;
  }

  await tx.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_EXPIRY),
    },
  });

  return true;
});

if (!created) {
  return;
}

  const template = passwordResetTemplate(
    user.name,
    resetUrl
  );

  try {
    await sendMail({
      to: user.email,
      ...template,
    });
  } catch {
    logger.error("Password reset email delivery failed");
  }
}

export async function resetPassword(
  token: string,
  newPassword: string
): Promise<boolean> {
  const tokenHash = hashToken(token);

  const storedToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (
    !storedToken ||
    storedToken.usedAt ||
    storedToken.expiresAt <= new Date()
  ) {
    return false;
  }

  const passwordHash = await argon2.hash(newPassword);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM "user"
      WHERE id = ${storedToken.userId}
      FOR UPDATE
    `;

    const now = new Date();

    const consumed = await tx.passwordResetToken.updateMany({
      where: {
        id: storedToken.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });

    if (consumed.count !== 1) {
      return false;
    }

    await tx.user.update({
      where: {
        id: storedToken.userId,
      },
      data: {
        passwordHash,
      },
    });

    await tx.refreshToken.updateMany({
      where: {
        userId: storedToken.userId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: storedToken.userId,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });

    return true;
  });
}