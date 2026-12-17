import express from "express";
import { AcademicSessionController } from "../controllers/AcademicSession.controller.js";
import {
    isAuthenticated,
    authorizeRoles,
} from "../middlewares/auth.middleware.js";

const router = express.Router();

// Every route needs a signed-in user; only admins can change sessions.
router.use(isAuthenticated);

router.get("/get-academic-sessions", AcademicSessionController.findAll);

const adminOnly = authorizeRoles("admin");

router.post("/add-academic-session", adminOnly, AcademicSessionController.create);
router.put("/update-academic-session/:id", adminOnly, AcademicSessionController.update);
router.patch("/set-default/:id", adminOnly, AcademicSessionController.setDefault);
router.delete("/delete-academic-session/:id", adminOnly, AcademicSessionController.delete);
router.patch("/restore-academic-session/:id", adminOnly, AcademicSessionController.restore);
router.delete(
    "/permanent-delete-academic-session/:id",
    adminOnly,
    AcademicSessionController.permanentDelete,
);

export default router;
