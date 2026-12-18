import { Server } from "socket.io";
import { getAllowedOrigins, isOriginAllowed } from "../config/cors.js";
import { verifyJwtAndFetchUser } from "../middlewares/auth.js";
import {
  ADMIN_ROOM,
  clearSocketEmitter,
  getRiderRoom,
  setSocketEmitter,
} from "./socketEvents.js";

function extractHandshakeToken(socket) {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.trim();
  }

  const header = socket.handshake?.headers?.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) {
      return token;
    }
  }

  return null;
}

export function createSocketServer(httpServer, { verifyUser = verifyJwtAndFetchUser } = {}) {
  const allowedOrigins = getAllowedOrigins();

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (isOriginAllowed(origin, allowedOrigins)) {
          return callback(null, true);
        }
        return callback(new Error("Origin not allowed"));
      },
      methods: ["GET", "POST"],
    },
  });

  io.use(async (socket, next) => {
    const token = extractHandshakeToken(socket);
    if (!token) {
      return next(new Error("Authentication required"));
    }

    try {
      const user = await verifyUser(token);
      socket.data.user = user;
      return next();
    } catch (error) {
      return next(new Error(error?.message || "Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    if (user.role === "admin") {
      socket.join(ADMIN_ROOM);
      return;
    }

    if (user.role === "rider" && user.riderId) {
      socket.join(getRiderRoom(user.riderId));
      return;
    }

    socket.disconnect(true);
  });

  setSocketEmitter(io);

  return {
    io,
    async close() {
      clearSocketEmitter();
      await io.close();
    },
  };
}
