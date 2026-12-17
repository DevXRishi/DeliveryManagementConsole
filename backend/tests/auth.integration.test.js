import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import express from "express";

const DEV_DB_NAME = "delivery_management_db";
const testDbName = process.env.TEST_DB_NAME?.trim() || "";

if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to run integration tests in production mode.");
}

if (!testDbName) {
  throw new Error(
    "TEST_DB_NAME is required to run integration tests. Set e.g. $env:TEST_DB_NAME='delivery_management_test' after initializing it with npm run db:init."
  );
}

if (testDbName === DEV_DB_NAME) {
  throw new Error(
    `Refusing to run integration tests against development database "${DEV_DB_NAME}". Use a dedicated TEST_DB_NAME.`
  );
}

// Set empty string rather than deleting so dotenv/config cannot repopulate DATABASE_URL
process.env.DATABASE_URL = "";
process.env.DB_NAME = testDbName;

const TEST_SECRET = "integration-test-jwt-secret-at-least-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");
const { verifyToken, requireRole } = await import("../src/middlewares/auth.js");
const { errorHandler } = await import("../src/middlewares/errorHandler.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const TEST_PASSWORD = "TestPass!ChangeMe123";

const createdUserIds = [];
const createdRiderIds = [];

let server;
let baseUrl;
let rbacServer;
let rbacBaseUrl;

let adminUser;
let riderUser;
let inactiveUser;
let noProfileRiderUser;

describe("Auth & RBAC integration (PostgreSQL)", () => {
  before(async () => {
    const dbCheck = await pool.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    if (connectedDb === DEV_DB_NAME || connectedDb !== testDbName) {
      throw new Error(
        `Refusing to run integration tests against unexpected database "${connectedDb}". Expected "${testDbName}".`
      );
    }

    const hash = await bcrypt.hash(TEST_PASSWORD, 10);

    const insertUser = async (name, email, role, isActive = true) => {
      const res = await pool.query(
        `INSERT INTO users (name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, email, role, is_active`,
        [name, email, hash, role, isActive]
      );
      createdUserIds.push(res.rows[0].id);
      return res.rows[0];
    };

    adminUser = await insertUser(
      "Test Admin",
      `test-admin-${runId}@example.test`,
      "admin",
      true
    );
    riderUser = await insertUser(
      "Test Rider",
      `test-rider-${runId}@example.test`,
      "rider",
      true
    );
    inactiveUser = await insertUser(
      "Test Inactive",
      `test-inactive-${runId}@example.test`,
      "admin",
      false
    );
    noProfileRiderUser = await insertUser(
      "Test Rider No Profile",
      `test-noprofile-${runId}@example.test`,
      "rider",
      true
    );

    const riderRes = await pool.query(
      `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
       VALUES ($1, 12.9716, 77.5946, TRUE)
       RETURNING id`,
      [riderUser.id]
    );
    riderUser.riderId = riderRes.rows[0].id;
    createdRiderIds.push(riderRes.rows[0].id);

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // Minimal test server to verify verifyToken + requireRole end-to-end
    const rbacApp = express();
    rbacApp.get("/admin-only", verifyToken, requireRole("admin"), (req, res) => {
      res.status(200).json({ success: true, user: req.user });
    });
    rbacApp.get("/rider-only", verifyToken, requireRole("rider"), (req, res) => {
      res.status(200).json({ success: true, user: req.user });
    });
    rbacApp.use(errorHandler);

    await new Promise((resolve) => {
      rbacServer = rbacApp.listen(0, "127.0.0.1", () => {
        rbacBaseUrl = `http://127.0.0.1:${rbacServer.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (createdRiderIds.length > 0) {
      await pool.query("DELETE FROM riders WHERE id = ANY($1::int[])", [
        createdRiderIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [
        createdUserIds,
      ]);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (rbacServer) {
      await new Promise((resolve) => rbacServer.close(resolve));
    }
    await pool.end();

    if (prevSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = prevSecret;
    }
  });

  it("logs in valid Admin (case-insensitive email) without exposing password_hash", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: adminUser.email.toUpperCase(),
        password: TEST_PASSWORD,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.token);
    assert.deepEqual(body.user, {
      id: adminUser.id,
      name: adminUser.name,
      email: adminUser.email,
      role: "admin",
    });
    assert.equal("password_hash" in body.user, false);
  });

  it("logs in valid Rider and includes DB-verified riderId", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: riderUser.email,
        password: TEST_PASSWORD,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.user.role, "rider");
    assert.equal(body.user.riderId, riderUser.riderId);

    const decoded = jwt.verify(body.token, TEST_SECRET, {
      algorithms: ["HS256"],
    });
    assert.equal(decoded.sub, String(riderUser.id));
    assert.equal(decoded.role, "rider");
    assert.equal(decoded.riderId, riderUser.riderId);
  });

  it("returns identical 401 for unknown email and wrong password", async () => {
    const unknownRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `missing-${runId}@example.test`,
        password: TEST_PASSWORD,
      }),
    });
    const wrongPassRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: adminUser.email,
        password: "WrongPassword999",
      }),
    });

    assert.equal(unknownRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.deepEqual(await unknownRes.json(), await wrongPassRes.json());
  });

  it("rejects inactive user and rider without a rider profile", async () => {
    const inactiveRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: inactiveUser.email,
        password: TEST_PASSWORD,
      }),
    });
    assert.equal(inactiveRes.status, 403);

    const noProfileRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: noProfileRiderUser.email,
        password: TEST_PASSWORD,
      }),
    });
    assert.equal(noProfileRes.status, 403);
  });

  it("returns safe profile on GET /api/auth/me and enforces DB-authoritative identity", async () => {
    // Sign token with stale/mismatched claims; verifyToken must use DB values
    const forgedAdminToken = jwt.sign(
      { sub: String(adminUser.id), role: "rider", riderId: 999999 },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const adminMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${forgedAdminToken}` },
    });
    assert.equal(adminMe.status, 200);
    const adminBody = await adminMe.json();
    assert.equal(adminBody.user.role, "admin");
    assert.equal("riderId" in adminBody.user, false);

    // Rider token with wrong riderId claim must still resolve to real DB riderId
    const forgedRiderToken = jwt.sign(
      { sub: String(riderUser.id), role: "admin", riderId: 999999 },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const riderMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${forgedRiderToken}` },
    });
    assert.equal(riderMe.status, 200);
    const riderBody = await riderMe.json();
    assert.equal(riderBody.user.role, "rider");
    assert.equal(riderBody.user.riderId, riderUser.riderId);

    // Inactive user token is rejected by verifyToken DB check
    const inactiveToken = jwt.sign(
      { sub: String(inactiveUser.id), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const inactiveMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${inactiveToken}` },
    });
    assert.equal(inactiveMe.status, 403);

    // Rider without profile token is rejected by verifyToken DB check
    const noProfileToken = jwt.sign(
      { sub: String(noProfileRiderUser.id), role: "rider", riderId: 1 },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const noProfileMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${noProfileToken}` },
    });
    assert.equal(noProfileMe.status, 403);
  });

  it("enforces admin and rider RBAC using DB role", async () => {
    const adminToken = jwt.sign(
      { sub: String(adminUser.id), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    const riderToken = jwt.sign(
      { sub: String(riderUser.id), role: "rider", riderId: riderUser.riderId },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );

    const adminOk = await fetch(`${rbacBaseUrl}/admin-only`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminOk.status, 200);

    const riderBlocked = await fetch(`${rbacBaseUrl}/admin-only`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(riderBlocked.status, 403);

    const riderOk = await fetch(`${rbacBaseUrl}/rider-only`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(riderOk.status, 200);

    const adminBlocked = await fetch(`${rbacBaseUrl}/rider-only`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminBlocked.status, 403);
  });

  it("preserves Phase 1 health endpoints", async () => {
    const h1 = await fetch(`${baseUrl}/api/health`);
    assert.equal(h1.status, 200);
    const h2 = await fetch(`${baseUrl}/api/health/db`);
    assert.equal(h2.status, 200);
  });
});
