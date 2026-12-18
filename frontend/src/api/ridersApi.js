import { apiRequest } from "./client.js";

export async function listRiders({ signal } = {}, request = apiRequest) {
  const data = await request("/api/riders", {
    method: "GET",
    signal,
  });

  if (!Array.isArray(data?.riders)) {
    throw new Error("Invalid riders response from server");
  }

  return data.riders;
}

export async function getRiderById(
  riderId,
  { signal } = {},
  request = apiRequest
) {
  const data = await request(`/api/riders/${encodeURIComponent(riderId)}`, {
    method: "GET",
    signal,
  });

  if (!data?.rider) {
    throw new Error("Invalid rider details response from server");
  }

  return data.rider;
}

export async function updateRiderAvailability(
  riderId,
  isOnline,
  request = apiRequest
) {
  const data = await request(
    `/api/riders/${encodeURIComponent(riderId)}/availability`,
    {
      method: "PATCH",
      body: { isOnline: Boolean(isOnline) },
    }
  );

  if (!data?.rider) {
    throw new Error("Invalid rider availability response from server");
  }

  return data.rider;
}
