import express from "express";
import { StreamController } from "../controllers/stream.controller.js";
import { isAuthenticated, authorizeRoles } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.use(isAuthenticated);

// Reading is open to every signed-in user (Sections and Classes pages list streams).
router.get("/get-streams", StreamController.getAll);
router.get("/overview", StreamController.overview);
router.get("/get-stream/:id", StreamController.getById);

// Changing streams is admin-only.
const adminOnly = authorizeRoles("admin");

router.post("/add-stream", adminOnly, StreamController.create);
router.post("/update-stream", adminOnly, StreamController.update);
router.delete("/delete-stream/:id", adminOnly, StreamController.delete);
router.patch("/restore-stream/:id", adminOnly, StreamController.restore);
router.delete("/hard-delete-stream/:id", adminOnly, StreamController.hardDelete);

export default router;
