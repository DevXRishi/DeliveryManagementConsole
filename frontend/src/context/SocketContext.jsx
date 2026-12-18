import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "./authContext.js";
import { SocketContext } from "./socketContext.js";
import { createSocketManager } from "../realtime/socketManager.js";

export function SocketProvider({ children, managerFactory = createSocketManager }) {
  const { status: authStatus, user } = useAuth();
  const managerRef = useRef(null);
  const [manager] = useState(() => managerFactory());
  const [connectionState, setConnectionState] = useState(() =>
    manager.getState()
  );

  useEffect(() => {
    managerRef.current = manager;
    const unsubscribe = manager.subscribeState(setConnectionState);
    return () => {
      unsubscribe();
      manager.disconnect();
    };
  }, [manager]);

  useEffect(() => {
    if (authStatus === "authenticated" && user?.role) {
      manager.connect();
    } else if (authStatus === "unauthenticated") {
      manager.disconnect();
    }
  }, [manager, authStatus, user?.role, user?.id]);

  const subscribeEvents = useCallback(
    (eventNames, handler) => manager.subscribeEvents(eventNames, handler),
    [manager]
  );

  const value = useMemo(
    () => ({
      connectionState,
      isConnected: connectionState.status === "connected",
      subscribeEvents,
    }),
    [connectionState, subscribeEvents]
  );

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
}
