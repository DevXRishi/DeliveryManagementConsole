import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPollingController } from "../src/hooks/pollingController.js";
import {
  buildEventFingerprint,
  createCoalescedScheduler,
  createSocketManager,
  isPermanentSocketAuthError,
} from "../src/realtime/socketManager.js";

function createFakeSocketClient() {
  const listeners = new Map();
  let connected = false;
  let disconnectCount = 0;

  return {
    get connected() {
      return connected;
    },
    on(event, fn) {
      if (!listeners.has(event)) {
        listeners.set(event, new Set());
      }
      listeners.get(event).add(fn);
    },
    off(event, fn) {
      listeners.get(event)?.delete(fn);
    },
    removeAllListeners() {
      listeners.clear();
    },
    connect() {
      connected = true;
    },
    disconnect() {
      connected = false;
      disconnectCount += 1;
    },
    emitServerEvent(event, ...args) {
      for (const fn of [...(listeners.get(event) || [])]) {
        fn(...args);
      }
    },
    listenerCount(event) {
      return listeners.get(event)?.size || 0;
    },
    getDisconnectCount: () => disconnectCount,
  };
}

describe("Frontend Socket.IO manager, coalescing, and polling fallback", () => {
  it("authenticates via socket auth option without exposing token in URL and handles reconnects/auth errors", () => {
    let fakeClient = null;
    let capturedUrl = null;
    let capturedOptions = null;
    let authErrorMessage = "";

    const manager = createSocketManager({
      getToken: () => "secret-jwt-token",
      getUrl: () => "https://api.example.com",
      onAuthError: (msg) => {
        authErrorMessage = msg;
      },
      createClient: (url, options) => {
        capturedUrl = url;
        capturedOptions = options;
        fakeClient = createFakeSocketClient();
        return fakeClient;
      },
    });

    manager.connect();
    assert.equal(capturedUrl, "https://api.example.com");
    assert.equal(capturedOptions.auth.token, "secret-jwt-token");
    assert.equal(manager.getState().status, "connecting");

    fakeClient.emitServerEvent("connect");
    assert.equal(manager.getState().status, "connected");

    // Transient disconnect enters reconnecting
    fakeClient.emitServerEvent("disconnect", "transport close");
    assert.equal(manager.getState().status, "reconnecting");

    fakeClient.emitServerEvent("connect");
    assert.equal(manager.getState().status, "connected");

    // Permanent auth rejection stops reconnects and fires onAuthError
    fakeClient.emitServerEvent(
      "connect_error",
      new Error("Invalid or expired token")
    );
    assert.equal(manager.getState().status, "auth_error");
    assert.equal(authErrorMessage, "Invalid or expired token");
    assert.equal(fakeClient.getDisconnectCount(), 1);
    assert.equal(isPermanentSocketAuthError("Invalid or expired token"), true);
    assert.equal(isPermanentSocketAuthError("xhr poll error"), false);
  });

  it("prevents duplicate socket listeners and cleans up subscriptions on unsubscribe/disconnect", () => {
    let fakeClient = null;
    const manager = createSocketManager({
      getToken: () => "secret-jwt-token",
      getUrl: () => undefined,
      createClient: () => {
        fakeClient = createFakeSocketClient();
        return fakeClient;
      },
    });

    manager.connect();

    const callsA = [];
    const callsB = [];
    const unsubA = manager.subscribeEvents(["order:assigned"], (name, payload) =>
      callsA.push({ name, payload })
    );
    const unsubB = manager.subscribeEvents(["order:assigned"], (name, payload) =>
      callsB.push({ name, payload })
    );

    // Only one underlying socket.on listener is registered for order:assigned
    assert.equal(fakeClient.listenerCount("order:assigned"), 1);

    fakeClient.emitServerEvent("order:assigned", { orderId: 11, status: "rider_assigned" });
    assert.equal(callsA.length, 1);
    assert.equal(callsB.length, 1);

    unsubA();
    assert.equal(fakeClient.listenerCount("order:assigned"), 1);

    unsubB();
    assert.equal(fakeClient.listenerCount("order:assigned"), 0);

    manager.disconnect();
    assert.equal(manager.getState().status, "disconnected");
  });

  it("coalesces simultaneous event bursts and detects duplicate event fingerprints", () => {
    let refreshCount = 0;
    let scheduledCallback = null;
    let clearedCount = 0;

    const scheduler = createCoalescedScheduler(
      () => {
        refreshCount += 1;
      },
      {
        windowMs: 150,
        setTimer: (fn) => {
          scheduledCallback = fn;
          return 77;
        },
        clearTimer: () => {
          clearedCount += 1;
          scheduledCallback = null;
        },
      }
    );

    scheduler.trigger();
    scheduler.trigger();
    scheduler.trigger();
    assert.equal(scheduler.hasPending(), true);
    assert.equal(refreshCount, 0);

    scheduledCallback();
    assert.equal(refreshCount, 1);
    assert.equal(scheduler.hasPending(), false);

    scheduler.trigger();
    scheduler.cancel();
    assert.equal(clearedCount, 1);
    assert.equal(scheduler.hasPending(), false);

    const fp1 = buildEventFingerprint("rider:location_updated", {
      riderId: 3,
      currentLatitude: 21.14,
      currentLongitude: 79.08,
      updatedAt: "2026-12-18T10:00:00Z",
    });
    const fp2 = buildEventFingerprint("rider:location_updated", {
      riderId: 3,
      currentLatitude: 21.14,
      currentLongitude: 79.08,
      updatedAt: "2026-12-18T10:00:00Z",
    });
    const fp3 = buildEventFingerprint("rider:location_updated", {
      riderId: 3,
      currentLatitude: 21.141,
      currentLongitude: 79.08,
      updatedAt: "2026-12-18T10:00:01Z",
    });
    assert.equal(fp1, fp2);
    assert.notEqual(fp1, fp3);
  });

  it("pauses periodic polling when Socket.IO is active and falls back automatically on disconnect", async () => {
    let scheduledTimerCount = 0;
    let clearedTimerCount = 0;
    let fetchCount = 0;

    const controller = createPollingController({
      intervalMs: 1000,
      initialRealtimeActive: true,
      setTimer: () => {
        scheduledTimerCount += 1;
        return scheduledTimerCount;
      },
      clearTimer: () => {
        clearedTimerCount += 1;
      },
      fetcher: async () => {
        fetchCount += 1;
        return { ok: true };
      },
    });

    controller.start();
    await new Promise((r) => setTimeout(r, 0));

    // Initial load ran, and ZERO periodic timers scheduled while Socket.IO is connected
    assert.equal(fetchCount, 1);
    assert.equal(scheduledTimerCount, 0);
    assert.equal(controller.getState().isRealtimeActive, true);

    // Socket.IO disconnects -> fallback polling schedules immediately
    controller.setRealtimeActive(false);
    assert.equal(controller.getState().isRealtimeActive, false);
    assert.equal(scheduledTimerCount, 1);

    // Socket.IO reconnects -> periodic timer cleared cleanly
    controller.setRealtimeActive(true);
    assert.equal(clearedTimerCount >= 1, true);
    assert.equal(controller.getState().isRealtimeActive, true);

    controller.dispose();
  });
});
