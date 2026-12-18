import { Router } from "express";
import { getReportSummaryHandler } from "../controllers/reportController.js";
import { requireRole, verifyToken } from "../middlewares/auth.js";

const router = Router();

router.use(verifyToken);
router.get("/summary", requireRole("admin"), getReportSummaryHandler);

export default router;
