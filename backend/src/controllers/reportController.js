import { getReportSummary } from "../services/reportService.js";
import { AppError } from "../utils/validators.js";

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i;

function parseDateFilter(rawValue, fieldName, { isUpperBound = false } = {}) {
  if (rawValue === undefined) {
    return null;
  }

  if (typeof rawValue !== "string") {
    throw new AppError(400, `${fieldName} must be a valid date string`);
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new AppError(400, `${fieldName} must be a valid date string`);
  }

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));

    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      throw new AppError(400, `${fieldName} is not a valid calendar date`);
    }

    if (isUpperBound) {
      const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
      return {
        raw: trimmed,
        boundIso: nextDay.toISOString(),
        compareMs: Date.UTC(year, month - 1, day, 23, 59, 59, 999),
        isExclusive: true,
      };
    }

    return {
      raw: trimmed,
      boundIso: utcDate.toISOString(),
      compareMs: utcDate.getTime(),
      isExclusive: false,
    };
  }

  if (!ISO_DATETIME_REGEX.test(trimmed)) {
    throw new AppError(
      400,
      `${fieldName} must use YYYY-MM-DD or ISO-8601 format`
    );
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, `${fieldName} is not a valid timestamp`);
  }

  return {
    raw: trimmed,
    boundIso: parsed.toISOString(),
    compareMs: parsed.getTime(),
    isExclusive: false,
  };
}

export async function getReportSummaryHandler(req, res) {
  const fromParsed = parseDateFilter(req.query.from, "from", {
    isUpperBound: false,
  });
  const toParsed = parseDateFilter(req.query.to, "to", {
    isUpperBound: true,
  });

  if (fromParsed && toParsed && fromParsed.compareMs > toParsed.compareMs) {
    throw new AppError(400, "from date must not be after to date");
  }

  const summary = await getReportSummary({
    fromRaw: fromParsed?.raw || null,
    toRaw: toParsed?.raw || null,
    fromBound: fromParsed?.boundIso || null,
    toBound: toParsed?.boundIso || null,
    toExclusive: Boolean(toParsed?.isExclusive),
  });

  res.status(200).json({
    success: true,
    summary,
  });
}
