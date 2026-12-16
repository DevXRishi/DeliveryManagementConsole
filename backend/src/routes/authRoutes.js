import { Router } from "express";
import { getCurrentUser, login } from "../controllers/authController.js";
import { verifyToken } from "../middlewares/auth.js";
import { loginLimiter } from "../middlewares/rateLimit.js";

const router = Router();

router.post("/login", loginLimiter, login);
router.get("/me", verifyToken, getCurrentUser);

export default router;
