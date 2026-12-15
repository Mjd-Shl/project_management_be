import type { RequestHandler } from "express";
import * as passwordResetService from "../services/passwordReset";

export const forgotPassword: RequestHandler = async (_req, res) => {
  const { email } = res.locals.validated;

  await passwordResetService.forgotPassword(email);

  res.status(200).json({
    data: {
      message:
        "If an account exists, a password reset email has been sent",
    },
  });
};

export const resetPassword: RequestHandler = async (_req, res) => {
  const { token, newPassword } = res.locals.validated;

  const success = await passwordResetService.resetPassword(
    token,
    newPassword
  );

  if (!success) {
    res.status(401).json({
      error: {
        code: "INVALID_RESET_TOKEN",
        message: "Invalid or expired password reset token",
      },
    });
    return;
  }

  res.status(200).json({
    data: {
      message: "Password has been reset successfully.",
    },
  });
};