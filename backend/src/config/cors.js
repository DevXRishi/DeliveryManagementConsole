export function getAllowedOrigins() {
  return (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isOriginAllowed(origin, allowedOrigins = getAllowedOrigins()) {
  return !origin || allowedOrigins.includes(origin);
}
