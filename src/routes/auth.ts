import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  register,
  login,
  refresh,
  logout,
} from "../controllers/auth";
import { validate } from "../middleware/validate";
import {
  registerSchema,
  loginSchema,
} from "../validators/auth";

const router = Router();

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many registration attempts. Try again later.",
      },
    });
  },
});

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many login attempts. Try again later.",
      },
    });
  },
});

router.post("/auth/register", registerLimiter, validate(registerSchema, "body"), register);
router.post("/auth/login", loginLimiter, validate(loginSchema, "body"), login);
router.post("/auth/refresh", refresh);
router.post("/auth/logout", logout);

export default router;