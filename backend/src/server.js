import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import pool from "./config/db.js";
import { validateJwtConfig } from "./config/jwt.js";
import { createSocketServer } from "./realtime/socketServer.js";
import { logStartupDiagnostics } from "./utils/startupDiagnostics.js";
import {
  getAutoCancelConfig,
  startAutoCancelWorker,
} from "./workers/autoCancelWorker.js";
import {
  getMovementConfig,
  startRiderMovementWorker,
} from "./workers/riderMovementWorker.js";

validateJwtConfig();
getAutoCancelConfig();
getMovementConfig();

const PORT = process.env.PORT || 5000;
let autoCancelWorker = null;
let riderMovementWorker = null;
let socketServer = null;
let isShuttingDown = false;

const server = http.createServer(app);
socketServer = createSocketServer(server);

server.listen(PORT, () => {
  if (isShuttingDown) {
    if (server.listening) {
      server.close((error) => {
        if (error) {
          console.error(
            "Error closing HTTP server during aborted startup:",
            error.message || error.code || "Unknown error"
          );
        }
      });
      server.closeIdleConnections?.();
    }
    return;
  }

  console.log(`Server running on http://localhost:${PORT}`);
  autoCancelWorker = startAutoCancelWorker();
  riderMovementWorker = startRiderMovementWorker();
  // TEMPORARY: log non-sensitive runtime and DB schema diagnostics on startup.
  void logStartupDiagnostics({
    autoCancelEnabled: autoCancelWorker.enabled,
    movementEnabled: riderMovementWorker.enabled,
  });
});

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`Received ${signal}. Shutting down gracefully...`);

  try {
    if (autoCancelWorker) {
      await autoCancelWorker.stop();
    }
    if (riderMovementWorker) {
      await riderMovementWorker.stop();
    }

    if (socketServer) {
      await socketServer.close();
    }

    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
        server.closeIdleConnections?.();
      });
    }
  } catch (error) {
    console.error(
      "Error during graceful shutdown:",
      error.message || error.code || "Unknown error"
    );
    process.exitCode = 1;
  } finally {
    try {
      await pool.end();
    } catch (error) {
      console.error(
        "Error closing PostgreSQL pool:",
        error.message || error.code || "Unknown error"
      );
      process.exitCode = 1;
    }
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
