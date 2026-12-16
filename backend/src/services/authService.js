import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/db.js";
import { getJwtConfig } from "../config/jwt.js";
import { AppError } from "../utils/validators.js";

const DUMMY_PASSWORD_HASH = bcrypt.hashSync("dummy-timing-protection", 10);

function toSafeUser(row, { includeLocation = false } = {}) {
  const user = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
  };

  if (row.role === "rider") {
    user.riderId = row.rider_id;
    if (includeLocation) {
      user.isOnline = row.is_online;
      user.currentLatitude = row.current_latitude;
      user.currentLongitude = row.current_longitude;
    }
  }

  return user;
}

export async function loginUser(email, password) {
  const result = await pool.query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.is_active,
            r.id AS rider_id
     FROM users u
     LEFT JOIN riders r ON r.user_id = u.id
     WHERE LOWER(u.email) = $1`,
    [email]
  );

  const user = result.rows[0];

  if (!user) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    throw new AppError(401, "Invalid email or password");
  }

  const passwordMatches = await bcrypt.compare(password, user.password_hash);
  if (!passwordMatches) {
    throw new AppError(401, "Invalid email or password");
  }

  if (!user.is_active) {
    throw new AppError(403, "Account is inactive");
  }

  if (user.role === "rider" && !user.rider_id) {
    throw new AppError(403, "Rider profile is not configured");
  }

  const { secret, expiresIn } = getJwtConfig();
  const payload = {
    sub: String(user.id),
    role: user.role,
    ...(user.role === "rider" ? { riderId: user.rider_id } : {}),
  };

  const token = jwt.sign(payload, secret, {
    algorithm: "HS256",
    expiresIn,
  });

  return {
    token,
    user: toSafeUser(user),
  };
}

export async function getVerifiedUserById(userId, { includeLocation = false } = {}) {
  const result = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.is_active,
            r.id AS rider_id, r.is_online, r.current_latitude, r.current_longitude
     FROM users u
     LEFT JOIN riders r ON r.user_id = u.id
     WHERE u.id = $1`,
    [userId]
  );

  const user = result.rows[0];

  if (!user) {
    throw new AppError(401, "Invalid or expired token");
  }

  if (!user.is_active) {
    throw new AppError(403, "Account is inactive");
  }

  if (user.role === "rider" && !user.rider_id) {
    throw new AppError(403, "Rider profile is not configured");
  }

  return toSafeUser(user, { includeLocation });
}
