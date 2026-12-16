import { Router } from "express";
import {
  createStoreHandler,
  getStoreByIdHandler,
  listStoresHandler,
} from "../controllers/storeController.js";
import { requireRole, verifyToken } from "../middlewares/auth.js";

const router = Router();

router.use(verifyToken, requireRole("admin"));

router.post("/", createStoreHandler);
router.get("/", listStoresHandler);
router.get("/:id", getStoreByIdHandler);

export default router;
