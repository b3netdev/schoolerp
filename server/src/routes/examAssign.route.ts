import { Router } from "express";
import { ExamAssignController } from "../controllers/examAssign.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";

const router = Router();

router.use(isAuthenticated);

// Admins see every assignment; teachers only their own (checked in the controller).
router.get("/", ExamAssignController.getAll);

// Changing assignments is admin-only.
const adminOnly = authorizeRoles("admin");

// Assign a whole exam at once: every subject of the exam's class with its teacher.
router.get("/exam/:examId/grid", adminOnly, ExamAssignController.examGrid);
router.post("/exam-grid", adminOnly, ExamAssignController.saveExamGrid);

router.get("/:id", ExamAssignController.getOne);

router.post("/", adminOnly, ExamAssignController.create);
router.patch("/:id", adminOnly, ExamAssignController.update);

router.delete("/:id", adminOnly, ExamAssignController.delete);
router.patch("/:id/restore", adminOnly, ExamAssignController.restore);
router.delete("/:id/hard-delete", adminOnly, ExamAssignController.hardDelete);

export default router;
