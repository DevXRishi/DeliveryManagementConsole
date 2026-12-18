import { apiRequest } from "./client.js";

export async function listStores({ signal } = {}, request = apiRequest) {
  const data = await request("/api/stores", {
    method: "GET",
    signal,
  });

  if (!Array.isArray(data?.stores)) {
    throw new Error("Invalid stores response from server");
  }

  return data.stores;
}

export async function getStoreById(
  storeId,
  { signal } = {},
  request = apiRequest
) {
  const data = await request(`/api/stores/${encodeURIComponent(storeId)}`, {
    method: "GET",
    signal,
  });

  if (!data?.store) {
    throw new Error("Invalid store details response from server");
  }

  return data.store;
}

export async function createStore(
  { name, address, latitude, longitude },
  request = apiRequest
) {
  const data = await request("/api/stores", {
    method: "POST",
    body: {
      name,
      address,
      latitude,
      longitude,
    },
  });

  if (!data?.store) {
    throw new Error("Invalid store creation response from server");
  }

  return data.store;
}
