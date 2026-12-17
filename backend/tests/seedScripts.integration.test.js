import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const seedOrdersScriptPath = fileURLToPath(
  new URL("../src/db/seedOrders.js", import.meta.url)
);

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

const { default: pool } = await import("../src/config/db.js");
const {
  DEMO_STORES,
  ensureDemoStores,
  validateStoreSeedDatabase,
  validateStoreSeedEnv,
} = await import("../src/db/seedStores.js");
const { validateOrderSeedDatabase, validateOrderSeedEnv } = await import(
  "../src/db/seedOrders.js"
);

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const createdStoreIds = [];

describe("Seed scripts: stores idempotency and production order opt-in", () => {
  before(async () => {
    const dbCheck = await pool.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;
    assert.equal(
      connectedDb,
      testDbName,
      `Expected test database "${testDbName}", got "${connectedDb}"`
    );
  });

  after(async () => {
    if (createdStoreIds.length > 0) {
      await pool.query("DELETE FROM stores WHERE id = ANY($1::int[])", [
        createdStoreIds,
      ]);
    }
    await pool.end();
  });

  it("seeds 5 Nagpur demo stores idempotently without overwriting existing stores", async () => {
    assert.equal(DEMO_STORES.length, 5);
    for (const store of DEMO_STORES) {
      assert.ok(store.latitude >= 21.0 && store.latitude <= 21.3);
      assert.ok(store.longitude >= 78.9 && store.longitude <= 79.3);
    }

    const customName = `Custom Test Store ${runId}`;
    const customAddress = "Civil Lines, Nagpur, Maharashtra";
    const client = await pool.connect();

    try {
      const customInsert = await client.query(
        `INSERT INTO stores (name, address, latitude, longitude)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, address, latitude, longitude`,
        [customName, customAddress, 21.152, 79.071]
      );
      const customStore = customInsert.rows[0];
      createdStoreIds.push(customStore.id);

      const firstRun = await ensureDemoStores(client);
      for (const store of firstRun.stores) {
        if (store.created) {
          createdStoreIds.push(store.id);
        }
      }

      assert.equal(firstRun.stores.length, 5);
      assert.equal(firstRun.insertedCount + firstRun.existingCount, 5);

      const countAfterFirst = await client.query(
        "SELECT COUNT(*)::int AS count FROM stores WHERE LOWER(TRIM(name)) = ANY($1::text[])",
        [DEMO_STORES.map((store) => store.name.toLowerCase())]
      );
      assert.equal(countAfterFirst.rows[0].count, 5);

      const secondRun = await ensureDemoStores(client);
      assert.equal(secondRun.insertedCount, 0);
      assert.equal(secondRun.existingCount, 5);
      assert.equal(secondRun.stores.length, 5);

      const countAfterSecond = await client.query(
        "SELECT COUNT(*)::int AS count FROM stores WHERE LOWER(TRIM(name)) = ANY($1::text[])",
        [DEMO_STORES.map((store) => store.name.toLowerCase())]
      );
      assert.equal(countAfterSecond.rows[0].count, 5);

      const preservedCustom = await client.query(
        "SELECT id, name, address FROM stores WHERE id = $1",
        [customStore.id]
      );
      assert.equal(preservedCustom.rows.length, 1);
      assert.equal(preservedCustom.rows[0].name, customName);
      assert.equal(preservedCustom.rows[0].address, customAddress);
    } finally {
      client.release();
    }
  });

  it("enforces store seeder environment and local database guards", () => {
    assert.throws(
      () => validateStoreSeedEnv({ TEST_DB_NAME: "delivery_management_test" }),
      /TEST_DB_NAME/
    );
    assert.doesNotThrow(() => validateStoreSeedEnv({ TEST_DB_NAME: "  " }));

    assert.throws(
      () =>
        validateStoreSeedDatabase(
          { NODE_ENV: "development" },
          "delivery_management_test"
        ),
      /unexpected database/
    );
    assert.doesNotThrow(() =>
      validateStoreSeedDatabase({ NODE_ENV: "development" }, DEV_DB_NAME)
    );
  });

  it("enforces ALLOW_PROD_SEED=true and preserves test/local protections on order seeder", () => {
    for (const invalidValue of [undefined, "", "false", "1", "yes", "TRUE"]) {
      assert.throws(
        () =>
          validateOrderSeedEnv({
            NODE_ENV: "production",
            ALLOW_PROD_SEED: invalidValue,
          }),
        /ALLOW_PROD_SEED=true/
      );
    }

    assert.doesNotThrow(() =>
      validateOrderSeedEnv({
        NODE_ENV: "production",
        ALLOW_PROD_SEED: "true",
      })
    );

    assert.throws(
      () =>
        validateOrderSeedEnv({
          NODE_ENV: "production",
          ALLOW_PROD_SEED: "true",
          TEST_DB_NAME: "delivery_management_test",
        }),
      /TEST_DB_NAME/
    );

    assert.throws(
      () =>
        validateOrderSeedEnv({
          NODE_ENV: "development",
          ALLOW_PROD_SEED: "true",
          TEST_DB_NAME: "delivery_management_test",
        }),
      /TEST_DB_NAME/
    );

    assert.throws(
      () =>
        validateOrderSeedDatabase(
          { NODE_ENV: "development", ALLOW_PROD_SEED: "true" },
          "delivery_management_test"
        ),
      /unexpected database/
    );

    assert.doesNotThrow(() =>
      validateOrderSeedDatabase({ NODE_ENV: "development" }, DEV_DB_NAME)
    );
  });

  it("refuses CLI order seeding in production without ALLOW_PROD_SEED=true and rejects TEST_DB_NAME even with opt-in", async () => {
    await assert.rejects(
      execFileAsync(process.execPath, [seedOrdersScriptPath], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          ALLOW_PROD_SEED: "false",
          TEST_DB_NAME: "",
        },
      }),
      (error) => {
        assert.notEqual(error.code, 0);
        assert.match(error.stderr, /ALLOW_PROD_SEED=true/);
        return true;
      }
    );

    await assert.rejects(
      execFileAsync(process.execPath, [seedOrdersScriptPath], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          ALLOW_PROD_SEED: "true",
          TEST_DB_NAME: testDbName,
        },
      }),
      (error) => {
        assert.notEqual(error.code, 0);
        assert.match(error.stderr, /TEST_DB_NAME/);
        return true;
      }
    );
  });
});
