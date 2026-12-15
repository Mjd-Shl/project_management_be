import * as argon2 from "argon2";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "./database";
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  getRefreshTokenExpiry,
} from "../lib/tokens";

const userSelect = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
  emailNotifications: true,
} as const;

async function createSession(
  userId: string,
  db: Prisma.TransactionClient = prisma
) {
  const refreshToken = generateRefreshToken();

  await db.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: getRefreshTokenExpiry(),
    },
  });

  return {
    accessToken: generateAccessToken(userId),
    refreshToken,
  };
}

export async function register(
  name: string,
  email: string,
  password: string
) {
  const passwordHash = await argon2.hash(password);

  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email: email.toLowerCase(),
          passwordHash,
        },
        select: userSelect,
      });

      const session = await createSession(user.id, tx);

      return { user, ...session };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return null;
    }

    throw error;
  }
}

export async function login(
  email: string,
  password: string
) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });

  if (!user) {
    return null;
  }

  const validPassword = await argon2.verify(
    user.passwordHash,
    password
  );

  if (!validPassword) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM "user"
      WHERE id = ${user.id}
      FOR UPDATE
    `;

    const currentUser = await tx.user.findUnique({
      where: { id: user.id },
    });

    if (
      !currentUser ||
      currentUser.passwordHash !== user.passwordHash
    ) {
      return null;
    }

    const session = await createSession(currentUser.id, tx);

    return {
      user: {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
        emailNotifications: currentUser.emailNotifications,
      },
      ...session,
    };
  });
}

export async function refresh(token: string) {
  const tokenHash = hashRefreshToken(token);

  return prisma.$transaction(async (tx) => {
    const storedToken = await tx.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!storedToken) {
      return null;
    }

    await tx.$queryRaw`
      SELECT id FROM "user"
      WHERE id = ${storedToken.userId}
      FOR UPDATE
    `;

    const currentToken = await tx.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!currentToken) {
      return null;
    }

    if (currentToken.revokedAt) {
      await tx.refreshToken.updateMany({
        where: {
          userId: currentToken.userId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      return null;
    }

    if (currentToken.expiresAt <= new Date()) {
      return null;
    }

    await tx.refreshToken.update({
      where: { id: currentToken.id },
      data: { revokedAt: new Date() },
    });

    const refreshToken = generateRefreshToken();

    await tx.refreshToken.create({
      data: {
        userId: currentToken.userId,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: getRefreshTokenExpiry(),
      },
    });

    return {
      accessToken: generateAccessToken(currentToken.userId),
      refreshToken,
    };
  });
}

export async function logout(token: string) {
  await prisma.refreshToken.updateMany({
    where: {
      tokenHash: hashRefreshToken(token),
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}