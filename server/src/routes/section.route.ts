import express from "express";
import { SectionController } from "../controllers/section.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.use(isAuthenticated);

// Reading is open to every signed-in user (Classes and Class & Section pages list sections).
router.get("/get-sections", SectionController.findAll);

// Changing sections is admin-only.
const adminOnly = authorizeRoles("admin");

// Sections master screen: usage per section (classes this session, all sessions, periods).
router.get("/overview", adminOnly, SectionController.overview);
router.post("/add-section", adminOnly, SectionController.create);
router.post("/update-section", adminOnly, SectionController.update);
router.delete("/delete-section/:id", adminOnly, SectionController.delete);
router.patch("/restore-section/:id", adminOnly, SectionController.restore);
router.delete("/hard-delete-section/:id", adminOnly, SectionController.hardDelete);

export default router;
