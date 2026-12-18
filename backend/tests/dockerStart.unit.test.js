import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  runDockerStartup,
  validateComposeAutoSeedTarget,
} from "../scripts/dockerStart.js";

function createComposeEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    DB_HOST: "postgres",
    DB_NAME: "delivery_management_db",
    DATABASE_URL: "",
    JWT_SECRET: "docker-startup-test-jwt-secret-32-chars",
    AUTO_SEED_ON_STARTUP: "true",
    SEED_ADMIN_EMAIL: "admin@gmail.com",
    SEED_ADMIN_PASSWORD: "AdminTestPassword!1",
    SEED_RIDER_EMAIL: "rider@gmail.com",
    SEED_RIDER_PASSWORD: "RiderTestPassword!1",
    ...overrides,
  };
}

describe("Docker startup bootstrap (dockerStart.js)", () => {
  it("runs initDb and all four seed scripts in order on default local Compose startup with NODE_ENV=development only for seed subprocesses", async () => {
    const env = createComposeEnv();
    const steps = [];
    let serverStartNodeEnv = null;
    let serverSeedKeysRemaining = [];

    await runDockerStartup({
      env,
      validateConfig: () => {
        steps.push({ kind: "validate" });
      },
      runStep: (script, childEnv) => {
        steps.push({
          kind: "step",
          script,
          nodeEnv: childEnv.NODE_ENV,
          allowProdSeed: childEnv.ALLOW_PROD_SEED,
        });
      },
      startServer: async () => {
        serverStartNodeEnv = env.NODE_ENV;
        serverSeedKeysRemaining = Object.keys(env).filter(
          (k) => k.startsWith("SEED_") || k === "ALLOW_PROD_SEED"
        );
      },
    });

    assert.equal(steps[0].kind, "validate");
    assert.deepEqual(
      steps.slice(1).map((s) => s.script),
      [
        "../src/db/initDb.js",
        "../src/db/seedUsers.js",
        "../src/db/seedStores.js",
        "../src/db/seedRiders.js",
        "../src/db/seedOrders.js",
      ]
    );

    // initDb retains parent NODE_ENV=production
    assert.equal(steps[1].nodeEnv, "production");

    // Seed subprocesses receive NODE_ENV=development and never ALLOW_PROD_SEED=true
    for (const seedStep of steps.slice(2)) {
      assert.equal(seedStep.nodeEnv, "development");
      assert.equal(seedStep.allowProdSeed, undefined);
    }

    // Main backend process retains NODE_ENV=production and strips seed credentials
    assert.equal(serverStartNodeEnv, "production");
    assert.deepEqual(serverSeedKeysRemaining, []);
    assert.equal(env.NODE_ENV, "production");
  });

  it("skips all seed scripts and starts normally when AUTO_SEED_ON_STARTUP=false", async () => {
    const env = createComposeEnv({
      AUTO_SEED_ON_STARTUP: "false",
      SEED_ADMIN_EMAIL: "",
      SEED_ADMIN_PASSWORD: "",
      SEED_RIDER_EMAIL: "",
      SEED_RIDER_PASSWORD: "",
    });
    const executedScripts = [];
    let serverStarted = false;

    await runDockerStartup({
      env,
      validateConfig: () => {},
      runStep: (script) => executedScripts.push(script),
      startServer: async () => {
        serverStarted = true;
      },
    });

    assert.deepEqual(executedScripts, ["../src/db/initDb.js"]);
    assert.equal(serverStarted, true);
    assert.equal(env.NODE_ENV, "production");
  });

  it("rejects remote or unexpected database targets before any seeding and does not silently enable ALLOW_PROD_SEED", async () => {
    const badTargets = [
      { DATABASE_URL: "postgres://user:pass@remote-db:5432/prod_db" },
      { DB_HOST: "remote-db.internal" },
      { DB_NAME: "production_db" },
      { DB_HOST: "localhost" },
    ];

    for (const override of badTargets) {
      const env = createComposeEnv(override);
      const executedScripts = [];
      let serverStarted = false;

      await assert.rejects(
        () =>
          runDockerStartup({
            env,
            validateConfig: () => {},
            runStep: (script) => executedScripts.push(script),
            startServer: async () => {
              serverStarted = true;
            },
          }),
        /Refusing automatic seeding outside the local Compose database/
      );

      // initDb ran, zero seed scripts executed, and server never started
      assert.deepEqual(executedScripts, ["../src/db/initDb.js"]);
      assert.equal(serverStarted, false);
      assert.equal(env.ALLOW_PROD_SEED, undefined);
    }

    assert.throws(
      () => validateComposeAutoSeedTarget(createComposeEnv({ DB_HOST: "10.0.0.5" })),
      /Refusing automatic seeding/
    );
  });

  it("validates JWT and worker config before initializing or seeding the database", async () => {
    const env = createComposeEnv({ JWT_SECRET: "short" });
    const executedScripts = [];

    await assert.rejects(
      () =>
        runDockerStartup({
          env,
          validateConfig: () => {
            throw new Error("Invalid JWT_SECRET");
          },
          runStep: (script) => executedScripts.push(script),
          startServer: async () => {},
        }),
      /Invalid JWT_SECRET/
    );

    assert.deepEqual(executedScripts, []);
  });
});
