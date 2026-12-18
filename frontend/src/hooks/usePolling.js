import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSocket } from "../context/socketContext.js";
import {
  buildEventFingerprint,
  createCoalescedScheduler,
} from "../realtime/socketManager.js";
import { createPollingController } from "./pollingController.js";

function formatIntervalLabel(intervalMs) {
  if (intervalMs < 1000) {
    return `${intervalMs}ms`;
  }
  const seconds = intervalMs / 1000;
  return Number.isInteger(seconds) ? `${seconds}s` : `${seconds.toFixed(1)}s`;
}

export function usePolling(
  fetcher,
  {
    intervalMs = 2500,
    enabled = true,
    realtimeEvents = null,
    coalesceMs = 150,
  } = {}
) {
  const socketCtx = useSocket();
  const hasRealtimeEvents =
    Array.isArray(realtimeEvents) && realtimeEvents.length > 0;
  const realtimeConnected = Boolean(hasRealtimeEvents && socketCtx?.isConnected);
  const socketStatus = socketCtx?.connectionState?.status || "disconnected";

  const fetcherRef = useRef(fetcher);
  const controllerRef = useRef(null);
  const realtimeConnectedRef = useRef(realtimeConnected);
  const lastFingerprintRef = useRef("");

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  useEffect(() => {
    realtimeConnectedRef.current = realtimeConnected;
    controllerRef.current?.setRealtimeActive(realtimeConnected);
  }, [realtimeConnected]);

  const [snapshot, setSnapshot] = useState(() => ({
    data: null,
    error: null,
    isLoading: Boolean(enabled),
    isFetching: false,
    isPaused: false,
    isHidden:
      typeof document !== "undefined" && document.visibilityState === "hidden",
    isRealtimeActive: realtimeConnected,
    lastUpdated: null,
    liveMode: enabled ? "standby" : "paused",
  }));

  useEffect(() => {
    const initialHidden =
      typeof document !== "undefined" && document.visibilityState === "hidden";

    const controller = createPollingController({
      fetcher: (signal) => fetcherRef.current(signal),
      intervalMs,
      enabled,
      initialHidden,
      initialRealtimeActive: realtimeConnectedRef.current,
      onStateChange: setSnapshot,
    });

    controllerRef.current = controller;
    setSnapshot(controller.getState());
    controller.start();

    function handleVisibilityChange() {
      if (typeof document !== "undefined") {
        controller.setHidden(document.visibilityState === "hidden");
      }
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange
        );
      }
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [intervalMs, enabled]);

  const eventsKey = hasRealtimeEvents ? realtimeEvents.join("|") : "";

  useEffect(() => {
    if (!hasRealtimeEvents || !socketCtx?.subscribeEvents || !enabled) {
      return undefined;
    }

    const scheduler = createCoalescedScheduler(
      () => {
        const currentState = controllerRef.current?.getState();
        if (
          !currentState ||
          currentState.isPaused ||
          currentState.isHidden
        ) {
          return;
        }
        void controllerRef.current.refresh();
      },
      { windowMs: coalesceMs }
    );

    const eventList = eventsKey.split("|");
    const unsubscribe = socketCtx.subscribeEvents(
      eventList,
      (eventName, payload) => {
        const currentState = controllerRef.current?.getState();
        if (
          !currentState ||
          currentState.isPaused ||
          currentState.isHidden
        ) {
          return;
        }

        const fingerprint = buildEventFingerprint(eventName, payload);
        if (fingerprint === lastFingerprintRef.current) {
          return;
        }
        lastFingerprintRef.current = fingerprint;
        scheduler.trigger();
      }
    );

    return () => {
      scheduler.cancel();
      unsubscribe();
    };
  }, [hasRealtimeEvents, eventsKey, socketCtx, enabled, coalesceMs]);

  const refresh = useCallback(
    () => controllerRef.current?.refresh() ?? Promise.resolve(null),
    []
  );
  const pause = useCallback(() => controllerRef.current?.pause(), []);
  const resume = useCallback(() => controllerRef.current?.resume(), []);
  const togglePause = useCallback(
    () => controllerRef.current?.togglePause(),
    []
  );

  const liveStatus = useMemo(() => {
    const pollingLabel = formatIntervalLabel(intervalMs);
    let intervalLabel = pollingLabel;

    if (hasRealtimeEvents && socketCtx) {
      if (realtimeConnected) {
        intervalLabel = "Socket";
      } else if (socketStatus === "reconnecting") {
        intervalLabel = `${pollingLabel} fallback`;
      } else {
        intervalLabel = `${pollingLabel} polling`;
      }
    }

    return {
      mode: snapshot.liveMode,
      intervalLabel,
      lastUpdated: snapshot.lastUpdated,
      onTogglePause: enabled ? togglePause : null,
    };
  }, [
    snapshot.liveMode,
    snapshot.lastUpdated,
    intervalMs,
    enabled,
    togglePause,
    hasRealtimeEvents,
    socketCtx,
    realtimeConnected,
    socketStatus,
  ]);

  return {
    data: snapshot.data,
    error: snapshot.error,
    isLoading: snapshot.isLoading,
    isFetching: snapshot.isFetching,
    isPaused: snapshot.isPaused,
    isRealtimeConnected: realtimeConnected,
    lastUpdated: snapshot.lastUpdated,
    liveStatus,
    refresh,
    pause,
    resume,
    togglePause,
  };
}
