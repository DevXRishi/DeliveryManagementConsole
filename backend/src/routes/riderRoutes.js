import { Router } from "express";
import {
  getRiderByIdHandler,
  listRidersHandler,
  updateRiderAvailabilityHandler,
} from "../controllers/riderController.js";
import { requireRole, verifyToken } from "../middlewares/auth.js";

const router = Router();

router.use(verifyToken);

router.get("/", requireRole("admin"), listRidersHandler);
router.get("/:id", requireRole("admin"), getRiderByIdHandler);
router.patch(
  "/:id/availability",
  requireRole("admin", "rider"),
  updateRiderAvailabilityHandler
);

export default router;
