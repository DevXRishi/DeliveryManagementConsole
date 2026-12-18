import jwt from "jsonwebtoken";
import { getJwtConfig } from "../config/jwt.js";
import { getVerifiedUserById } from "../services/authService.js";
import { AppError } from "../utils/validators.js";

export async function verifyJwtAndFetchUser(token) {
  if (typeof token !== "string" || !token.trim()) {
    throw new AppError(401, "Authentication required");
  }

  const { secret } = getJwtConfig();

  let decoded;
  try {
    decoded = jwt.verify(token.trim(), secret, { algorithms: ["HS256"] });
  } catch {
    throw new AppError(401, "Invalid or expired token");
  }

  const rawSub = decoded?.sub;
  if (typeof rawSub !== "string" || !/^[1-9]\d*$/.test(rawSub)) {
    throw new AppError(401, "Invalid or expired token");
  }

  const userId = Number(rawSub);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new AppError(401, "Invalid or expired token");
  }

  return getVerifiedUserById(userId);
}

export async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new AppError(401, "Authentication required"));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new AppError(401, "Authentication required"));
  }

  try {
    req.user = await verifyJwtAndFetchUser(token);
    return next();
  } catch (error) {
    return next(error);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError(401, "Authentication required"));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, "Forbidden: insufficient permissions"));
    }

    return next();
  };
}
