import express from "express";
import { StudentClassRelationController } from "../controllers/student-class-relation.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";
import { withAcademicYearContext } from "../middlewares/academicYearContext.middleware.js";

const router = express.Router();

// Reading is open to signed-in users; changes are admin-only.
const adminOnly = authorizeRoles("admin");

// student_class_relation.academic_year_id is NOT NULL, so every route here
// needs the trusted academic year resolved from the JWT before it can touch
// the query builder.
router.use(isAuthenticated, withAcademicYearContext);

router.get("/get-student-class-relations", StudentClassRelationController.getAll);
router.get("/get-student-class-relation/:id", StudentClassRelationController.getById);
router.post("/add-student-class-relation", adminOnly, StudentClassRelationController.create);
router.post("/update-student-class-relation", adminOnly, StudentClassRelationController.update);
router.post(
  "/renumber-rolls/:classSectionId",
  adminOnly,
  StudentClassRelationController.renumber,
);
router.delete("/delete-student-class-relation/:id", adminOnly, StudentClassRelationController.delete);
router.patch("/restore-student-class-relation/:id", adminOnly, StudentClassRelationController.restore);
router.delete(
  "/hard-delete-student-class-relation/:id",
  adminOnly,
  StudentClassRelationController.hardDelete,
);

export default router;
