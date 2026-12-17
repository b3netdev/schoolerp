import express from "express";
import { ClassSectionRelationController } from "../controllers/class-section-relation.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";
import { withAcademicYearContext } from "../middlewares/academicYearContext.middleware.js";

const router = express.Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");


router.use(isAuthenticated, withAcademicYearContext);

router.get(
  "/get-class-section-relations",
  ClassSectionRelationController.getAll,
);

router.get("/get-class-section-relation/:id", ClassSectionRelationController.getById);

router.post(
  "/add-class-section-relation",
  adminOnly,
  ClassSectionRelationController.create,
);

router.post(
  "/update-class-section-relation",
  adminOnly,
  ClassSectionRelationController.update,
);

router.delete(
  "/delete-class-section-relation/:id",
  adminOnly,
  ClassSectionRelationController.delete,
);

router.patch(
  "/restore-class-section-relation/:id",
  adminOnly,
  ClassSectionRelationController.restore,
);

router.delete(
  "/hard-delete-class-section-relation/:id",
  adminOnly,
  ClassSectionRelationController.hardDelete,
);

export default router;
