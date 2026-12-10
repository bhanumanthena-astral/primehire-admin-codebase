/** PrimeHire shows and reads every date in IST, whatever the viewer's computer is set to. */
const zone = 'Asia/Kolkata';
const NAIVE = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/;
/** Server timestamps without a zone are UTC. */
function parse(value?: string | Date | null): Date | null {
  if (!value) return null;
  const date = new Date(typeof value === 'string' && NAIVE.test(value) ? value.replace(' ', 'T') + 'Z' : value);
  return Number.isNaN(date.getTime()) ? null : date;
}
export const istDate = (value?: string | Date | null) => {
  const date = parse(value);
  return date ? new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'medium' }).format(date) : '—';
};
export const istDateTime = (value?: string | Date | null) => {
  const date = parse(value);
  return date ? new Intl.DateTimeFormat('en-IN', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(date) + ' IST' : '—';
};
/** Value for a datetime-local field, in IST. */
export const istInput = (value?: string | Date | null) => {
  const date = parse(value);
  return date ? new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 16) : '';
};
/** A time typed by a person (form or spreadsheet) is IST unless it names its own zone. */
export const istToIso = (value: string) => {
  const text = value.trim();
  if (NAIVE.test(text)) return new Date(text.replace(' ', 'T') + '+05:30').toISOString();
  if (/^\d{4}-\d\d-\d\d$/.test(text)) return new Date(text + 'T00:00:00+05:30').toISOString();
  return new Date(text).toISOString();
};
