import express from "express";
import { alreadyExistsBy } from "../helper/helper.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";

const router = express.Router();

// Used by admin forms to warn about duplicate values (email, phone, ...).
// It reveals whether a teacher or student record exists, so keep it admin-only.
router.use(isAuthenticated, authorizeRoles("admin"));

router.post("/alreadyExistsBy", alreadyExistsBy);

export default router;
