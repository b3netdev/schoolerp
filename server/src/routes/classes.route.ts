import express from "express";

import { ClassController } from "../controllers/class.controller.js";
import {
  isAuthenticated,
  authorizeRoles,
} from "../middlewares/auth.middleware.js";

const router = express.Router();

router.use(isAuthenticated);

// Reading is open to every signed-in user (other pages list classes).
router.get("/get-classes", ClassController.getAll);
router.get("/overview", ClassController.overview);
router.get("/get-class/:id", ClassController.getOne);

// Changing classes is admin-only.
const adminOnly = authorizeRoles("admin");

router.post("/add-class", adminOnly, ClassController.create);
router.post("/update-class/:id", adminOnly, ClassController.update);
router.post("/reorder", adminOnly, ClassController.reorder);
router.delete("/delete-class/:id", adminOnly, ClassController.delete);
router.patch("/restore-class/:id", adminOnly, ClassController.restore);
router.delete("/hard-delete-class/:id", adminOnly, ClassController.hardDelete);

router.patch(
  "/update-section/:classId/:sectionId",
  adminOnly,
  ClassController.updateSection,
);

router.delete(
  "/remove-section/:classId/:sectionId",
  adminOnly,
  ClassController.removeSection,
);

export default router;
