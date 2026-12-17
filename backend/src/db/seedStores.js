import "dotenv/config";
import { pathToFileURL } from "node:url";
import pool from "../config/db.js";
import { parseCoordinate, parseRequiredString } from "../utils/validators.js";

const EXPECTED_LOCAL_DB = "delivery_management_db";
const ADVISORY_LOCK_KEY = 9042002;

export const DEMO_STORES = [
  {
    name: "Dharampeth Fresh Mart",
    address: "Dharampeth, Nagpur, Maharashtra",
    latitude: 21.1398,
    longitude: 79.0806,
  },
  {
    name: "Sitabuldi Daily Needs",
    address: "Sitabuldi, Nagpur, Maharashtra",
    latitude: 21.1458,
    longitude: 79.0882,
  },
  {
    name: "Sadar Grocery Hub",
    address: "Sadar, Nagpur, Maharashtra",
    latitude: 21.1604,
    longitude: 79.0823,
  },
  {
    name: "Manish Nagar Supermart",
    address: "Manish Nagar, Nagpur, Maharashtra",
    latitude: 21.0927,
    longitude: 79.0613,
  },
  {
    name: "Pratap Nagar Fresh Store",
    address: "Pratap Nagar, Nagpur, Maharashtra",
    latitude: 21.1156,
    longitude: 79.0585,
  },
];

function validateDemoStores(stores) {
  return stores.map((store) => ({
    name: parseRequiredString(store.name, "store name", 120),
    address: parseRequiredString(store.address, "store address", 500),
    latitude: parseCoordinate(store.latitude, -90, 90, "latitude"),
    longitude: parseCoordinate(store.longitude, -180, 180, "longitude"),
  }));
}

export function validateStoreSeedEnv(env = process.env) {
  if (env.TEST_DB_NAME && env.TEST_DB_NAME.trim() !== "") {
    throw new Error(
      "Refusing to seed demo stores when TEST_DB_NAME is set."
    );
  }
}

export function validateStoreSeedDatabase(env = process.env, connectedDb) {
  if (env.NODE_ENV !== "production" && connectedDb !== EXPECTED_LOCAL_DB) {
    throw new Error(
      `Refusing to seed stores on unexpected database "${connectedDb}". Expected "${EXPECTED_LOCAL_DB}".`
    );
  }
}

export async function ensureDemoStores(client, stores = DEMO_STORES) {
  const validatedStores = validateDemoStores(stores);
  const normalizedNames = validatedStores.map((store) =>
    store.name.toLowerCase()
  );

  let inTransaction = false;

  try {
    await client.query("BEGIN");
    inTransaction = true;

    // Serialize store seeding across concurrent runs because stores.name has no UNIQUE constraint.
    await client.query("SELECT pg_advisory_xact_lock($1)", [ADVISORY_LOCK_KEY]);

    const existingResult = await client.query(
      `SELECT id, name
       FROM stores
       WHERE LOWER(TRIM(name)) = ANY($1::text[])
       ORDER BY id ASC`,
      [normalizedNames]
    );

    const existingByName = new Map();
    for (const row of existingResult.rows) {
      const key = row.name.trim().toLowerCase();
      if (!existingByName.has(key)) {
        existingByName.set(key, {
          id: row.id,
          name: row.name,
        });
      }
    }

    let insertedCount = 0;
    let existingCount = 0;
    const syncedStores = [];

    for (const store of validatedStores) {
      const existing = existingByName.get(store.name.toLowerCase());
      if (existing) {
        existingCount += 1;
        syncedStores.push({
          ...existing,
          created: false,
        });
        continue;
      }

      const insertResult = await client.query(
        `INSERT INTO stores (name, address, latitude, longitude)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name`,
        [store.name, store.address, store.latitude, store.longitude]
      );

      insertedCount += 1;
      const inserted = insertResult.rows[0];
      existingByName.set(store.name.toLowerCase(), inserted);
      syncedStores.push({
        id: inserted.id,
        name: inserted.name,
        created: true,
      });
    }

    await client.query("COMMIT");
    inTransaction = false;

    return {
      insertedCount,
      existingCount,
      stores: syncedStores,
    };
  } catch (error) {
    if (inTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error(
          "Store seed rollback failed:",
          rollbackError.message || rollbackError.code || "Unknown error"
        );
      }
    }
    throw error;
  }
}

export async function seedStores() {
  validateStoreSeedEnv(process.env);

  let client;

  try {
    client = await pool.connect();

    const dbCheck = await client.query(
      "SELECT current_database() AS database_name"
    );
    const connectedDb = dbCheck.rows[0]?.database_name;

    validateStoreSeedDatabase(process.env, connectedDb);

    const summary = await ensureDemoStores(client, DEMO_STORES);

    console.log(
      `Demo store seeding complete: ${summary.insertedCount} inserted, ${summary.existingCount} already existed.`
    );

    return summary;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  seedStores().catch((error) => {
    console.error(
      "Demo store seeding failed:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  });
}
