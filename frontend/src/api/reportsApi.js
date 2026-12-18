import { apiRequest } from "./client.js";

export async function getReportSummary(
  { from = "", to = "", signal } = {},
  request = apiRequest
) {
  const params = new URLSearchParams();
  if (typeof from === "string" && from.trim()) {
    params.set("from", from.trim());
  }
  if (typeof to === "string" && to.trim()) {
    params.set("to", to.trim());
  }

  const queryString = params.toString();
  const path = queryString
    ? `/api/reports/summary?${queryString}`
    : "/api/reports/summary";

  const data = await request(path, {
    method: "GET",
    signal,
  });

  if (!data?.summary || typeof data.summary !== "object") {
    throw new Error("Invalid reports summary response from server");
  }

  return data.summary;
}
