import pool from "../config/db.js";

export const STARTUP_DIAGNOSTICS_SQL = `
  SELECT
    current_database() AS database_name,
    current_schema() AS current_schema,
    current_schemas(true) AS current_schemas,
    to_regclass('public.orders') IS NOT NULL AS public_orders_exists
`;

/**
 * TEMPORARY: Logs non-sensitive startup configuration and PostgreSQL catalog
 * diagnostics to troubleshoot deployment environment and schema mismatches.
 */
export async function logStartupDiagnostics({
  env = process.env,
  autoCancelEnabled,
  movementEnabled,
  dbPool = pool,
  logger = console,
} = {}) {
  const baseInfo = {
    nodeEnv: env.NODE_ENV || "(unset)",
    autoCancelEnabled: Boolean(autoCancelEnabled),
    movementEnabled: Boolean(movementEnabled),
  };

  try {
    const result = await dbPool.query(STARTUP_DIAGNOSTICS_SQL);
    const row = result.rows?.[0] || {};

    logger.log(
      `[STARTUP DIAGNOSTICS] ${JSON.stringify({
        ...baseInfo,
        databaseName: row.database_name ?? null,
        currentSchema: row.current_schema ?? null,
        currentSchemas: row.current_schemas ?? null,
        publicOrdersExists: Boolean(row.public_orders_exists),
      })}`
    );
  } catch (error) {
    logger.error(
      `[STARTUP DIAGNOSTICS] ${JSON.stringify({
        ...baseInfo,
        dbErrorCode: error?.code || error?.name || "DB_QUERY_FAILED",
      })}`
    );
  }
}
