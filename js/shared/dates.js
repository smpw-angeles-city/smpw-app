// Date helpers shared by the browser and the server. No DOM, no device time zone:
// calendar dates are ISO yyyy-mm-dd strings and clock times are Asia/Manila (UTC+8, no daylight saving).
const MANILA_OFFSET_MS = 8 * 3600e3;

export const pad = (n) => String(n).padStart(2, '0');

const utc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const isoOf = (d) => d.toISOString().slice(0, 10);

export const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && isoOf(utc(s)) === s;
export const addDaysISO = (iso, n) => {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoOf(d);
};
export const dayOfWeek = (iso) => utc(iso).getUTCDay();
export const weekStartISO = (iso) => addDaysISO(iso, -((dayOfWeek(iso) + 6) % 7)); // Monday
export const todayManila = (nowMs = Date.now()) => isoOf(new Date(nowMs + MANILA_OFFSET_MS));
// Whole years from birthdate to onDate, both ISO dates; null when there is no valid birthdate.
export const ageOn = (birthdate, onDate) => {
  if (!isValidDate(birthdate)) return null;
  const [by, bm, bd] = birthdate.split('-').map(Number);
  const [y, m, d] = onDate.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
};

export const fmtDate = (iso, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  utc(iso).toLocaleDateString('en-PH', { ...opts, timeZone: 'UTC' });

export const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
export const fmtTime = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const slotParts = (slot) => slot.split('-');
export const slotLabel = (slot) => {
  const [a, b] = slotParts(slot);
  return `${fmtTime(a)} – ${fmtTime(b)}`;
};
export const slotHours = (slot) => {
  const [a, b] = slotParts(slot);
  return (toMinutes(b) - toMinutes(a)) / 60;
};
// The instant a shift starts, as epoch milliseconds.
export const slotStartMs = (date, slot) =>
  utc(date).getTime() + toMinutes(slotParts(slot)[0]) * 60e3 - MANILA_OFFSET_MS;
export const slotsOverlap = (a, b) => {
  const [a1, a2] = slotParts(a).map(toMinutes);
  const [b1, b2] = slotParts(b).map(toMinutes);
  return a1 < b2 && b1 < a2;
};
export const isValidSlot = (s) => /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(s || '') &&
  toMinutes(slotParts(s)[1]) > toMinutes(slotParts(s)[0]);
