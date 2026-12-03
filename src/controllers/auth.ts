import type { RequestHandler, Response } from "express";
import * as authService from "../services/auth";

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
};

function setRefreshCookie(res: Response, token: string) {
  res.cookie("refreshToken", token, {
    ...cookieOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export const register: RequestHandler = async (_req, res) => {
  const { name, email, password } = res.locals.validated;

  const result = await authService.register(name, email, password);

  if (!result) {
    res.status(409).json({
      error: {
        code: "EMAIL_TAKEN",
        message: "Email already exists",
        fields: {
          email: "Email already exists",
        },
      },
    });
    return;
  }

  setRefreshCookie(res, result.refreshToken);

  res.status(201).json({
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
};

export const login: RequestHandler = async (_req, res) => {
  const { email, password } = res.locals.validated;

  const result = await authService.login(email, password);

  if (!result) {
    res.status(401).json({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password",
      },
    });
    return;
  }

  setRefreshCookie(res, result.refreshToken);

  res.status(200).json({
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
};

export const refresh: RequestHandler = async (req, res) => {
  const token = req.cookies?.refreshToken;

  const result =
    typeof token === "string"
      ? await authService.refresh(token)
      : null;

  if (!result) {
    res.clearCookie("refreshToken", cookieOptions);

    res.status(401).json({
      error: {
        code: "INVALID_REFRESH_TOKEN",
        message: "Invalid or expired refresh token",
      },
    });
    return;
  }

  setRefreshCookie(res, result.refreshToken);

  res.status(200).json({
    data: {
      accessToken: result.accessToken,
    },
  });
};

export const logout: RequestHandler = async (req, res) => {
  const token = req.cookies?.refreshToken;

  if (typeof token !== "string" || !token) {
    res.clearCookie("refreshToken", cookieOptions);

    res.status(401).json({
      error: {
        code: "INVALID_REFRESH_TOKEN",
        message: "Refresh token is required",
      },
    });
    return;
  }

  await authService.logout(token);

  res.clearCookie("refreshToken", cookieOptions);

  res.status(200).json({
    data: {
      message: "Logged out successfully",
    },
  });
};