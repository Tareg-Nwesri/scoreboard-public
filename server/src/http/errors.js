// One error shape for REST and sockets: { error: { code, message, details? } }.
import { ZodError } from 'zod';
import { messages } from '../i18n.js';

export const HTTP_STATUS = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  LINK_INACTIVE: 401,
  LOGIN_FAILED: 401,
  FORBIDDEN: 403,
  NOT_YOUR_CARD: 403,
  NOT_FOUND: 404,
  MATCH_NOT_FOUND: 404,
  IN_USE: 409,
  INVALID_TRANSITION: 409,
  SCORING_CLOSED: 409,
  POINTS_OUT_OF_RANGE: 422,
  KO_ALREADY_PENDING: 409,
  DAY_ALREADY_RESET: 409,
  DAY_CLOSED: 409,
  CARDS_INCOMPLETE: 409,
  TIE_NEEDS_DECISION: 409,
  NOTHING_TO_UNDO: 409,
  ANOTHER_MATCH_LIVE: 409,
  SLUG_TAKEN: 409,
  NAME_TAKEN: 409,
  DRAW_EMPTY: 409,
  BRACKET_NEXT_STARTED: 409,
  BRACKET_STARTED: 409,
  UPLOAD_INVALID: 422,
  RATE_LIMITED: 429,
  BUSY: 503,
  INTERNAL: 500,
};

export class AppError extends Error {
  constructor(code, details) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

function translate(code, locale, details) {
  const table = messages[locale] ?? messages.ar;
  let text = table[code] ?? table.INTERNAL;
  if (details) for (const [k, v] of Object.entries(details)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

// Turns any thrown value into the public error body.
export function toPublicError(err, locale = 'ar') {
  if (err instanceof ZodError) {
    const details = { fields: err.issues.map((i) => i.path.join('.')) };
    return { code: 'VALIDATION', message: translate('VALIDATION', locale), details };
  }
  if (err instanceof AppError) {
    return { code: err.code, message: translate(err.code, locale, err.details), details: err.details };
  }
  const busy = /SQLITE_BUSY|lock timeout|lock_timeout|database is locked/i.test(String(err?.message));
  if (busy) return { code: 'BUSY', message: translate('BUSY', locale) };
  console.error(err);
  return { code: 'INTERNAL', message: translate('INTERNAL', locale) };
}

export function errorHandler(err, req, res, _next) {
  const locale = req.session?.locale ?? 'ar';
  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') err = new AppError('UPLOAD_INVALID');
  if (err?.type === 'entity.parse.failed') err = new AppError('VALIDATION');
  const body = toPublicError(err, locale);
  res.status(HTTP_STATUS[body.code] ?? 500).json({ error: body });
}
