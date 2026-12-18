const MIN_JWT_SECRET_LENGTH = 32;
const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "replace_with_a_long_random_secret_at_least_32_chars",
  "replace_with_your_own_generated_32_plus_char_secret",
]);
const PLACEHOLDER_PREFIX_PATTERN = /^replace_with_/i;
const EXPIRES_IN_PATTERN =
  /^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks|y|yr|yrs|year|years)?$/i;

function validateExpiresIn(rawValue) {
  if (rawValue === undefined) {
    return "1d";
  }

  const trimmed = String(rawValue).trim();
  if (!trimmed) {
    throw new Error("JWT_EXPIRES_IN must not be empty when configured");
  }

  const match = EXPIRES_IN_PATTERN.exec(trimmed);
  if (!match || Number(match[1]) <= 0) {
    throw new Error(
      "JWT_EXPIRES_IN must be a valid positive duration such as '1d', '12h', or '3600'"
    );
  }

  // Plain numeric strings in jsonwebtoken represent seconds and must be whole positive numbers
  if (!match[2] && !/^[1-9]\d*$/.test(trimmed)) {
    throw new Error(
      "JWT_EXPIRES_IN must be a valid positive duration such as '1d', '12h', or '3600'"
    );
  }

  return trimmed;
}

export function getJwtConfig() {
  const secret = process.env.JWT_SECRET?.trim() || "";

  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set in environment variables and be at least ${MIN_JWT_SECRET_LENGTH} characters long`
    );
  }

  if (
    KNOWN_PLACEHOLDER_SECRETS.has(secret) ||
    PLACEHOLDER_PREFIX_PATTERN.test(secret)
  ) {
    throw new Error(
      "JWT_SECRET must not use a placeholder value from .env.example"
    );
  }

  const expiresIn = validateExpiresIn(process.env.JWT_EXPIRES_IN);

  return { secret, expiresIn };
}

export function validateJwtConfig() {
  return getJwtConfig();
}
