import express from "express";
import {
  getAllSubjects,
  getSubjectById,
  getSubjectsByClassSectionId,
  createSubject,
  updateSubject,
  deleteSubject,
  restoreSubject,
  hardDeleteSubject,
  moveSubject,
} from "../controllers/subjects.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";
import { withAcademicYearContext } from "../middlewares/academicYearContext.middleware.js";

const router = express.Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");

router.use(isAuthenticated, withAcademicYearContext);

router.get("/get-subjects", getAllSubjects);
router.get("/get-subject/:id", getSubjectById);
router.get(
  "/get-subjects-by-class-section/:classSectionId",
  getSubjectsByClassSectionId,
);

router.post("/add-subject", adminOnly, createSubject);
router.post("/update-subject/:id", adminOnly, updateSubject);

router.delete("/delete-subject/:id", adminOnly, deleteSubject);
router.post("/restore-subject/:id", adminOnly, restoreSubject);
router.post("/move-subject/:id", adminOnly, moveSubject);
router.delete("/permanent-delete-subject/:id", adminOnly, hardDeleteSubject);

export default router;