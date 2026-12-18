import { fetchCurrentUser, loginRequest } from "../api/authApi.js";
import {
  ApiError,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from "../api/client.js";

const VALID_ROLES = new Set(["admin", "rider"]);

const ROLE_MISMATCH_MESSAGES = {
  admin:
    "This account is registered as a Rider, not an Admin. Switch to the Rider Portal to sign in.",
  rider:
    "This account is registered as an Admin, not a Rider. Switch to the Admin Console to sign in.",
};

export function isVerifiedUserShape(user) {
  if (!user || typeof user !== "object" || !VALID_ROLES.has(user.role)) {
    return false;
  }
  if (user.role === "rider" && !user.riderId) {
    return false;
  }
  return true;
}

export function createSessionManager({
  getToken = () => getStoredToken(),
  setToken = (token) => setStoredToken(token),
  clearToken = () => clearStoredToken(),
  loginApi = loginRequest,
  fetchUserApi = fetchCurrentUser,
} = {}) {
  let pendingVerification = null;

  async function verifyStoredSession() {
    const token = getToken();
    if (!token) {
      return {
        status: "unauthenticated",
        user: null,
        notice: null,
      };
    }

    if (pendingVerification && pendingVerification.token === token) {
      return pendingVerification.promise;
    }

    const promise = (async () => {
      try {
        const user = await fetchUserApi(token);
        if (!isVerifiedUserShape(user)) {
          clearToken();
          return {
            status: "unauthenticated",
            user: null,
            notice: "Your session could not be verified. Please sign in again.",
          };
        }

        return {
          status: "authenticated",
          user,
          notice: null,
        };
      } catch (error) {
        clearToken();
        const notice =
          error?.status === 403 && error?.message
            ? error.message
            : error?.isNetworkError
              ? error.message
              : "Your session expired. Please sign in again.";

        return {
          status: "unauthenticated",
          user: null,
          notice,
        };
      } finally {
        if (pendingVerification?.promise === promise) {
          pendingVerification = null;
        }
      }
    })();

    pendingVerification = { token, promise };
    return promise;
  }

  async function loginWithCredentials({ email, password, expectedRole = null }) {
    const result = await loginApi({ email, password });
    if (!result?.token || !isVerifiedUserShape(result.user)) {
      throw new Error("Received an invalid user session from the server");
    }

    if (expectedRole && !VALID_ROLES.has(expectedRole)) {
      throw new Error("Invalid workspace role selection");
    }

    // Verify backend-authoritative role matches the chosen workspace before storing any token
    if (expectedRole && result.user.role !== expectedRole) {
      clearToken();
      throw new ApiError(
        403,
        ROLE_MISMATCH_MESSAGES[expectedRole] ||
          "Selected workspace does not match your account role."
      );
    }

    pendingVerification = null;
    setToken(result.token);
    return result.user;
  }

  function endSession() {
    pendingVerification = null;
    clearToken();
  }

  return {
    verifyStoredSession,
    loginWithCredentials,
    endSession,
  };
}
