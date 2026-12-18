import { buildApiUrl } from "../config/env.js";

export const TOKEN_STORAGE_KEY = "dmc_auth_token";

export class ApiError extends Error {
  constructor(status, message, { isNetworkError = false } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

function resolveStorage(customStorage) {
  if (customStorage) {
    return customStorage;
  }
  if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
    return globalThis.localStorage;
  }
  return null;
}

export function getStoredToken(customStorage) {
  try {
    const storage = resolveStorage(customStorage);
    const token = storage?.getItem(TOKEN_STORAGE_KEY);
    return token && token.trim() ? token : null;
  } catch {
    return null;
  }
}

export function setStoredToken(token, customStorage) {
  try {
    const storage = resolveStorage(customStorage);
    if (!storage) {
      return;
    }
    if (!token || typeof token !== "string" || !token.trim()) {
      storage.removeItem(TOKEN_STORAGE_KEY);
      return;
    }
    storage.setItem(TOKEN_STORAGE_KEY, token.trim());
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
}

export function clearStoredToken(customStorage) {
  try {
    const storage = resolveStorage(customStorage);
    storage?.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === "function" ? handler : null;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

function parseJsonSafely(rawText) {
  if (!rawText || !rawText.trim()) {
    return null;
  }
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

export function createApiClient({
  fetchImpl = globalThis.fetch,
  getToken = () => getStoredToken(),
  getUnauthorizedHandler = () => unauthorizedHandler,
  urlBuilder = buildApiUrl,
} = {}) {
  return async function apiRequest(
    path,
    {
      method = "GET",
      body,
      token,
      includeAuth = true,
      notifyUnauthorized = true,
      signal,
      headers = {},
    } = {}
  ) {
    const requestHeaders = {
      Accept: "application/json",
      ...headers,
    };

    let requestBody;
    if (body !== undefined) {
      requestHeaders["Content-Type"] = "application/json";
      requestBody = JSON.stringify(body);
    }

    if (includeAuth) {
      const authToken = token ?? getToken();
      if (authToken) {
        requestHeaders.Authorization = `Bearer ${authToken}`;
      }
    }

    let response;
    try {
      response = await fetchImpl(urlBuilder(path), {
        method,
        headers: requestHeaders,
        body: requestBody,
        signal,
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw error;
      }
      throw new ApiError(
        0,
        "Unable to connect to the server. Please check your connection.",
        { isNetworkError: true }
      );
    }

    const rawText = await response.text();
    const data = parseJsonSafely(rawText);

    if (response.status === 401) {
      const message = data?.message || "Invalid or expired authentication";
      if (notifyUnauthorized) {
        const handler = getUnauthorizedHandler();
        if (handler) {
          handler(message);
        }
      }
      throw new ApiError(401, message);
    }

    if (!response.ok) {
      const message =
        data?.message || `Request failed with status ${response.status}`;
      throw new ApiError(response.status, message);
    }

    if (data === null && rawText.trim()) {
      throw new ApiError(
        response.status,
        "Unexpected non-JSON response from server"
      );
    }

    return data ?? {};
  };
}

export const apiRequest = createApiClient();
