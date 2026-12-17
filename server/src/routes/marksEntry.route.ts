import { Router } from "express";

import { MarksEntryController, getMarksSheet, saveMarksSheet } from "../controllers/marksEntry.controller.js";
import { isAuthenticated } from "../middlewares/auth.middleware.js";
import { setMarksEntryContext } from "../middlewares/auth.middleware.js";

const router = Router();


router.use(isAuthenticated);
router.use(setMarksEntryContext);

// Whole sheet for one exam assignment (exam + subject + class-section).
router.get("/sheet/:examAssignId", getMarksSheet);
router.put("/sheet/:examAssignId", saveMarksSheet);

router.get("/", MarksEntryController.getAll);
router.get("/:id", MarksEntryController.getOne);

router.post("/", MarksEntryController.create);
router.patch("/:id", MarksEntryController.update);

router.delete("/:id", MarksEntryController.delete);

export default router;