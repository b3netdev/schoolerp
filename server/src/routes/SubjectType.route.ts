import { Router } from "express";

import { SubjectTypeController } from "../controllers/SubjectType.controller.js";
import {isAuthenticated, authorizeRoles} from "../middlewares/auth.middleware.js"; 

const router = Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");

router.use(isAuthenticated);

router.get(
  "/get-subject-types",
  SubjectTypeController.getSubjectTypes,
);

router.get(
  "/get-subject-type/:id",
  SubjectTypeController.getSubjectType,
);

router.post(
  "/add-subject-type",
  adminOnly,
  SubjectTypeController.addSubjectType,
);

router.patch(
  "/update-subject-type/:id",
  adminOnly,
  SubjectTypeController.updateSubjectType,
);

router.delete(
  "/delete-subject-type/:id",
  adminOnly,
  SubjectTypeController.deleteSubjectType,
);

router.patch(
  "/restore-subject-type/:id",
  adminOnly,
  SubjectTypeController.restoreSubjectType,
);

router.delete(
  "/hard-delete-subject-type/:id",
  adminOnly,
  SubjectTypeController.hardDeleteSubjectType,
);

export default router;