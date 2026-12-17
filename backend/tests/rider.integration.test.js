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

const TEST_SECRET = "rider-integration-test-jwt-secret-32-chars";
const prevSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_SECRET;

const { default: pool } = await import("../src/config/db.js");
const { default: app } = await import("../src/app.js");

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdOrderIds = [];
const createdStoreIds = [];
const createdRiderIds = [];
const createdUserIds = [];

let server;
let baseUrl;
let adminToken;
let rider1Token;
let rider2Token;
let noProfileRiderToken;

let rider1;
let rider2;
let inactiveRider;

describe("Rider API integration (PostgreSQL)", () => {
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

    const hash = await bcrypt.hash("RiderTestPass!123", 10);

    const createUser = async (name, email, role, isActive = true) => {
      const res = await pool.query(
        `INSERT INTO users (name, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, email, role, is_active`,
        [name, email, hash, role, isActive]
      );
      createdUserIds.push(res.rows[0].id);
      return res.rows[0];
    };

    const createRider = async (user, lat, lng, isOnline = true) => {
      const res = await pool.query(
        `INSERT INTO riders (user_id, current_latitude, current_longitude, is_online)
         VALUES ($1, $2, $3, $4)
         RETURNING id, user_id, current_latitude, current_longitude, is_online`,
        [user.id, lat, lng, isOnline]
      );
      createdRiderIds.push(res.rows[0].id);
      return {
        riderId: res.rows[0].id,
        userId: user.id,
        name: user.name,
        email: user.email,
        isActive: user.is_active,
        isOnline: res.rows[0].is_online,
        currentLatitude: res.rows[0].current_latitude,
        currentLongitude: res.rows[0].current_longitude,
      };
    };

    const adminUser = await createUser(
      "Rider Test Admin",
      `rider-admin-${runId}@example.test`,
      "admin",
      true
    );
    const riderUser1 = await createUser(
      "Rider One",
      `rider1-${runId}@example.test`,
      "rider",
      true
    );
    const riderUser2 = await createUser(
      "Rider Two",
      `rider2-${runId}@example.test`,
      "rider",
      true
    );
    const inactiveUser = await createUser(
      "Inactive Rider",
      `rider-inactive-${runId}@example.test`,
      "rider",
      false
    );
    const noProfileUser = await createUser(
      "No Profile Rider",
      `rider-noprofile-${runId}@example.test`,
      "rider",
      true
    );

    rider1 = await createRider(riderUser1, 12.9716, 77.5946, true);
    rider2 = await createRider(riderUser2, 12.9352, 77.6245, false);
    inactiveRider = await createRider(inactiveUser, 12.9141, 77.6412, true);

    // Seed temporary store + orders in rider_assigned, picked_up, and delivered
    // to verify activeOrderCount counts only rider_assigned and picked_up
    const storeRes = await pool.query(
      `INSERT INTO stores (name, address, latitude, longitude)
       VALUES ($1, $2, 12.97, 77.59)
       RETURNING id`,
      [`Rider Test Store ${runId}`, "100 Test Ave"]
    );
    const storeId = storeRes.rows[0].id;
    createdStoreIds.push(storeId);

    for (const status of ["rider_assigned", "picked_up", "delivered"]) {
      const orderRes = await pool.query(
        `INSERT INTO orders (
           store_id, rider_id, customer_name, customer_latitude, customer_longitude, amount, status
         )
         VALUES ($1, $2, 'Test Customer', 12.98, 77.60, 250.00, $3)
         RETURNING id`,
        [storeId, rider1.riderId, status]
      );
      createdOrderIds.push(orderRes.rows[0].id);
    }

    adminToken = jwt.sign(
      { sub: String(adminUser.id), role: "admin" },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    rider1Token = jwt.sign(
      { sub: String(riderUser1.id), role: "rider", riderId: rider1.riderId },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    rider2Token = jwt.sign(
      { sub: String(riderUser2.id), role: "rider", riderId: rider2.riderId },
      TEST_SECRET,
      { algorithm: "HS256", expiresIn: "1h" }
    );
    noProfileRiderToken = jwt.sign(
      { sub: String(noProfileUser.id), role: "rider" },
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
    if (createdOrderIds.length > 0) {
      await pool.query("DELETE FROM orders WHERE id = ANY($1::int[])", [
        createdOrderIds,
      ]);
    }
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

  it("rejects unauthenticated requests to all rider endpoints with 401", async () => {
    const listRes = await fetch(`${baseUrl}/api/riders`);
    assert.equal(listRes.status, 401);

    const detailRes = await fetch(`${baseUrl}/api/riders/${rider1.riderId}`);
    assert.equal(detailRes.status, 401);

    const patchRes = await fetch(
      `${baseUrl}/api/riders/${rider1.riderId}/availability`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isOnline: false }),
      }
    );
    assert.equal(patchRes.status, 401);
  });

  it("forbids non-admin riders from listing or viewing rider profiles", async () => {
    const listRes = await fetch(`${baseUrl}/api/riders`, {
      headers: { Authorization: `Bearer ${rider1Token}` },
    });
    assert.equal(listRes.status, 403);

    const detailRes = await fetch(`${baseUrl}/api/riders/${rider1.riderId}`, {
      headers: { Authorization: `Bearer ${rider1Token}` },
    });
    assert.equal(detailRes.status, 403);
  });

  it("lists riders ordered by riderId with accurate activeOrderCount, isActive, and no sensitive fields", async () => {
    const res = await fetch(`${baseUrl}/api/riders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.riders));

    for (let i = 1; i < body.riders.length; i++) {
      assert.ok(body.riders[i - 1].riderId < body.riders[i].riderId);
    }

    const found1 = body.riders.find((r) => r.riderId === rider1.riderId);
    const found2 = body.riders.find((r) => r.riderId === rider2.riderId);
    const foundInactive = body.riders.find(
      (r) => r.riderId === inactiveRider.riderId
    );

    assert.ok(found1 && found2 && foundInactive);
    assert.equal(found1.activeOrderCount, 2);
    assert.equal(found1.isActive, true);
    assert.equal(found2.activeOrderCount, 0);
    assert.equal(found2.isOnline, false);
    assert.equal(foundInactive.isActive, false);

    for (const r of [found1, found2, foundInactive]) {
      assert.equal("password_hash" in r, false);
      assert.equal("passwordHash" in r, false);
    }
  });

  it("allows admin to retrieve a single rider with activeOrderCount", async () => {
    const res = await fetch(`${baseUrl}/api/riders/${rider1.riderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.rider.riderId, rider1.riderId);
    assert.equal(body.rider.userId, rider1.userId);
    assert.equal(body.rider.name, rider1.name);
    assert.equal(body.rider.email, rider1.email);
    assert.equal(body.rider.isActive, true);
    assert.equal(body.rider.isOnline, true);
    assert.equal(body.rider.currentLatitude, 12.9716);
    assert.equal(body.rider.currentLongitude, 77.5946);
    assert.equal(body.rider.activeOrderCount, 2);
    assert.ok(body.rider.updatedAt);
    assert.equal("password_hash" in body.rider, false);
  });

  it("allows admin to update any rider availability without altering location", async () => {
    const res = await fetch(
      `${baseUrl}/api/riders/${rider2.riderId}/availability`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ isOnline: true }),
      }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.rider.riderId, rider2.riderId);
    assert.equal(body.rider.isOnline, true);
    assert.equal(body.rider.currentLatitude, rider2.currentLatitude);
    assert.equal(body.rider.currentLongitude, rider2.currentLongitude);
    assert.equal(body.rider.activeOrderCount, 0);
  });

  it("allows a rider to update only their own availability and ignores client-supplied IDs", async () => {
    const ownRes = await fetch(
      `${baseUrl}/api/riders/${rider1.riderId}/availability`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rider1Token}`,
        },
        body: JSON.stringify({
          isOnline: false,
          riderId: rider2.riderId,
          userId: rider2.userId,
        }),
      }
    );
    assert.equal(ownRes.status, 200);
    const ownBody = await ownRes.json();
    assert.equal(ownBody.rider.riderId, rider1.riderId);
    assert.equal(ownBody.rider.isOnline, false);

    // Confirm rider2 was unaffected
    const checkRider2 = await fetch(`${baseUrl}/api/riders/${rider2.riderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const checkBody = await checkRider2.json();
    assert.equal(checkBody.rider.isOnline, true);

    // Rider1 cannot modify rider2
    const otherRes = await fetch(
      `${baseUrl}/api/riders/${rider2.riderId}/availability`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${rider1Token}`,
        },
        body: JSON.stringify({ isOnline: false }),
      }
    );
    assert.equal(otherRes.status, 403);

    // Rider without profile cannot modify any rider
    const noProfileRes = await fetch(
      `${baseUrl}/api/riders/${rider1.riderId}/availability`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${noProfileRiderToken}`,
        },
        body: JSON.stringify({ isOnline: true }),
      }
    );
    assert.equal(noProfileRes.status, 403);
  });

  it("rejects invalid/missing isOnline values, invalid IDs, and missing riders", async () => {
    for (const payload of [
      [],
      {},
      { isOnline: "true" },
      { isOnline: "false" },
      { isOnline: 1 },
      { isOnline: 0 },
      { isOnline: null },
      { isOnline: "yes" },
    ]) {
      const res = await fetch(
        `${baseUrl}/api/riders/${rider1.riderId}/availability`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(payload),
        }
      );
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.equal("stack" in body, false);
    }

    for (const badId of ["0", "-1", "1.5", "abc", "9999999999999"]) {
      const getBad = await fetch(`${baseUrl}/api/riders/${badId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(getBad.status, 400);

      const patchBad = await fetch(
        `${baseUrl}/api/riders/${badId}/availability`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ isOnline: true }),
        }
      );
      assert.equal(patchBad.status, 400);
    }

    const getMissing = await fetch(`${baseUrl}/api/riders/99999999`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(getMissing.status, 404);
    assert.deepEqual(await getMissing.json(), {
      success: false,
      message: "Rider not found",
    });

    const patchMissing = await fetch(
      `${baseUrl}/api/riders/99999999/availability`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ isOnline: true }),
      }
    );
    assert.equal(patchMissing.status, 404);
    assert.deepEqual(await patchMissing.json(), {
      success: false,
      message: "Rider not found",
    });
  });
});
