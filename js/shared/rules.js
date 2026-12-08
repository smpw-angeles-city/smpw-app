// Permission and booking rules shared by the browser and the server. Pure functions over plain records.
import { addDaysISO, dayOfWeek, fmtDate, slotLabel, slotStartMs, slotsOverlap, todayManila, weekStartISO } from './dates.js';
import { CONGREGATIONS } from './congregations.js';

// Congregations come only from the official list. A stored congregation is the official name, e.g.
// "South Maimpis - San Fernando City PAM"; people see it as "South Maimpis - San Fernando City - PM-03".
const CONGREGATION_BY_NAME = new Map(CONGREGATIONS.map((c) => [c.name, c]));
export const isCongregation = (name) => CONGREGATION_BY_NAME.has(name);
export function congregationLabel(name, { section = true } = {}) {
  const c = CONGREGATION_BY_NAME.get(name);
  if (!c) return name || '';
  const parts = [c.name.replace(/\s+-\s+.*$/, ''), c.city.replace(/\s*\(.*\)\s*$/, '')];
  return (section ? [...parts, c.section] : parts).join(' - ');
}

export const DEFAULT_SETTINGS = {
  selfBooking: false, // off: only Location Keymen and coordinators put people on shifts
  allowAnyLocation: false, // volunteers may only self-book their home location and open-to-all locations
  maxShiftsPerWeek: 4, // per volunteer, self-booking only (0 = no limit)
  bookingWindowDays: 60,
  cancelCutoffHours: 12, // volunteers cannot self-cancel inside this window
};

export const SERVING = ['Publisher', 'Regular Pioneer (RP)', 'Elder'];

// What a volunteer is asked about their preparation: each is answered Yes or No, with an optional date
// (many will not remember it). Stored as <key>Attended ('yes' | 'no' | '' until answered) and <key>Date.
export const PREPARATION = [
  { key: 'training', label: 'On-site Training' },
  { key: 'orientation', label: 'SMPW Orientation' },
];
export const PREPARATION_FIELDS = PREPARATION.flatMap(({ key }) => [`${key}Attended`, `${key}Date`]);
// Questions this volunteer has not answered yet; staff are not asked.
export const unansweredPreparation = (u) => (u && u.role === 'volunteer' && !['declined', 'inactive'].includes(u.status)
  ? PREPARATION.filter(({ key }) => !u[`${key}Attended`]) : []);
export const STATUSES = ['approved', 'pending', 'inactive', 'declined'];
export const ROLES = ['volunteer', 'keyman', 'admin'];
// What a volunteer can report after a duty. An incident also goes to the coordinators.
export const REPORT_KINDS = ['experience', 'incident', 'concern'];
export const REPORT_LABEL = { experience: 'Notable experience', incident: 'Incident', concern: 'Concern' };

// How many people a location takes on a date, or null when it has no shifts that day.
// A regular location runs on fixed weekdays with one team size. A special event (for example a yearly
// or monthly event) runs only on the dates listed for it, each with its own team size.
export const shiftNeeds = (loc, date) => {
  if (!loc) return null;
  if (loc.special) {
    const e = (loc.events || []).find((x) => x.date === date);
    return e ? { capacity: e.capacity, minPerShift: Math.min(e.minPerShift || 1, e.capacity) } : null;
  }
  return (loc.days || []).includes(dayOfWeek(date)) ? { capacity: loc.capacity, minPerShift: loc.minPerShift } : null;
};

export const isManager = (u) => !!u && (u.role === 'admin' || u.role === 'keyman');
export const canManage = (u, locId) =>
  !!u && (u.role === 'admin' || (u.role === 'keyman' && (u.locationIds || []).includes(locId)));

// Locations a volunteer may self-book.
export const canVolunteerAt = (user, loc, settings) =>
  !!user && !!loc && (!!loc.openToAll || user.homeLocationId === loc.id || !!settings.allowAnyLocation || user.role !== 'volunteer');

// People whose full record a manager may see: coordinators see all; Location Keymen see their locations'
// congregations, and Location Keymen of an open-to-all location see everyone.
export const canSeeVolunteer = (me, u, locations) => {
  if (!me) return false;
  if (me.role === 'admin' || me.id === u.id) return true;
  if (me.role !== 'keyman') return false;
  const mine = me.locationIds || [];
  return mine.includes(u.homeLocationId) || mine.some((id) => locations.find((l) => l.id === id)?.openToAll);
};

// A congregation belongs to the location that lists it; any other congregation goes to the open-to-all location.
export const homeLocationFor = (congregation, locations) =>
  locations.find((l) => (l.congregations || []).includes(congregation))?.id ||
  locations.find((l) => l.openToAll)?.id || null;

export const bookingId = (b) => `${b.date}|${b.locationId}|${b.slot}|${b.userId}`;
export const shiftText = (loc, date, slot) => `${loc.name} on ${fmtDate(date)} (${slotLabel(slot)})`;

// Returns an error message, or null when the booking is allowed.
// team: bookings already on this shift. userBookings: the volunteer's bookings in the week of `date`.
export function checkBook({ settings, actor, user, loc, date, slot, team, userBookings, locations, now }) {
  const self = actor.id === user.id;
  const manage = canManage(actor, loc?.id);
  if (!loc || loc.active === false) return 'This location is not active.';
  if (user.status !== 'approved') return `${user.name} is not yet approved for SMPW.`;
  if (!self && !manage) return 'Only the Location Keyman for this location can assign others.';
  if (self && !manage && !settings.selfBooking) return 'Shifts are arranged by your Location Keyman. Please contact them to be scheduled.';
  if (self && !manage && !canVolunteerAt(user, loc, settings)) return 'This location is assigned to other congregations.';
  const need = shiftNeeds(loc, date);
  if (!need) return 'This location is not scheduled on that day.';
  if (!loc.slots.includes(slot)) return 'That time slot does not exist.';
  const closure = (loc.closures || []).find((c) => c.date === date);
  if (closure) return `Closed on this day: ${closure.reason}`;
  if (slotStartMs(date, slot) <= now) return 'This shift has already started.';
  if (self && !manage && date > addDaysISO(todayManila(now), settings.bookingWindowDays)) {
    return `Shifts can be booked up to ${settings.bookingWindowDays} days ahead.`;
  }
  if (team.some((b) => b.userId === user.id)) return `${user.name} is already on this shift.`;
  if (team.length >= need.capacity) return 'This shift is full.';
  const clash = userBookings.find((b) => b.date === date && slotsOverlap(b.slot, slot));
  if (clash) {
    const where = locations.find((l) => l.id === clash.locationId)?.name || 'another location';
    return `${user.name} already has a shift at ${where} at that time.`;
  }
  if (self && settings.maxShiftsPerWeek > 0) {
    const ws = weekStartISO(date);
    const we = addDaysISO(ws, 6);
    const count = userBookings.filter((b) => b.date >= ws && b.date <= we).length;
    if (count >= settings.maxShiftsPerWeek) return `You have reached the limit of ${settings.maxShiftsPerWeek} shifts in one week.`;
  }
  return null;
}

export function checkCancel({ settings, actor, booking, now }) {
  const manage = canManage(actor, booking.locationId);
  const self = booking.userId === actor.id;
  if (!self && !manage) return 'You cannot cancel this booking.';
  const start = slotStartMs(booking.date, booking.slot);
  if (start <= now) return 'This shift has already started.';
  const cutoff = settings.cancelCutoffHours;
  if (self && !manage && start - now < cutoff * 3600e3) {
    return `Shifts starting within ${cutoff} hours cannot be cancelled online. Please contact your Location Keyman.`;
  }
  return null;
}
