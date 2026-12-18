import { Router } from "express";

import { IdCardController } from "../controllers/idCard.controller.js";
import { isAuthenticated } from "../middlewares/auth.middleware.js";
import { adminOnly } from "../middlewares/adminOnly.middleware.js";

// ID cards hold personal details (phone, address, date of birth): admins only.
const IdCardRouter = Router();
IdCardRouter.use(isAuthenticated, adminOnly);

IdCardRouter.get("/options", IdCardController.options);
IdCardRouter.get("/students", IdCardController.students);
IdCardRouter.get("/teachers", IdCardController.teachers);

export default IdCardRouter;
