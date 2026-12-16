import bcrypt from "bcryptjs";
import pool from "../config/db.js";
import { parseEmail, parsePassword } from "../utils/validators.js";

const EXPECTED_LOCAL_DB = "delivery_management_db";
const BCRYPT_SALT_ROUNDS = 10;
const DEFAULT_RIDER_LAT = 12.9716;
const DEFAULT_RIDER_LNG = 77.5946;

function readSeedCredentials() {
  const missing = [
    "SEED_ADMIN_EMAIL",
    "SEED_ADMIN_PASSWORD",
    "SEED_RIDER_EMAIL",
    "SEED_RIDER_PASSWORD",
  ].filter((key) => !process.env[key] || !process.env[key].trim());

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}`
    );
  }

  const adminEmail = parseEmail(
    process.env.SEED_ADMIN_EMAIL,
    "SEED_ADMIN_EMAIL"
  );
  const riderEmail = parseEmail(
    process.env.SEED_RIDER_EMAIL,
    "SEED_RIDER_EMAIL"
  );

  if (adminEmail === riderEmail) {
    throw new Error("SEED_ADMIN_EMAIL and SEED_RIDER_EMAIL must be different");
  }

  return {
    admin: {
      name: "Operations Admin",
      email: adminEmail,
      password: parsePassword(
        process.env.SEED_ADMIN_PASSWORD,
        "SEED_ADMIN_PASSWORD"
      ),
      role: "admin",
    },
    rider: {
      name: "Demo Rider",
      email: riderEmail,
      password: parsePassword(
        process.env.SEED_RIDER_PASSWORD,
        "SEED_RIDER_PASSWORD"
      ),
      role: "rider",
    },
  };
}

async function ensureUser(client, { name, email, password, role }) {
  const existing = await client.query(
    "SELECT id, role FROM users WHERE LOWER(email) = $1",
    [email]
  );

  if (existing.rows.length > 0) {
    const user = existing.rows[0];
    if (user.role !== role) {
      throw new Error(
        `Existing user ${email} has role "${user.role}", expected "${role}"`
      );
    }
    return { id: user.id, created: false };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  const inserted = await client.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [name, email, passwordHash, role]
  );

  if (inserted.rows.length > 0) {
    return { id: inserted.rows[0].id, created: true };
  }

  const fallback = await client.query(
    "SELECT id FROM users WHERE LOWER(email) = $1",
    [email]
  );
  return { id: fallback.rows[0].id, created: false };
}

async function ensureRiderProfile(client, userId) {
  const inserted = await client.query(
    `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (user_id) DO NOTHING
     RETURNING id`,
    [userId, DEFAULT_RIDER_LAT, DEFAULT_RIDER_LNG]
  );

  if (inserted.rows.length > 0) {
    return { id: inserted.rows[0].id, created: true };
  }

  const existing = await client.query(
    "SELECT id FROM riders WHERE user_id = $1",
    [userId]
  );
  return { id: existing.rows[0].id, created: false };
}

async function seedUsers() {
  let client;

  try {
    const credentials = readSeedCredentials();
    client = await pool.connect();

    const dbCheck = await client.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    if (
      process.env.NODE_ENV !== "production" &&
      connectedDb !== EXPECTED_LOCAL_DB
    ) {
      throw new Error(
        `Refusing to seed users on unexpected database "${connectedDb}". Expected "${EXPECTED_LOCAL_DB}".`
      );
    }

    await client.query("BEGIN");

    const adminResult = await ensureUser(client, credentials.admin);
    const riderUserResult = await ensureUser(client, credentials.rider);
    const riderProfileResult = await ensureRiderProfile(
      client,
      riderUserResult.id
    );

    await client.query("COMMIT");

    console.log(
      `Admin account (${credentials.admin.email}): ${adminResult.created ? "created" : "already exists (password preserved)"}`
    );
    console.log(
      `Rider account (${credentials.rider.email}): ${riderUserResult.created ? "created" : "already exists (password preserved)"}, profile: ${riderProfileResult.created ? "created" : "already exists"}`
    );
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    console.error(
      "User seeding failed:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

seedUsers();
