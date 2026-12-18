import express from "express";
import {
  TeacherController,
  uploadTeacherBulkFile,
} from "../controllers/teacher.controller.js";
import {
  isAuthenticated,
  authorizeRoles,
} from "../middlewares/auth.middleware.js";
import { teacherPhotoUpload } from "../middlewares/teacherPhotoUpload.middleware.js";

const router = express.Router();

router.post("/login", TeacherController.login);
router.use(isAuthenticated);
router.get("/get-teachers", TeacherController.findAll);
router.get("/get-teacher/:id", TeacherController.findById);
router.post("/add-teacher", authorizeRoles("admin"), TeacherController.create);
router.post(
  "/upload-photo",
  authorizeRoles("admin"),
  teacherPhotoUpload.handler,
  TeacherController.uploadPhoto,
);
router.post("/update-teacher", authorizeRoles("admin"), TeacherController.update);
router.delete("/delete-teacher/:id", authorizeRoles("admin"), TeacherController.delete);
router.post("/restore-teacher/:id", authorizeRoles("admin"), TeacherController.restore);
router.get(
  "/check-teacher-auth",
  TeacherController.checkTeacherAuth,
);
router.delete(
  "/permanent-delete-teacher/:id",
  authorizeRoles("admin"),
  TeacherController.permanentDelete,
);
router.post(
  "/bulk-upload",
  authorizeRoles("admin"),
  uploadTeacherBulkFile,
  TeacherController.bulkUpload,
);

//Teachers auth routes

export default router;
