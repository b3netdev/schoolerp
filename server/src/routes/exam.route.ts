import express from "express";

import { ExamController } from "../controllers/exam.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";

const router = express.Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");

router.use(isAuthenticated);

router.get("/get-exams", ExamController.getAll);
router.post("/get-exams",  ExamController.getAll);
router.get("/get-exam/:id", ExamController.getOne);

router.post("/add-exam", adminOnly, ExamController.create);
router.post("/update-exam/:id", adminOnly, ExamController.update);

router.delete("/delete-exam/:id", adminOnly, ExamController.delete);
router.patch("/restore-exam/:id", adminOnly, ExamController.restore);
router.delete("/hard-delete-exam/:id", adminOnly, ExamController.hardDelete);

export default router;