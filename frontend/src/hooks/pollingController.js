export function deriveLiveMode({
  enabled,
  isPaused,
  isHidden,
  error,
  lastUpdated,
}) {
  if (!enabled || isPaused || isHidden) {
    return "paused";
  }
  if (error) {
    return "stale";
  }
  if (lastUpdated) {
    return "live";
  }
  return "standby";
}

export function createPollingController({
  fetcher,
  intervalMs = 2500,
  enabled = true,
  initialHidden = false,
  initialRealtimeActive = false,
  onStateChange = () => {},
  setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimer = (id) => globalThis.clearTimeout(id),
  now = () => new Date().toISOString(),
} = {}) {
  let state = {
    data: null,
    error: null,
    isLoading: Boolean(enabled),
    isFetching: false,
    isPaused: false,
    isHidden: Boolean(initialHidden),
    isRealtimeActive: Boolean(initialRealtimeActive),
    lastUpdated: null,
    liveMode: deriveLiveMode({
      enabled,
      isPaused: false,
      isHidden: Boolean(initialHidden),
      error: null,
      lastUpdated: null,
    }),
  };

  let isEnabled = Boolean(enabled);
  let realtimeActive = Boolean(initialRealtimeActive);
  let disposed = false;
  let timerId = null;
  let activeController = null;

  function emit(patch = {}) {
    if (disposed) {
      return;
    }
    const nextState = {
      ...state,
      ...patch,
    };
    nextState.liveMode = deriveLiveMode({
      enabled: isEnabled,
      isPaused: nextState.isPaused,
      isHidden: nextState.isHidden,
      error: nextState.error,
      lastUpdated: nextState.lastUpdated,
    });
    state = nextState;
    onStateChange(state);
  }

  function clearScheduledTimer() {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  }

  function abortActiveRequest() {
    if (activeController) {
      const controller = activeController;
      activeController = null;
      controller.abort();
    }
  }

  function scheduleNext() {
    clearScheduledTimer();
    if (
      disposed ||
      !isEnabled ||
      state.isPaused ||
      state.isHidden ||
      realtimeActive ||
      activeController
    ) {
      return;
    }

    timerId = setTimer(() => {
      timerId = null;
      void runCycle();
    }, intervalMs);
  }

  async function runCycle({ force = false } = {}) {
    if (disposed || !isEnabled) {
      return null;
    }

    if (activeController) {
      if (!force) {
        return null;
      }
      abortActiveRequest();
    }

    clearScheduledTimer();

    const controller = new AbortController();
    activeController = controller;
    emit({
      isFetching: true,
      isLoading: state.lastUpdated === null && state.data === null,
    });

    try {
      const result = await fetcher(controller.signal);

      if (
        disposed ||
        controller.signal.aborted ||
        activeController !== controller
      ) {
        return null;
      }

      const timestamp = now();
      activeController = null;
      emit({
        data: result,
        error: null,
        isLoading: false,
        isFetching: false,
        lastUpdated: timestamp,
      });
      scheduleNext();
      return result;
    } catch (error) {
      if (
        disposed ||
        error?.name === "AbortError" ||
        controller.signal.aborted ||
        activeController !== controller
      ) {
        if (activeController === controller) {
          activeController = null;
          emit({ isFetching: false });
        }
        return null;
      }

      activeController = null;
      emit({
        error: error?.message || "Failed to refresh operational data",
        isLoading: false,
        isFetching: false,
      });
      scheduleNext();
      return null;
    }
  }

  function start() {
    if (disposed || !isEnabled || state.isPaused || state.isHidden) {
      return;
    }
    void runCycle();
  }

  function pause() {
    clearScheduledTimer();
    abortActiveRequest();
    emit({
      isPaused: true,
      isFetching: false,
      isLoading: false,
    });
  }

  function resume() {
    if (disposed) {
      return;
    }
    emit({ isPaused: false });
    if (isEnabled && !state.isHidden) {
      void runCycle({ force: true });
    }
  }

  function togglePause() {
    if (state.isPaused) {
      resume();
    } else {
      pause();
    }
  }

  function setHidden(hidden) {
    const nextHidden = Boolean(hidden);
    if (nextHidden === state.isHidden) {
      return;
    }

    if (nextHidden) {
      clearScheduledTimer();
      abortActiveRequest();
      emit({
        isHidden: true,
        isFetching: false,
      });
    } else {
      emit({ isHidden: false });
      if (isEnabled && !state.isPaused) {
        void runCycle({ force: true });
      }
    }
  }

  function setEnabled(nextEnabled) {
    const flag = Boolean(nextEnabled);
    if (flag === isEnabled) {
      return;
    }
    isEnabled = flag;
    if (!isEnabled) {
      clearScheduledTimer();
      abortActiveRequest();
      emit({ isFetching: false, isLoading: false });
    } else if (!state.isPaused && !state.isHidden) {
      void runCycle({ force: true });
    }
  }

  function setRealtimeActive(nextRealtime) {
    const flag = Boolean(nextRealtime);
    if (flag === realtimeActive) {
      return;
    }
    realtimeActive = flag;
    emit({ isRealtimeActive: flag });
    if (flag) {
      clearScheduledTimer();
    } else if (isEnabled && !state.isPaused && !state.isHidden) {
      scheduleNext();
    }
  }

  function refresh() {
    if (disposed || !isEnabled) {
      return Promise.resolve(null);
    }
    return runCycle({ force: true });
  }

  function dispose() {
    disposed = true;
    clearScheduledTimer();
    abortActiveRequest();
  }

  return {
    getState: () => state,
    start,
    pause,
    resume,
    togglePause,
    setHidden,
    setEnabled,
    setRealtimeActive,
    refresh,
    dispose,
  };
}
