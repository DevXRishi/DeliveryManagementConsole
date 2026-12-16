import { rateLimit } from "express-rate-limit";

export function createLoginLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? 15 * 60 * 1000,
    limit: options.limit ?? 10,
    skipSuccessfulRequests: options.skipSuccessfulRequests ?? true,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        success: false,
        message: "Too many login attempts. Please try again later.",
      });
    },
  });
}

export const loginLimiter = createLoginLimiter();
