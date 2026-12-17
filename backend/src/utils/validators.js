export class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
  }
}

function toFiniteNumber(value, fieldName) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new AppError(400, `${fieldName} must be a valid number`);
    }
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    if (Number.isFinite(num)) {
      return num;
    }
  }

  throw new AppError(400, `${fieldName} must be a valid number`);
}

const MAX_PG_INT = 2147483647;

export function parsePositiveInt(value, fieldName) {
  const num = toFiniteNumber(value, fieldName);
  if (!Number.isInteger(num) || num <= 0 || num > MAX_PG_INT) {
    throw new AppError(
      400,
      `${fieldName} must be a valid 32-bit positive integer`
    );
  }
  return num;
}

export function parseBoolean(value, fieldName) {
  if (typeof value !== "boolean") {
    throw new AppError(400, `${fieldName} must be a boolean`);
  }
  return value;
}

const MAX_PG_AMOUNT = 99999999.99;

export function parsePositiveAmount(value, fieldName = "amount") {
  const num = toFiniteNumber(value, fieldName);
  const rounded = Math.round(num * 100) / 100;
  if (rounded <= 0 || rounded > MAX_PG_AMOUNT) {
    throw new AppError(
      400,
      `${fieldName} must be between 0.01 and ${MAX_PG_AMOUNT}`
    );
  }
  return rounded;
}

export function parseCoordinate(value, min, max, fieldName) {
  const num = toFiniteNumber(value, fieldName);
  if (num < min || num > max) {
    throw new AppError(400, `${fieldName} must be between ${min} and ${max}`);
  }
  return num;
}

export function parseRequiredString(value, fieldName, maxLength = 255) {
  if (typeof value !== "string") {
    throw new AppError(400, `${fieldName} is required`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new AppError(
      400,
      `${fieldName} must be between 1 and ${maxLength} characters`
    );
  }
  return trimmed;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmail(value, fieldName = "email") {
  const email = parseRequiredString(value, fieldName, 255).toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    throw new AppError(400, "Valid email is required");
  }
  return email;
}

export function parsePassword(value, fieldName = "password") {
  if (typeof value !== "string" || value.length === 0) {
    throw new AppError(400, `${fieldName} is required`);
  }
  if (value.length > 128) {
    throw new AppError(400, `${fieldName} must not exceed 128 characters`);
  }
  return value;
}
