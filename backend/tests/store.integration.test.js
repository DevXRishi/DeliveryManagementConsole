import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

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

process.env.DATABASE_URL = "";
process.env.DB_NAME = testDbName;

const TEST_SECRET = "store-integration-test-jwt-secret-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdUserIds = [];
const createdRiderIds = [];
const createdStoreIds = [];

let server;
let baseUrl;
let adminToken;
let riderToken;

describe("Store API integration (PostgreSQL)", () => {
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

    const hash = await bcrypt.hash("StoreTestPass!123", 10);

    const adminRes = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'admin', TRUE)
       RETURNING id`,
      ["Store Test Admin", `store-admin-${runId}@example.test`, hash]
    );
    const adminId = adminRes.rows[0].id;
    createdUserIds.push(adminId);

    const riderUserRes = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'rider', TRUE)
       RETURNING id`,
      ["Store Test Rider", `store-rider-${runId}@example.test`, hash]
    );
    const riderUserId = riderUserRes.rows[0].id;
    createdUserIds.push(riderUserId);

    const riderRes = await pool.query(
      `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
       VALUES ($1, 12.9716, 77.5946, TRUE)
       RETURNING id`,
      [riderUserId]
    );
    const riderId = riderRes.rows[0].id;
    createdRiderIds.push(riderId);

    adminToken = jwt.sign({ sub: String(adminId), role: "admin" }, TEST_SECRET, {
      algorithm: "HS256",
      expiresIn: "1h",
    });
    riderToken = jwt.sign(
      { sub: String(riderUserId), role: "rider", riderId },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (createdStoreIds.length > 0) {
      await pool.query("DELETE FROM stores WHERE id = ANY($1::int[])", [
        createdStoreIds,
      ]);
    }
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
    await pool.end();

    if (prevSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = prevSecret;
    }
  });

  it("rejects unauthenticated requests to all store endpoints with 401", async () => {
    const createRes = await fetch(`${baseUrl}/api/stores`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Store A",
        address: "123 Main St",
        latitude: 12.9716,
        longitude: 77.5946,
      }),
    });
    assert.equal(createRes.status, 401);

    const listRes = await fetch(`${baseUrl}/api/stores`);
    assert.equal(listRes.status, 401);

    const getRes = await fetch(`${baseUrl}/api/stores/1`);
    assert.equal(getRes.status, 401);
  });

  it("rejects non-admin (rider) requests to all store endpoints with 403", async () => {
    const createRes = await fetch(`${baseUrl}/api/stores`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${riderToken}`,
      },
      body: JSON.stringify({
        name: "Store A",
        address: "123 Main St",
        latitude: 12.9716,
        longitude: 77.5946,
      }),
    });
    assert.equal(createRes.status, 403);

    const listRes = await fetch(`${baseUrl}/api/stores`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(listRes.status, 403);

    const getRes = await fetch(`${baseUrl}/api/stores/1`, {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    assert.equal(getRes.status, 403);
  });

  it("creates, lists, and retrieves stores for admin", async () => {
    const createRes = await fetch(`${baseUrl}/api/stores`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: `  Test Store ${runId}  `,
        address: "  42 MG Road, Bengaluru  ",
        latitude: "12.9756",
        longitude: 77.6066,
      }),
    });

    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    assert.equal(createdBody.success, true);
    assert.equal(createdBody.store.name, `Test Store ${runId}`);
    assert.equal(createdBody.store.address, "42 MG Road, Bengaluru");
    assert.equal(createdBody.store.latitude, 12.9756);
    assert.equal(createdBody.store.longitude, 77.6066);
    assert.ok(createdBody.store.id > 0);
    assert.ok(createdBody.store.createdAt);

    createdStoreIds.push(createdBody.store.id);

    // Boundary coordinates (-90/180)
    const boundaryRes = await fetch(`${baseUrl}/api/stores`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: `Boundary Store ${runId}`,
        address: "South Pole Edge",
        latitude: -90,
        longitude: 180,
      }),
    });
    assert.equal(boundaryRes.status, 201);
    const boundaryBody = await boundaryRes.json();
    createdStoreIds.push(boundaryBody.store.id);

    // List stores
    const listRes = await fetch(`${baseUrl}/api/stores`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.success, true);
    assert.ok(Array.isArray(listBody.stores));
    const foundIds = listBody.stores.map((s) => s.id);
    assert.ok(foundIds.includes(createdBody.store.id));
    assert.ok(foundIds.includes(boundaryBody.store.id));

    // Get single store
    const detailRes = await fetch(
      `${baseUrl}/api/stores/${createdBody.store.id}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(detailRes.status, 200);
    const detailBody = await detailRes.json();
    assert.equal(detailBody.success, true);
    assert.deepEqual(detailBody.store, createdBody.store);
  });

  it("rejects invalid store creation payloads with 400", async () => {
    const invalidPayloads = [
      [],
      { name: "", address: "123 St", latitude: 12.9, longitude: 77.5 },
      { name: "   ", address: "123 St", latitude: 12.9, longitude: 77.5 },
      { name: "a".repeat(121), address: "123 St", latitude: 12.9, longitude: 77.5 },
      { name: "Store", address: "", latitude: 12.9, longitude: 77.5 },
      { name: "Store", address: "   ", latitude: 12.9, longitude: 77.5 },
      { name: "Store", address: "123 St", latitude: -90.1, longitude: 77.5 },
      { name: "Store", address: "123 St", latitude: 90.1, longitude: 77.5 },
      { name: "Store", address: "123 St", latitude: "", longitude: 77.5 },
      { name: "Store", address: "123 St", latitude: null, longitude: 77.5 },
      { name: "Store", address: "123 St", latitude: 12.9, longitude: -180.1 },
      { name: "Store", address: "123 St", latitude: 12.9, longitude: 180.1 },
      { name: "Store", address: "123 St", latitude: 12.9, longitude: false },
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/stores`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.equal("stack" in body, false);
    }
  });

  it("returns 400 for invalid store IDs and 404 for missing stores", async () => {
    for (const badId of ["0", "-1", "1.5", "abc", "9999999999999"]) {
      const res = await fetch(`${baseUrl}/api/stores/${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
    }

    const notFoundRes = await fetch(`${baseUrl}/api/stores/99999999`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(notFoundRes.status, 404);
    assert.deepEqual(await notFoundRes.json(), {
      success: false,
      message: "Store not found",
    });
  });
});
