import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";
import { updateMeSchema } from "../validators/me";
import { getMe, updateMe } from "../controllers/me";

const router = Router();

router.get("/me", authenticate, getMe);

router.patch(
  "/me",
  authenticate,
  validate(updateMeSchema, "body"),
  updateMe
);

export default router;