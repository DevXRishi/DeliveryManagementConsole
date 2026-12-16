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

export function parsePositiveInt(value, fieldName) {
  const num = toFiniteNumber(value, fieldName);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, `${fieldName} must be a positive integer`);
  }
  return num;
}

export function parsePositiveAmount(value, fieldName = "amount") {
  const num = toFiniteNumber(value, fieldName);
  if (num <= 0) {
    throw new AppError(400, `${fieldName} must be a positive number`);
  }
  return Math.round(num * 100) / 100;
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
