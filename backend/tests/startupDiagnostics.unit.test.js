import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  logStartupDiagnostics,
  STARTUP_DIAGNOSTICS_SQL,
} from "../src/utils/startupDiagnostics.js";
import { getAutoCancelConfig } from "../src/workers/autoCancelWorker.js";
import { getMovementConfig } from "../src/workers/riderMovementWorker.js";

describe("Startup diagnostics helper (startupDiagnostics.js)", () => {
  it("logs NODE_ENV, parsed worker flags, and PostgreSQL schema info without exposing secrets", async () => {
    const env = {
      NODE_ENV: "production",
      AUTO_CANCEL_ENABLED: "false",
      MOVEMENT_ENABLED: "false",
      DATABASE_URL: "postgres://secret_user:secret_pass@db.example.com:5432/app",
      DB_USER: "secret_user",
      DB_PASSWORD: "secret_password",
      JWT_SECRET: "super-secret-jwt-value-do-not-print",
    };

    const autoCancelConfig = getAutoCancelConfig(env);
    const movementConfig = getMovementConfig(env);

    const executedQueries = [];
    const loggedLines = [];
    const errorLines = [];

    const fakePool = {
      async query(sql) {
        executedQueries.push(sql);
        return {
          rows: [
            {
              database_name: "delivery_management_db_j8lv",
              current_schema: "public",
              current_schemas: ["pg_catalog", "public"],
              public_orders_exists: true,
            },
          ],
        };
      },
    };

    await logStartupDiagnostics({
      env,
      autoCancelEnabled: autoCancelConfig.enabled,
      movementEnabled: movementConfig.enabled,
      dbPool: fakePool,
      logger: {
        log: (msg) => loggedLines.push(msg),
        error: (msg) => errorLines.push(msg),
      },
    });

    assert.equal(executedQueries.length, 1);
    assert.equal(executedQueries[0], STARTUP_DIAGNOSTICS_SQL);
    assert.equal(errorLines.length, 0);
    assert.equal(loggedLines.length, 1);

    const line = loggedLines[0];
    assert.ok(line.startsWith("[STARTUP DIAGNOSTICS] "));

    for (const secret of [
      "DATABASE_URL",
      "secret_user",
      "secret_pass",
      "secret_password",
      "super-secret-jwt-value-do-not-print",
      "db.example.com",
    ]) {
      assert.equal(line.includes(secret), false);
    }

    const payload = JSON.parse(line.replace("[STARTUP DIAGNOSTICS] ", ""));
    assert.deepEqual(payload, {
      nodeEnv: "production",
      autoCancelEnabled: false,
      movementEnabled: false,
      databaseName: "delivery_management_db_j8lv",
      currentSchema: "public",
      currentSchemas: ["pg_catalog", "public"],
      publicOrdersExists: true,
    });
  });

  it("logs safe error code without throwing when the diagnostic DB query fails", async () => {
    const loggedLines = [];
    const errorLines = [];

    const failingPool = {
      async query() {
        const err = new Error(
          'password authentication failed for user "secret_user"'
        );
        err.code = "28P01";
        throw err;
      },
    };

    await logStartupDiagnostics({
      env: { NODE_ENV: "production" },
      autoCancelEnabled: true,
      movementEnabled: true,
      dbPool: failingPool,
      logger: {
        log: (msg) => loggedLines.push(msg),
        error: (msg) => errorLines.push(msg),
      },
    });

    assert.equal(loggedLines.length, 0);
    assert.equal(errorLines.length, 1);

    const line = errorLines[0];
    assert.equal(line.includes("secret_user"), false);

    const payload = JSON.parse(line.replace("[STARTUP DIAGNOSTICS] ", ""));
    assert.deepEqual(payload, {
      nodeEnv: "production",
      autoCancelEnabled: true,
      movementEnabled: true,
      dbErrorCode: "28P01",
    });
  });
});
