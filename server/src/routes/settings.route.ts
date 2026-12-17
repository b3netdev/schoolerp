import express from "express";
import { SettingsController } from "../controllers/settings.controller.js";
import { authorizeRoles, isAuthenticated } from "../middlewares/auth.middleware.js";
import { handleLogoUpload } from "../middlewares/logoUpload.middleware.js";
// import { protect } from "../middlewares/auth.middleware.js";
// import { authorizeRoles } from "../middlewares/role.middleware.js";

const router = express.Router();

// router.use(protect);


router.get("/", SettingsController.getAll);

// School logo (admin only). Declared before "/:id" so "logo" isn't read as an id.
router.post(
  "/logo",
  isAuthenticated,
  authorizeRoles("admin"),
  handleLogoUpload,
  SettingsController.uploadLogo,
);

router.delete(
  "/logo",
  isAuthenticated,
  authorizeRoles("admin"),
  SettingsController.removeLogo,
);

router.post("/getBykey", SettingsController.getByKey);

router.post("/getbygroup", SettingsController.getByGroup);

router.get("/:id", SettingsController.getById);

router.post("/update-settings", SettingsController.update);

router.delete("/:id", SettingsController.delete);

router.delete("/:id/hard", SettingsController.hardDelete);

export default router;