import { readFile } from "node:fs/promises";
import pool from "../config/db.js";

const EXPECTED_LOCAL_DB = "delivery_management_db";

async function initDb() {
  let client;

  try {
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
        `Refusing to initialize schema on unexpected database "${connectedDb}". Expected "${EXPECTED_LOCAL_DB}".`
      );
    }

    const schemaPath = new URL("./schema.sql", import.meta.url);
    const schemaSql = await readFile(schemaPath, "utf8");

    await client.query("BEGIN");
    await client.query(schemaSql);
    await client.query("COMMIT");

    console.log(`Schema initialized successfully on database: ${connectedDb}`);
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }
    console.error(
      "Database initialization failed:",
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

initDb();
