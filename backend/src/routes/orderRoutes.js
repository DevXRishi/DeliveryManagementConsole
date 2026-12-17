import { Router } from "express";
import {
  acceptOrderHandler,
  cancelOrderHandler,
  createOrderHandler,
  getOrderByIdHandler,
  listOrdersHandler,
} from "../controllers/orderController.js";
import { requireRole, verifyToken } from "../middlewares/auth.js";

const router = Router();

router.use(verifyToken);

router.post("/", requireRole("admin"), createOrderHandler);
router.get("/", requireRole("admin", "rider"), listOrdersHandler);
router.get("/:id", requireRole("admin", "rider"), getOrderByIdHandler);
router.patch("/:id/accept", requireRole("admin"), acceptOrderHandler);
router.patch("/:id/cancel", requireRole("admin"), cancelOrderHandler);

export default router;
