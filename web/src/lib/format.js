// Numbers in the event's digits: latin (0-9) or Arabic-Indic.
const fmts = {};
function nf(digits, opts = {}) {
  const key = digits + JSON.stringify(opts);
  if (!fmts[key]) fmts[key] = new Intl.NumberFormat(digits === 'arabic' ? 'ar-u-nu-arab' : 'ar-u-nu-latn', { useGrouping: false, ...opts });
  return fmts[key];
}

export function formatNumber(n, digits = 'latin') {
  if (n == null) return '–';
  const whole = Number.isInteger(n);
  return nf(digits, whole ? {} : { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
}

// mm:ss (always shown left-to-right).
export function formatClock(ms, digits = 'latin') {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  const two = nf(digits, { minimumIntegerDigits: 2 });
  return `${two.format(m)}:${two.format(s)}`;
}

export function formatTime(ts, locale = 'ar') {
  return new Date(ts).toLocaleTimeString(locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}
