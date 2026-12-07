import { Router } from "express";
import {
  addColumn,
  deleteColumn,
  getColumns,
  renameColumn,
  reorderColumns,
} from "../controllers/columns";
import { authenticate } from "../middleware/authenticate";
import { requireProjectAccess } from "../middleware/projectGuard";
import { validate } from "../middleware/validate";
import { columnNameSchema, columnParamsSchema, reorderColumnsSchema } from "../validators/column";
import { projectParamsSchema } from "../validators/project";

const router = Router();

router.get(
  "/projects/:projectId/columns",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("read"),
  getColumns,
);

router.post(
  "/projects/:projectId/columns",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(columnNameSchema, "body"),
  addColumn,
);

// IMPORTANT: "order" must be declared BEFORE ":columnId", otherwise Express reads "order" as a column id.
router.patch(
  "/projects/:projectId/columns/order",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(reorderColumnsSchema, "body"),
  reorderColumns,
);

router.patch(
  "/projects/:projectId/columns/:columnId",
  authenticate,
  validate(columnParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(columnNameSchema, "body"),
  renameColumn,
);

router.delete(
  "/projects/:projectId/columns/:columnId",
  authenticate,
  validate(columnParamsSchema, "params"),
  requireProjectAccess("edit"),
  deleteColumn,
);

export default router;