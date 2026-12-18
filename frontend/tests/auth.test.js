import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchCurrentUser, loginRequest } from "../src/api/authApi.js";
import {
  ApiError,
  clearStoredToken,
  createApiClient,
  getStoredToken,
  setStoredToken,
  TOKEN_STORAGE_KEY,
} from "../src/api/client.js";
import { createSessionManager } from "../src/context/authSession.js";
import {
  evaluateRouteAccess,
  getDefaultRouteForRole,
} from "../src/components/auth/routeAccess.js";
import { formatCoordinates, formatCurrency } from "../src/utils/formatters.js";

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("API client and 401 handling", () => {
  it("attaches Bearer token for protected calls, handles 401, non-JSON, and network errors", async () => {
    const storage = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "jwt-token-1" });
    const calls = [];
    const unauthorizedMessages = [];

    const request = createApiClient({
      getToken: () => getStoredToken(storage),
      getUnauthorizedHandler: () => (msg) => unauthorizedMessages.push(msg),
      urlBuilder: (path) => `http://localhost:5000${path}`,
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        if (url.endsWith("/protected-ok")) {
          return jsonResponse(200, { success: true, ok: true });
        }
        if (url.endsWith("/protected-401")) {
          return jsonResponse(401, {
            success: false,
            message: "Invalid or expired token",
          });
        }
        if (url.endsWith("/bad-html")) {
          return new Response("<html>Bad Gateway</html>", { status: 502 });
        }
        throw new TypeError("Failed to fetch");
      },
    });

    const ok = await request("/protected-ok");
    assert.deepEqual(ok, { success: true, ok: true });
    assert.equal(calls[0].options.headers.Authorization, "Bearer jwt-token-1");

    await assert.rejects(
      () => request("/protected-401"),
      (err) => err instanceof ApiError && err.status === 401
    );
    assert.deepEqual(unauthorizedMessages, ["Invalid or expired token"]);

    await assert.rejects(
      () => request("/bad-html"),
      (err) =>
        err instanceof ApiError &&
        err.status === 502 &&
        err.message === "Request failed with status 502"
    );

    await assert.rejects(
      () => request("/network-down"),
      (err) =>
        err instanceof ApiError && err.status === 0 && err.isNetworkError === true
    );
  });
});

describe("Authentication and session lifecycle", () => {
  it("handles valid admin and rider login and ignores any old stored token", async () => {
    const storage = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "stale-token" });
    const unauthorizedCalls = [];
    const requestHeaders = [];

    const request = createApiClient({
      getToken: () => getStoredToken(storage),
      getUnauthorizedHandler: () => (msg) => unauthorizedCalls.push(msg),
      urlBuilder: (path) => path,
      fetchImpl: async (_url, options) => {
        requestHeaders.push(options.headers);
        return jsonResponse(200, {
          success: true,
          token: "fresh-rider-jwt",
          user: {
            id: 2,
            name: "Demo Rider",
            email: "rider@gmail.com",
            role: "rider",
            riderId: 3,
          },
        });
      },
    });

    const manager = createSessionManager({
      getToken: () => getStoredToken(storage),
      setToken: (token) => setStoredToken(token, storage),
      clearToken: () => clearStoredToken(storage),
      loginApi: (creds) => loginRequest(creds, request),
      fetchUserApi: (token) => fetchCurrentUser(token, request),
    });

    const user = await manager.loginWithCredentials({
      email: "rider@gmail.com",
      password: "secret",
      expectedRole: "rider",
    });

    assert.equal(requestHeaders[0].Authorization, undefined);
    assert.equal(getStoredToken(storage), "fresh-rider-jwt");
    assert.equal(user.role, "rider");
    assert.equal(user.riderId, 3);
    assert.equal(unauthorizedCalls.length, 0);
  });

  it("rejects workspace role mismatch without persisting token or entering wrong workspace", async () => {
    const storage = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "old-token" });

    const makeManagerForRole = (returnedUser) => {
      const request = createApiClient({
        getToken: () => getStoredToken(storage),
        urlBuilder: (path) => path,
        fetchImpl: async () =>
          jsonResponse(200, {
            success: true,
            token: "valid-jwt-wrong-workspace",
            user: returnedUser,
          }),
      });

      return createSessionManager({
        getToken: () => getStoredToken(storage),
        setToken: (token) => setStoredToken(token, storage),
        clearToken: () => clearStoredToken(storage),
        loginApi: (creds) => loginRequest(creds, request),
      });
    };

    const riderInAdminManager = makeManagerForRole({
      id: 2,
      name: "Demo Rider",
      email: "rider@gmail.com",
      role: "rider",
      riderId: 3,
    });

    await assert.rejects(
      () =>
        riderInAdminManager.loginWithCredentials({
          email: "rider@gmail.com",
          password: "secret",
          expectedRole: "admin",
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 403 &&
        /Rider Portal/i.test(err.message)
    );
    assert.equal(getStoredToken(storage), null);

    setStoredToken("old-token-2", storage);
    const adminInRiderManager = makeManagerForRole({
      id: 1,
      name: "Operations Admin",
      email: "admin@gmail.com",
      role: "admin",
    });

    await assert.rejects(
      () =>
        adminInRiderManager.loginWithCredentials({
          email: "admin@gmail.com",
          password: "secret",
          expectedRole: "rider",
        }),
      (err) =>
        err instanceof ApiError &&
        err.status === 403 &&
        /Admin Console/i.test(err.message)
    );
    assert.equal(getStoredToken(storage), null);
  });

  it("rejects invalid credentials without persisting token or triggering session-expired redirect", async () => {
    const storage = createMemoryStorage();
    const unauthorizedCalls = [];

    const request = createApiClient({
      getToken: () => getStoredToken(storage),
      getUnauthorizedHandler: () => (msg) => unauthorizedCalls.push(msg),
      urlBuilder: (path) => path,
      fetchImpl: async () =>
        jsonResponse(401, {
          success: false,
          message: "Invalid email or password",
        }),
    });

    const manager = createSessionManager({
      getToken: () => getStoredToken(storage),
      setToken: (token) => setStoredToken(token, storage),
      clearToken: () => clearStoredToken(storage),
      loginApi: (creds) => loginRequest(creds, request),
    });

    await assert.rejects(
      () =>
        manager.loginWithCredentials({
          email: "wrong@gmail.com",
          password: "bad",
        }),
      (err) => err instanceof ApiError && err.status === 401 && err.message === "Invalid email or password"
    );

    assert.equal(getStoredToken(storage), null);
    assert.equal(unauthorizedCalls.length, 0);
  });

  it("restores session via GET /api/auth/me and deduplicates concurrent initialization checks", async () => {
    const storage = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "valid-jwt" });
    let meCallCount = 0;

    const request = createApiClient({
      getToken: () => getStoredToken(storage),
      urlBuilder: (path) => path,
      fetchImpl: async () => {
        meCallCount += 1;
        return jsonResponse(200, {
          success: true,
          user: {
            id: 2,
            name: "Demo Rider",
            email: "rider@gmail.com",
            role: "rider",
            riderId: 3,
            isOnline: true,
            currentLatitude: 21.1458,
            currentLongitude: 79.0882,
          },
        });
      },
    });

    const manager = createSessionManager({
      getToken: () => getStoredToken(storage),
      clearToken: () => clearStoredToken(storage),
      fetchUserApi: (token) => fetchCurrentUser(token, request),
    });

    const [first, second] = await Promise.all([
      manager.verifyStoredSession(),
      manager.verifyStoredSession(),
    ]);

    assert.equal(meCallCount, 1);
    assert.equal(first.status, "authenticated");
    assert.equal(second.status, "authenticated");
    assert.equal(first.user.isOnline, true);
    assert.equal(first.user.currentLatitude, 21.1458);
  });

  it("clears expired or invalid tokens on /me failure and stops sending token after logout", async () => {
    const storage = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "expired-jwt" });
    const seenHeaders = [];

    const request = createApiClient({
      getToken: () => getStoredToken(storage),
      urlBuilder: (path) => path,
      fetchImpl: async (url, options) => {
        seenHeaders.push(options.headers);
        if (url === "/api/auth/me") {
          return jsonResponse(401, {
            success: false,
            message: "Invalid or expired token",
          });
        }
        return jsonResponse(200, { success: true });
      },
    });

    const manager = createSessionManager({
      getToken: () => getStoredToken(storage),
      setToken: (token) => setStoredToken(token, storage),
      clearToken: () => clearStoredToken(storage),
      fetchUserApi: (token) => fetchCurrentUser(token, request),
    });

    const outcome = await manager.verifyStoredSession();
    assert.equal(outcome.status, "unauthenticated");
    assert.equal(outcome.user, null);
    assert.equal(getStoredToken(storage), null);

    setStoredToken("active-jwt", storage);
    manager.endSession();
    assert.equal(getStoredToken(storage), null);

    await request("/api/orders");
    assert.equal(seenHeaders[seenHeaders.length - 1].Authorization, undefined);
  });
});

describe("Role-based route protection", () => {
  it("enforces unauthenticated redirect, admin access, rider access, and cross-role rejection", () => {
    assert.deepEqual(
      evaluateRouteAccess({ status: "loading", user: null, allowedRoles: ["admin"] }),
      { decision: "loading", redirectTo: null }
    );

    assert.deepEqual(
      evaluateRouteAccess({ status: "unauthenticated", user: null, allowedRoles: ["admin"] }),
      { decision: "unauthenticated", redirectTo: "/login" }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 1, role: "admin" },
        allowedRoles: ["admin"],
      }),
      { decision: "allow", redirectTo: null }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 2, role: "rider", riderId: 3 },
        allowedRoles: ["rider"],
      }),
      { decision: "allow", redirectTo: null }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 2, role: "rider", riderId: 3 },
        allowedRoles: ["admin"],
      }),
      { decision: "forbidden", redirectTo: "/rider" }
    );

    assert.deepEqual(
      evaluateRouteAccess({
        status: "authenticated",
        user: { id: 1, role: "admin" },
        allowedRoles: ["rider"],
      }),
      { decision: "forbidden", redirectTo: "/admin" }
    );

    assert.equal(getDefaultRouteForRole("admin"), "/admin");
    assert.equal(getDefaultRouteForRole("rider"), "/rider");
    assert.equal(getDefaultRouteForRole(undefined), "/login");
  });
});

describe("Formatter null and empty input guards", () => {
  it("handles null, undefined, empty strings, and valid numbers/coordinates safely", () => {
    assert.equal(formatCoordinates(null, null), "—");
    assert.equal(formatCoordinates(undefined, 79.0882), "—");
    assert.equal(formatCoordinates("", "79.0882"), "—");
    assert.equal(formatCoordinates("  ", 79.0882), "—");
    assert.equal(formatCoordinates(0, 0), "0.0000, 0.0000");
    assert.equal(formatCoordinates(21.1458, 79.0882), "21.1458, 79.0882");

    assert.equal(formatCurrency(null), "—");
    assert.equal(formatCurrency(undefined), "—");
    assert.equal(formatCurrency(""), "—");
    assert.equal(formatCurrency("   "), "—");
    assert.equal(formatCurrency("not-a-number"), "—");
    assert.equal(formatCurrency(0), "₹0.00");
    assert.equal(formatCurrency(425.5), "₹425.50");
  });
});
