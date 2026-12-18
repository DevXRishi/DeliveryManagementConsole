import { io } from "socket.io-client";
import { getStoredToken } from "../api/client.js";
import { getSocketUrl } from "../config/env.js";

export const SOCKET_EVENTS = {
  ORDER_CREATED: "order:created",
  ORDER_ACCEPTED: "order:accepted",
  ORDER_ASSIGNED: "order:assigned",
  ORDER_CANCELLED: "order:cancelled",
  ORDER_PICKED_UP: "order:picked_up",
  ORDER_DELIVERED: "order:delivered",
  RIDER_LOCATION_UPDATED: "rider:location_updated",
  RIDER_AVAILABILITY_CHANGED: "rider:availability_changed",
};

export const ADMIN_OPERATIONS_EVENTS = [
  SOCKET_EVENTS.ORDER_CREATED,
  SOCKET_EVENTS.ORDER_ACCEPTED,
  SOCKET_EVENTS.ORDER_ASSIGNED,
  SOCKET_EVENTS.ORDER_CANCELLED,
  SOCKET_EVENTS.ORDER_PICKED_UP,
  SOCKET_EVENTS.ORDER_DELIVERED,
  SOCKET_EVENTS.RIDER_LOCATION_UPDATED,
  SOCKET_EVENTS.RIDER_AVAILABILITY_CHANGED,
];

export const RIDER_PORTAL_EVENTS = [
  SOCKET_EVENTS.ORDER_ASSIGNED,
  SOCKET_EVENTS.ORDER_PICKED_UP,
  SOCKET_EVENTS.ORDER_DELIVERED,
  SOCKET_EVENTS.RIDER_LOCATION_UPDATED,
  SOCKET_EVENTS.RIDER_AVAILABILITY_CHANGED,
];

const PERMANENT_AUTH_MESSAGES = [
  "Authentication required",
  "Invalid or expired token",
  "Account is inactive",
  "Rider profile is not configured",
  "Origin not allowed",
];

export function isPermanentSocketAuthError(message) {
  if (typeof message !== "string") {
    return false;
  }
  return PERMANENT_AUTH_MESSAGES.some((pattern) =>
    message.toLowerCase().includes(pattern.toLowerCase())
  );
}

export function buildEventFingerprint(eventName, payload) {
  if (!payload || typeof payload !== "object") {
    return `${eventName}:none`;
  }

  const entityId = payload.orderId ?? payload.riderId ?? "none";
  const statusPart =
    payload.status ??
    (payload.isOnline !== undefined ? String(payload.isOnline) : "");
  const coordsPart =
    payload.currentLatitude !== undefined && payload.currentLongitude !== undefined
      ? `${payload.currentLatitude},${payload.currentLongitude}`
      : "";
  const timePart =
    payload.updatedAt ??
    payload.deliveredAt ??
    payload.pickedUpAt ??
    payload.assignedAt ??
    payload.acceptedAt ??
    payload.cancelledAt ??
    payload.createdAt ??
    "";

  return `${eventName}:${entityId}:${statusPart}:${coordsPart}:${timePart}`;
}

export function createCoalescedScheduler(
  callback,
  {
    windowMs = 150,
    setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = (id) => globalThis.clearTimeout(id),
  } = {}
) {
  let timerId = null;

  function trigger() {
    if (timerId !== null) {
      return;
    }
    timerId = setTimer(() => {
      timerId = null;
      callback();
    }, windowMs);
  }

  function cancel() {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  }

  return {
    trigger,
    cancel,
    hasPending: () => timerId !== null,
  };
}

export function createSocketManager({
  getToken = () => getStoredToken(),
  getUrl = getSocketUrl,
  createClient = io,
  onAuthError = null,
} = {}) {
  let socket = null;
  let activeToken = null;
  let state = {
    status: "disconnected",
    lastError: "",
    lastEventAt: null,
  };

  const stateListeners = new Set();
  const eventSubscribers = new Map();
  const boundSocketEvents = new Map();

  function emitState(patch = {}) {
    state = { ...state, ...patch };
    for (const listener of stateListeners) {
      listener(state);
    }
  }

  function attachEventListenerToSocket(eventName) {
    if (!socket || boundSocketEvents.has(eventName)) {
      return;
    }

    const dispatcher = (payload) => {
      emitState({ lastEventAt: new Date().toISOString() });
      const handlers = eventSubscribers.get(eventName);
      if (!handlers) {
        return;
      }
      for (const handler of handlers) {
        handler(eventName, payload);
      }
    };

    boundSocketEvents.set(eventName, dispatcher);
    socket.on(eventName, dispatcher);
  }

  function detachEventListenerFromSocket(eventName) {
    if (!socket || !boundSocketEvents.has(eventName)) {
      return;
    }
    const dispatcher = boundSocketEvents.get(eventName);
    socket.off(eventName, dispatcher);
    boundSocketEvents.delete(eventName);
  }

  function detachAllListeners() {
    if (!socket) {
      boundSocketEvents.clear();
      return;
    }
    for (const [eventName, dispatcher] of boundSocketEvents.entries()) {
      socket.off(eventName, dispatcher);
    }
    boundSocketEvents.clear();
  }

  function connect() {
    const token = getToken();
    if (!token) {
      disconnect();
      return null;
    }

    if (socket && activeToken === token) {
      if (!socket.connected && state.status !== "connecting") {
        emitState({ status: "connecting", lastError: "" });
        socket.connect();
      }
      return socket;
    }

    disconnect();
    activeToken = token;
    emitState({ status: "connecting", lastError: "" });

    const targetUrl = getUrl();
    const client = createClient(targetUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
      autoConnect: true,
      reconnection: true,
    });

    socket = client;

    client.on("connect", () => {
      if (socket !== client) {
        return;
      }
      emitState({ status: "connected", lastError: "" });
    });

    client.on("disconnect", (reason) => {
      if (socket !== client) {
        return;
      }
      const nextStatus =
        reason === "io client disconnect"
          ? "disconnected"
          : "reconnecting";
      emitState({ status: nextStatus });
    });

    client.on("connect_error", (error) => {
      if (socket !== client) {
        return;
      }
      const message = error?.message || "Socket connection error";
      if (isPermanentSocketAuthError(message)) {
        emitState({ status: "auth_error", lastError: message });
        client.disconnect();
        onAuthError?.(message);
        return;
      }
      emitState({ status: "reconnecting", lastError: message });
    });

    for (const eventName of eventSubscribers.keys()) {
      attachEventListenerToSocket(eventName);
    }

    return client;
  }

  function disconnect() {
    activeToken = null;
    if (socket) {
      const current = socket;
      detachAllListeners();
      current.removeAllListeners?.();
      current.disconnect();
      socket = null;
    }
    emitState({ status: "disconnected", lastError: "" });
  }

  function subscribeState(listener) {
    stateListeners.add(listener);
    listener(state);
    return () => {
      stateListeners.delete(listener);
    };
  }

  function subscribeEvents(eventNames, handler) {
    const names = Array.isArray(eventNames) ? eventNames : [eventNames];
    for (const eventName of names) {
      if (!eventSubscribers.has(eventName)) {
        eventSubscribers.set(eventName, new Set());
      }
      eventSubscribers.get(eventName).add(handler);
      attachEventListenerToSocket(eventName);
    }

    return () => {
      for (const eventName of names) {
        const handlers = eventSubscribers.get(eventName);
        if (!handlers) {
          continue;
        }
        handlers.delete(handler);
        if (handlers.size === 0) {
          eventSubscribers.delete(eventName);
          detachEventListenerFromSocket(eventName);
        }
      }
    };
  }

  return {
    connect,
    disconnect,
    subscribeState,
    subscribeEvents,
    getState: () => state,
  };
}
