import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateJwtConfig } from "../src/config/jwt.js";
import { getAutoCancelConfig } from "../src/workers/autoCancelWorker.js";
import { getMovementConfig } from "../src/workers/riderMovementWorker.js";

const EXPECTED_COMPOSE_DB_HOST = "postgres";
const EXPECTED_COMPOSE_DB_NAME = "delivery_management_db";

const SEED_SCRIPTS = [
  "../src/db/seedUsers.js",
  "../src/db/seedStores.js",
  "../src/db/seedRiders.js",
  "../src/db/seedOrders.js",
];

const SEED_ENV_KEYS = [
  "SEED_ADMIN_EMAIL",
  "SEED_ADMIN_PASSWORD",
  "SEED_RIDER_EMAIL",
  "SEED_RIDER_PASSWORD",
  "SEED_DEMO_RIDER_PASSWORD",
  "ALLOW_PROD_SEED",
];

export function validateComposeAutoSeedTarget(env = process.env) {
  const databaseUrl = env.DATABASE_URL?.trim() || "";
  const dbHost = env.DB_HOST?.trim() || "";
  const dbName = env.DB_NAME?.trim() || "";

  if (
    databaseUrl ||
    dbHost !== EXPECTED_COMPOSE_DB_HOST ||
    dbName !== EXPECTED_COMPOSE_DB_NAME
  ) {
    throw new Error(
      `Refusing automatic seeding outside the local Compose database (${EXPECTED_COMPOSE_DB_HOST}/${EXPECTED_COMPOSE_DB_NAME}).`
    );
  }
}

function defaultRunStep(relativeScriptPath, childEnv) {
  const scriptPath = fileURLToPath(
    new URL(relativeScriptPath, import.meta.url)
  );
  execFileSync(process.execPath, [scriptPath], {
    stdio: "inherit",
    env: childEnv,
  });
}

export async function runDockerStartup({
  env = process.env,
  runStep = defaultRunStep,
  validateConfig = () => {
    validateJwtConfig();
    getAutoCancelConfig();
    getMovementConfig();
  },
  startServer = () => import("../src/server.js"),
} = {}) {
  // Fail fast on invalid JWT or worker configuration before touching the database.
  validateConfig();

  runStep("../src/db/initDb.js", env);

  if (env.AUTO_SEED_ON_STARTUP === "true") {
    validateComposeAutoSeedTarget(env);

    // Local Compose DB identity is verified above; run seed subprocesses in
    // development mode so DB-name checks stay enforced without ALLOW_PROD_SEED.
    const seedChildEnv = {
      ...env,
      NODE_ENV: "development",
    };
    delete seedChildEnv.ALLOW_PROD_SEED;

    for (const seedScript of SEED_SCRIPTS) {
      runStep(seedScript, seedChildEnv);
    }
  }

  for (const key of SEED_ENV_KEYS) {
    delete env[key];
  }

  await startServer();
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  await runDockerStartup();
}
