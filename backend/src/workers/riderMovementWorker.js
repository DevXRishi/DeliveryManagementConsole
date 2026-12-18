import {
  advanceActiveRidersMovement,
  assignQueuedAcceptedOrders,
} from "../services/orderService.js";
import { parsePositiveInt } from "../utils/validators.js";

const DEFAULT_ENABLED = true;
const DEFAULT_SPEED_METERS_PER_SEC = 6.94;
const DEFAULT_TICK_MS = 1000;
const DEFAULT_QUEUE_BATCH_SIZE = 20;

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

function parseEnvPositiveNumber(rawValue, name, fallback) {
  if (rawValue === undefined || rawValue.trim() === "") {
    return fallback;
  }

  const trimmed = rawValue.trim();
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    throw new Error(`${name} must be a positive finite number`);
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`${name} must be a positive finite number`);
  }

  return num;
}

export function getMovementConfig(env = process.env) {
  return {
    enabled: parseEnvBoolean(
      env.MOVEMENT_ENABLED,
      "MOVEMENT_ENABLED",
      DEFAULT_ENABLED
    ),
    speedMetersPerSec: parseEnvPositiveNumber(
      env.RIDER_SPEED_METERS_PER_SEC,
      "RIDER_SPEED_METERS_PER_SEC",
      DEFAULT_SPEED_METERS_PER_SEC
    ),
    tickMs: parseEnvPositiveInt(
      env.MOVEMENT_TICK_MS,
      "MOVEMENT_TICK_MS",
      DEFAULT_TICK_MS
    ),
  };
}

export function startRiderMovementWorker(options = {}) {
  const envConfig = getMovementConfig();
  const enabled =
    options.enabled !== undefined ? Boolean(options.enabled) : envConfig.enabled;
  const speedMetersPerSec =
    options.speedMetersPerSec !== undefined
      ? options.speedMetersPerSec
      : envConfig.speedMetersPerSec;
  if (
    typeof speedMetersPerSec !== "number" ||
    !Number.isFinite(speedMetersPerSec) ||
    speedMetersPerSec <= 0
  ) {
    throw new Error("speedMetersPerSec must be a positive finite number");
  }

  const tickMs =
    options.tickMs !== undefined
      ? parsePositiveInt(options.tickMs, "tickMs")
      : envConfig.tickMs;
  const queueBatchSize =
    options.queueBatchSize !== undefined
      ? parsePositiveInt(options.queueBatchSize, "queueBatchSize")
      : DEFAULT_QUEUE_BATCH_SIZE;
  const stepMeters = speedMetersPerSec * (tickMs / 1000);

  const moveTask = options.moveTask || advanceActiveRidersMovement;
  const dispatchTask = options.dispatchTask || assignQueuedAcceptedOrders;

  if (!enabled) {
    return {
      enabled: false,
      config: { enabled, speedMetersPerSec, tickMs, stepMeters },
      async runOnce() {
        return {
          movement: {
            movedRiders: 0,
            pickedUpCount: 0,
            deliveredCount: 0,
            failedRiderIds: [],
          },
          dispatch: { assignedCount: 0, assignedOrderIds: [] },
        };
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
        const movement = await moveTask({ stepMeters });
        const dispatch = await dispatchTask({ batchSize: queueBatchSize });

        if (
          movement?.pickedUpCount > 0 ||
          movement?.deliveredCount > 0 ||
          dispatch?.assignedCount > 0
        ) {
          console.log(
            `Movement tick: moved=${movement.movedRiders}, pickedUp=${movement.pickedUpCount}, delivered=${movement.deliveredCount}, queuedAssigned=${dispatch.assignedCount}`
          );
        }

        return { movement, dispatch };
      } catch (error) {
        console.error(
          "Rider movement worker error:",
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
    config: { enabled, speedMetersPerSec, tickMs, stepMeters },
    runOnce,
    stop,
  };
}
