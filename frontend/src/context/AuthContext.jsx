import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setUnauthorizedHandler } from "../api/client.js";
import { AuthContext } from "./authContext.js";
import { createSessionManager } from "./authSession.js";

const defaultSessionManager = createSessionManager();

export function AuthProvider({
  children,
  sessionManager = defaultSessionManager,
}) {
  const [status, setStatus] = useState("loading");
  const [user, setUser] = useState(null);
  const [authNotice, setAuthNotice] = useState(null);
  const sessionGenerationRef = useRef(0);

  const handleUnauthorized = useCallback(
    (message) => {
      sessionGenerationRef.current += 1;
      sessionManager.endSession();
      setUser(null);
      setStatus("unauthenticated");
      setAuthNotice(message || "Your session expired. Please sign in again.");
    },
    [sessionManager]
  );

  useEffect(() => {
    const unregister = setUnauthorizedHandler(handleUnauthorized);
    return unregister;
  }, [handleUnauthorized]);

  useEffect(() => {
    let isActive = true;
    const initGeneration = sessionGenerationRef.current;

    sessionManager.verifyStoredSession().then((outcome) => {
      if (!isActive || sessionGenerationRef.current !== initGeneration) {
        return;
      }
      setUser(outcome.user);
      setStatus(outcome.status);
      setAuthNotice(outcome.notice);
    });

    return () => {
      isActive = false;
    };
  }, [sessionManager]);

  const login = useCallback(
    async ({ email, password, expectedRole = null }) => {
      const nextGeneration = sessionGenerationRef.current + 1;
      sessionGenerationRef.current = nextGeneration;

      const authenticatedUser = await sessionManager.loginWithCredentials({
        email,
        password,
        expectedRole,
      });

      if (sessionGenerationRef.current === nextGeneration) {
        setUser(authenticatedUser);
        setStatus("authenticated");
        setAuthNotice(null);
      }

      return authenticatedUser;
    },
    [sessionManager]
  );

  const logout = useCallback(() => {
    sessionGenerationRef.current += 1;
    sessionManager.endSession();
    setUser(null);
    setStatus("unauthenticated");
    setAuthNotice(null);
  }, [sessionManager]);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      authNotice,
      isAuthenticated: status === "authenticated" && Boolean(user),
      login,
      logout,
      clearAuthNotice,
    }),
    [status, user, authNotice, login, logout, clearAuthNotice]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
