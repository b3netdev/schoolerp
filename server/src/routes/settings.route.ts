import express from "express";
import { SettingsController } from "../controllers/settings.controller.js";
import { authorizeRoles, isAuthenticated } from "../middlewares/auth.middleware.js";
import { handleLogoUpload } from "../middlewares/logoUpload.middleware.js";
import { handleFaviconUpload } from "../middlewares/faviconUpload.middleware.js";
import { handleHomeBackgroundUpload } from "../middlewares/homeBackgroundUpload.middleware.js";
// import { protect } from "../middlewares/auth.middleware.js";
// import { authorizeRoles } from "../middlewares/role.middleware.js";

const router = express.Router();

// Public: school name, logo and favicon, for the browser tab and sign-in pages.
router.get("/branding", SettingsController.branding);

// Every other settings route needs a signed-in admin or teacher; changes are admin-only.
router.use(isAuthenticated);
const adminOnly = authorizeRoles("admin");

router.get("/", SettingsController.getAll);

// School logo (admin only). Declared before "/:id" so "logo" isn't read as an id.
router.post(
  "/logo",
  adminOnly,
  handleLogoUpload,
  SettingsController.uploadLogo,
);

router.delete(
  "/logo",
  adminOnly,
  SettingsController.removeLogo,
);

router.post("/favicon", adminOnly, handleFaviconUpload, SettingsController.uploadFavicon);
router.delete("/favicon", adminOnly, SettingsController.removeFavicon);
router.post("/home-background", adminOnly, handleHomeBackgroundUpload, SettingsController.uploadHomeBackground);
router.delete("/home-background", adminOnly, SettingsController.removeHomeBackground);

router.post("/getBykey", SettingsController.getByKey);

router.post("/getbygroup", SettingsController.getByGroup);

router.get("/:id", SettingsController.getById);

router.post("/update-settings", adminOnly, SettingsController.update);

router.delete("/:id", adminOnly, SettingsController.delete);

router.delete("/:id/hard", adminOnly, SettingsController.hardDelete);

export default router;