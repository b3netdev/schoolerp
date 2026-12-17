import { Router } from "express";



import {
  isAuthenticated, authorizeRoles,
} from "../middlewares/auth.middleware.js";
import {
  addGradesBulk,
  deleteGrade,
  getGrades,
  hardDeleteGrade,
  restoreGrade,
  updateGrade,
} from "../controllers/grade.controller.js";

const router = Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");

router.use(isAuthenticated);

router.get(
  "/get-grades",
  getGrades,
);

router.post(
  "/add-grades-bulk",
  adminOnly,
  addGradesBulk,
);

router.patch(
  "/update-grade/:id",
  adminOnly,
  updateGrade,
);

router.delete(
  "/delete-grade/:id",
  adminOnly,
  deleteGrade,
);

router.patch(
  "/restore-grade/:id",
  adminOnly,
  restoreGrade,
);

router.delete(
  "/hard-delete-grade/:id",
  adminOnly,
  hardDeleteGrade,
);

export default router;