// Permission and booking rules shared by the browser and the server. Pure functions over plain records.
import { addDaysISO, dayOfWeek, fmtDate, slotLabel, slotStartMs, slotsOverlap, todayManila, weekStartISO } from './dates.js';

// Congregations are kept in the database and managed by coordinators (js/shared/congregations.js is only
// the starting list). A person's record stores the congregation's name, e.g. "South Maimpis - San Fernando
// City PAM"; people see it as "South Maimpis - San Fernando City - PM-03".
export function congregationLabel(c, { section = true } = {}) {
  if (!c) return '';
  const parts = [c.name.replace(/\s+-\s+.*$/, ''), (c.city || '').replace(/\s*\(.*\)\s*$/, '')].filter(Boolean);
  return (section && c.section ? [...parts, c.section] : parts).join(' - ');
}
// The id a congregation from the starting list is stored under, so loading it twice changes nothing.
export const congregationId = (name) => `c-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

export const DEFAULT_SETTINGS = {
  selfBooking: false, // off: only Location Keymen and coordinators put people on shifts
  allowAnyLocation: false, // volunteers may only self-book their congregation's locations and open-to-all locations
  maxShiftsPerWeek: 4, // per volunteer, self-booking only (0 = no limit)
  bookingWindowDays: 60,
  cancelCutoffHours: 12, // volunteers cannot self-cancel inside this window
};

export const SERVING = ['Publisher', 'Regular Pioneer (RP)', 'Elder', 'Ministerial Servant (MS)'];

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
// A title names a position within a role and changes nothing about what the person may do: a Circuit
// Overseer and a Coordinator Assistant have a coordinator's access, a Location Keyman Assistant a
// Location Keyman's. Stored as `title` next to `role`; '' for none.
export const TITLES = { admin: ['co', 'assistant'], keyman: ['assistant'], volunteer: [] };
// The choices offered when a coordinator sets someone's role, as [role, title, label].
export const ROLE_CHOICES = [
  ['volunteer', '', 'Volunteer'],
  ['keyman', 'assistant', 'Location Keyman Assistant'],
  ['keyman', '', 'Location Keyman'],
  ['admin', 'assistant', 'Coordinator Assistant'],
  ['admin', '', 'Coordinator'],
  ['admin', 'co', 'Circuit Overseer (CO)'],
];
export const validTitle = (role, title) => ((TITLES[role] || []).includes(title) ? title : '');
export const roleLabel = (u) =>
  ROLE_CHOICES.find(([r, t]) => r === u?.role && t === validTitle(u.role, u.title || ''))?.[2] || '';
// What a volunteer can report after a duty. An incident also goes to the coordinators.
export const REPORT_KINDS = ['experience', 'incident', 'concern'];
export const REPORT_LABEL = { experience: 'Notable experience', incident: 'Incident', concern: 'Concern' };
// The reports written on a duty, oldest first, as { kind, text, at }. Before version 1.6.0 a duty held
// one report, stored as experience / experienceKind / experienceAt.
export const reportsOf = (b) => {
  const stored = Array.isArray(b?.reports) ? b.reports
    : b?.experience ? [{ kind: b.experienceKind, text: b.experience, at: b.experienceAt || '' }] : [];
  return stored.filter((r) => r?.text)
    .map((r) => ({ kind: REPORT_KINDS.includes(r.kind) ? r.kind : 'experience', text: r.text, at: r.at || '' }));
};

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

// The time slots a location has on a date: that weekday's own list when it has one, else the usual list.
// (A special event always uses the usual list.)
export const slotsOn = (loc, date) => {
  const own = !loc.special && loc.daySlots?.[dayOfWeek(date)];
  return own?.length ? own : loc.slots;
};

export const isManager = (u) => !!u && (u.role === 'admin' || u.role === 'keyman');
export const canManage = (u, locId) =>
  !!u && (u.role === 'admin' || (u.role === 'keyman' && (u.locationIds || []).includes(locId)));

// A congregation can be assigned to several locations: it belongs to every location that lists it, all the
// same, with no main one. A congregation no location lists belongs to the open-to-all location.
export const locationsFor = (congregation, locations) => {
  const listed = locations.filter((l) => (l.congregations || []).includes(congregation)).map((l) => l.id);
  if (listed.length) return listed;
  const open = locations.find((l) => l.openToAll)?.id;
  return open ? [open] : [];
};
// The locations a person belongs to through their congregation. A Location Keyman without a congregation
// counts as belonging to the first location they look after.
export const locationIdsOf = (user, locations) => {
  if (!user) return [];
  if (user.congregation) return locationsFor(user.congregation, locations);
  return user.role === 'keyman' && user.locationIds?.length ? [user.locationIds[0]] : [];
};

// A volunteer serves at their congregation's locations, and at any other location added for them personally
// (someone qualified for a location their congregation is not assigned to).
export const servesAt = (user, locId, locations) =>
  !!user && (locationIdsOf(user, locations).includes(locId) || (user.extraLocationIds || []).includes(locId));

// Locations a volunteer may self-book.
export const canVolunteerAt = (user, loc, settings, locations) =>
  !!user && !!loc && (!!loc.openToAll || servesAt(user, loc.id, locations) || !!settings.allowAnyLocation || user.role !== 'volunteer');

// People whose full record a manager may see: coordinators see all; Location Keymen see their locations'
// congregations and the volunteers added to their locations personally, and Location Keymen of an
// open-to-all location see everyone.
export const canSeeVolunteer = (me, u, locations) => {
  if (!me) return false;
  if (me.role === 'admin' || me.id === u.id) return true;
  if (me.role !== 'keyman') return false;
  const mine = me.locationIds || [];
  return mine.some((id) => servesAt(u, id, locations) || locations.find((l) => l.id === id)?.openToAll);
};

// Apps older than 1.7.0 know one location per person, stored on the record as homeLocationId: they get the
// first of the congregation's locations. Nothing else reads it.
export const homeLocationFor = (congregation, locations) => locationsFor(congregation, locations)[0] ?? null;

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
  if (self && !manage && !canVolunteerAt(user, loc, settings, locations)) return 'This location is assigned to other congregations.';
  const need = shiftNeeds(loc, date);
  if (!need) return 'This location is not scheduled on that day.';
  if (!slotsOn(loc, date).includes(slot)) return 'That time slot does not exist on that day.';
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
