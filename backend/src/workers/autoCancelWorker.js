import { cancelExpiredPlacedOrders } from "../services/orderService.js";
import { parsePositiveInt } from "../utils/validators.js";

const DEFAULT_ENABLED = true;
const DEFAULT_TIMEOUT_SECONDS = 120;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_TICK_MS = 1000;

function parseEnvBoolean(rawValue, name, fallback) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false") {
    return false;
  }

  throw new Error(`${name} must be "true" or "false"`);
}

function parseEnvPositiveInt(rawValue, name, fallback) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }

  const trimmed = rawValue.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new Error(`${name} must be a positive integer`);
  }

  return parsePositiveInt(trimmed, name);
}

export function getAutoCancelConfig(env = process.env) {
  return {
    enabled: parseEnvBoolean(
      env.AUTO_CANCEL_ENABLED,
      "AUTO_CANCEL_ENABLED",
      DEFAULT_ENABLED
    ),
    timeoutSeconds: parseEnvPositiveInt(
      env.AUTO_CANCEL_TIMEOUT_SECONDS,
      "AUTO_CANCEL_TIMEOUT_SECONDS",
      DEFAULT_TIMEOUT_SECONDS
    ),
    batchSize: parseEnvPositiveInt(
      env.AUTO_CANCEL_BATCH_SIZE,
      "AUTO_CANCEL_BATCH_SIZE",
      DEFAULT_BATCH_SIZE
    ),
    tickMs: parseEnvPositiveInt(
      env.AUTO_CANCEL_TICK_MS,
      "AUTO_CANCEL_TICK_MS",
      DEFAULT_TICK_MS
    ),
  };
}

export function startAutoCancelWorker(options = {}) {
  const envConfig = getAutoCancelConfig();
  const enabled =
    options.enabled !== undefined ? Boolean(options.enabled) : envConfig.enabled;
  const timeoutSeconds =
    options.timeoutSeconds !== undefined
      ? parsePositiveInt(options.timeoutSeconds, "timeoutSeconds")
      : envConfig.timeoutSeconds;
  const batchSize =
    options.batchSize !== undefined
      ? parsePositiveInt(options.batchSize, "batchSize")
      : envConfig.batchSize;
  const tickMs =
    options.tickMs !== undefined
      ? parsePositiveInt(options.tickMs, "tickMs")
      : envConfig.tickMs;
  const task = options.task || cancelExpiredPlacedOrders;

  if (!enabled) {
    return {
      enabled: false,
      config: { enabled, timeoutSeconds, batchSize, tickMs },
      async runOnce() {
        return { cancelledCount: 0, cancelledOrderIds: [] };
      },
      async stop() {},
    };
  }

  let isRunning = false;
  let isStopped = false;
  let activeRunPromise = null;

  async function runOnce() {
    if (isStopped || isRunning) {
      return null;
    }

    isRunning = true;
    const runPromise = (async () => {
      try {
        const result = await task({ timeoutSeconds, batchSize });
        if (result?.cancelledCount > 0) {
          console.log(
            `Auto-cancelled ${result.cancelledCount} expired order(s): ${result.cancelledOrderIds.join(", ")}`
          );
        }
        return result;
      } catch (error) {
        console.error(
          "Auto-cancel worker error:",
          error.message || error.code || "Unknown error"
        );
        return null;
      } finally {
        isRunning = false;
        if (activeRunPromise === runPromise) {
          activeRunPromise = null;
        }
      }
    })();

    activeRunPromise = runPromise;
    return runPromise;
  }

  const timer = setInterval(() => {
    void runOnce();
  }, tickMs);

  async function stop() {
    isStopped = true;
    clearInterval(timer);
    if (activeRunPromise) {
      await activeRunPromise;
    }
  }

  return {
    enabled: true,
    config: { enabled, timeoutSeconds, batchSize, tickMs },
    runOnce,
    stop,
  };
}
