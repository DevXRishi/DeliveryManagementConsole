import { apiRequest } from "./client.js";

export async function loginRequest({ email, password }, request = apiRequest) {
  const data = await request("/api/auth/login", {
    method: "POST",
    body: { email, password },
    includeAuth: false,
    notifyUnauthorized: false,
  });

  if (!data?.token || !data?.user?.role) {
    throw new Error("Invalid authentication response from server");
  }

  return {
    token: data.token,
    user: data.user,
  };
}

export async function fetchCurrentUser(token, request = apiRequest) {
  const data = await request("/api/auth/me", {
    method: "GET",
    token,
    notifyUnauthorized: false,
  });

  if (!data?.user?.role) {
    throw new Error("Invalid user session response from server");
  }

  return data.user;
}

export async function getCurrentSessionUser(
  { signal } = {},
  request = apiRequest
) {
  const data = await request("/api/auth/me", {
    method: "GET",
    signal,
  });

  if (!data?.user?.role) {
    throw new Error("Invalid user session response from server");
  }

  return data.user;
}
