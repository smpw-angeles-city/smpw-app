// Data layer. In this concept build everything lives in the browser's localStorage.
// The public methods are the seam for a hosted backend (e.g. Firebase Firestore) later:
// views only call `store.*`, never touch storage directly.
import { buildSeed, DATA_VERSION, DEFAULT_SETTINGS, congregationLocation, LOCATIONS } from './seed.js';
import {
  uid, toISO, fromISO, addDays, startOfWeek, slotStart, slotsOverlap, slotLabel, fmtDate, todayISO,
} from './utils.js';

const KEY = 'smpw-app-demo-v1';
const SESSION_KEY = 'smpw-app-session';
const listeners = new Set();
let memorySession = null;

function readLS(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function writeLS(k, v) {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch { /* storage unavailable: keep working in memory */ }
}

function loadDb() {
  const s = readLS(KEY);
  if (s) {
    try {
      const d = JSON.parse(s);
      if (d?.version === DATA_VERSION) return d;
    } catch { /* fall through to seed */ }
  }
  const d = buildSeed();
  writeLS(KEY, JSON.stringify(d));
  return d;
}

let db = loadDb();

function commit() {
  writeLS(KEY, JSON.stringify(db));
  listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
}

const fail = (error) => ({ ok: false, error });
const shiftText = (loc, date, slot) => `${loc.name} on ${fmtDate(date)} (${slotLabel(slot)})`;

export const ALL_CONGREGATIONS = LOCATIONS.flatMap((l) => l.congregations).sort((a, b) => a.localeCompare(b));

export const store = {
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  // ---------- Session ----------
  current() {
    const id = readLS(SESSION_KEY) ?? memorySession;
    return id ? this.user(id) : null;
  },
  login(id) {
    memorySession = id;
    writeLS(SESSION_KEY, id);
    this.generateReminders(id);
  },
  logout() {
    memorySession = null;
    writeLS(SESSION_KEY, null);
  },

  // ---------- Settings ----------
  get settings() { return { ...DEFAULT_SETTINGS, ...db.settings }; },
  updateSettings(patch) {
    db.settings = { ...this.settings, ...patch };
    commit();
  },
  get committee() { return db.committee || []; },

  // ---------- Locations ----------
  locations({ includeInactive = false } = {}) {
    return db.locations.filter((l) => includeInactive || l.active !== false);
  },
  location(id) { return db.locations.find((l) => l.id === id); },
  saveLocation(loc) {
    const i = db.locations.findIndex((l) => l.id === loc.id);
    if (i >= 0) db.locations[i] = { ...db.locations[i], ...loc };
    else db.locations.push({ closures: [], active: true, ...loc, id: loc.id || uid('loc') });
    commit();
  },
  addClosure(locId, date, reason) {
    const loc = this.location(locId);
    loc.closures = [...(loc.closures || []).filter((c) => c.date !== date), { date, reason }]
      .sort((a, b) => a.date.localeCompare(b.date));
    commit();
  },
  removeClosure(locId, date) {
    const loc = this.location(locId);
    loc.closures = (loc.closures || []).filter((c) => c.date !== date);
    commit();
  },
  closureOn(locId, date) {
    return this.location(locId)?.closures?.find((c) => c.date === date) || null;
  },
  // Locations a volunteer may self-book.
  canVolunteerAt(user, locId) {
    const loc = this.location(locId);
    if (!loc || !user) return false;
    return loc.openToAll || user.homeLocationId === locId || this.settings.allowAnyLocation ||
      user.role !== 'volunteer';
  },
  locationsFor(user) {
    return this.locations().filter((l) => this.canVolunteerAt(user, l.id));
  },
  homeLocationFor(congregation) { return congregationLocation(congregation); },

  // ---------- Users ----------
  users() { return db.users; },
  user(id) { return db.users.find((u) => u.id === id); },
  volunteers() { return db.users.filter((u) => u.status !== 'deleted'); },
  saveUser(u) {
    const name = [u.firstName, u.lastName].filter(Boolean).join(' ') || u.name;
    const record = { ...u, name };
    if (record.congregation) record.homeLocationId = congregationLocation(record.congregation);
    const i = db.users.findIndex((x) => x.id === u.id);
    if (i >= 0) db.users[i] = { ...db.users[i], ...record };
    else db.users.push({ role: 'volunteer', status: 'approved', locationIds: [], createdAt: new Date().toISOString(), ...record, id: uid('u') });
    commit();
    return i >= 0 ? db.users[i] : db.users[db.users.length - 1];
  },
  removeUser(id) {
    db.users = db.users.filter((u) => u.id !== id);
    db.bookings = db.bookings.filter((b) => b.userId !== id);
    db.notifications = db.notifications.filter((n) => n.userId !== id);
    commit();
  },
  isManager(user) { return user && (user.role === 'admin' || user.role === 'keyman'); },
  canManage(user, locId) {
    if (!user) return false;
    return user.role === 'admin' || (user.role === 'keyman' && (user.locationIds || []).includes(locId));
  },
  // Volunteers a manager may see: admins see all; key persons see their locations' congregations,
  // and key persons of an open-to-all location see everyone.
  canSeeVolunteer(me, u) {
    if (!me) return false;
    if (me.role === 'admin' || me.id === u.id) return true;
    if (me.role !== 'keyman') return false;
    const mine = me.locationIds || [];
    return mine.includes(u.homeLocationId) || mine.some((id) => this.location(id)?.openToAll);
  },
  managersFor(locId) {
    return db.users.filter((u) => u.role === 'admin' || (u.role === 'keyman' && (u.locationIds || []).includes(locId)));
  },

  submitApplication(data) {
    const u = this.saveUser({ ...data, role: 'volunteer', status: 'pending', source: 'self' });
    for (const m of this.managersFor(u.homeLocationId)) {
      this.notify(m.id, `New volunteer sign-up: ${u.name} (${u.congregation || 'no congregation'}) is awaiting approval.`, 'volunteers?status=pending', false);
    }
    this.notify(u.id, 'Thank you for signing up. Please add your S-73 details and availability in My Profile so your key person can review and approve your account.', 'profile', false);
    commit();
    return u;
  },
  setStatus(userId, status, actor) {
    const u = this.user(userId);
    if (!u) return;
    u.status = status;
    if (status === 'approved') {
      u.approvedBy = actor?.name;
      u.approvedAt = new Date().toISOString();
      this.notify(u.id, `Your SMPW volunteer account has been approved${actor ? ` by ${actor.name}` : ''}. You can now book shifts.`, 'schedule', false);
    }
    if (status === 'inactive' || status === 'declined') {
      const now = new Date();
      db.bookings = db.bookings.filter((b) => b.userId !== userId || slotStart(b.date, b.slot) < now);
      if (status === 'declined') this.notify(u.id, 'Your sign-up could not be approved at this time. Please speak with your key person.', 'dashboard', false);
    }
    commit();
  },

  // ---------- Bookings ----------
  bookings() { return db.bookings; },
  booking(id) { return db.bookings.find((b) => b.id === id); },
  bookingsOn(locId, date) { return db.bookings.filter((b) => b.locationId === locId && b.date === date); },
  shiftTeam(locId, date, slot) {
    return db.bookings.filter((b) => b.locationId === locId && b.date === date && b.slot === slot);
  },
  bookingsForUser(userId) {
    return db.bookings.filter((b) => b.userId === userId)
      .sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));
  },
  bookingsBetween(fromIso, toIso, locId) {
    return db.bookings.filter((b) => b.date >= fromIso && b.date <= toIso && (!locId || b.locationId === locId));
  },
  // Every scheduled shift instance for a location between two dates (inclusive).
  shiftsBetween(loc, fromIso, toIso) {
    const out = [];
    for (let d = fromISO(fromIso); toISO(d) <= toIso; d = addDays(d, 1)) {
      const date = toISO(d);
      if (!loc.days.includes(d.getDay()) || this.closureOn(loc.id, date)) continue;
      for (const slot of loc.slots) out.push({ locationId: loc.id, date, slot });
    }
    return out;
  },

  book({ locationId, date, slot, userId }, actorId) {
    const s = this.settings;
    const actor = this.user(actorId);
    const u = this.user(userId);
    const loc = this.location(locationId);
    const self = actorId === userId;
    if (!u || !actor) return fail('Volunteer not found.');
    if (!loc || loc.active === false) return fail('This location is not active.');
    if (u.status !== 'approved') return fail(`${u.name} is not yet approved for SMPW.`);
    if (!self && !this.canManage(actor, locationId)) return fail('Only the key person for this location can assign others.');
    if (self && !this.canManage(actor, locationId) && !this.canVolunteerAt(u, locationId)) {
      return fail('This location is assigned to other congregations.');
    }
    const d = fromISO(date);
    if (!loc.days.includes(d.getDay())) return fail('This location is not scheduled on that day.');
    if (!loc.slots.includes(slot)) return fail('That time slot does not exist.');
    const closure = this.closureOn(locationId, date);
    if (closure) return fail(`Closed on this day: ${closure.reason}`);
    if (slotStart(date, slot) <= new Date()) return fail('This shift has already started.');
    if (self && !this.canManage(actor, locationId) && d > addDays(new Date(), s.bookingWindowDays)) {
      return fail(`Shifts can be booked up to ${s.bookingWindowDays} days ahead.`);
    }
    const team = this.shiftTeam(locationId, date, slot);
    if (team.some((b) => b.userId === userId)) return fail(`${u.name} is already on this shift.`);
    if (team.length >= loc.capacity) return fail('This shift is full.');
    const clash = db.bookings.find((b) => b.userId === userId && b.date === date && slotsOverlap(b.slot, slot));
    if (clash) return fail(`${u.name} already has a shift at ${this.location(clash.locationId)?.name} at that time.`);
    if (self && s.maxShiftsPerWeek > 0) {
      const ws = toISO(startOfWeek(d));
      const we = toISO(addDays(startOfWeek(d), 6));
      const count = db.bookings.filter((b) => b.userId === userId && b.date >= ws && b.date <= we).length;
      if (count >= s.maxShiftsPerWeek) return fail(`You have reached the limit of ${s.maxShiftsPerWeek} shifts in one week.`);
    }
    const b = { id: uid('b'), locationId, date, slot, userId, createdBy: actorId, createdAt: new Date().toISOString() };
    db.bookings.push(b);
    if (!self) this.notify(userId, `${actor.name} assigned you to ${shiftText(loc, date, slot)}.`, 'my-shifts', false);
    commit();
    return { ok: true, booking: b };
  },

  cancel(bookingId, actorId, reason = '') {
    const b = this.booking(bookingId);
    const actor = this.user(actorId);
    if (!b || !actor) return fail('Booking not found.');
    const loc = this.location(b.locationId);
    const manager = this.canManage(actor, b.locationId);
    const self = b.userId === actorId;
    if (!self && !manager) return fail('You cannot cancel this booking.');
    const start = slotStart(b.date, b.slot);
    if (start <= new Date()) return fail('This shift has already started.');
    const cutoff = this.settings.cancelCutoffHours;
    if (self && !manager && start - Date.now() < cutoff * 3600e3) {
      return fail(`Shifts starting within ${cutoff} hours cannot be cancelled online. Please contact your key person.`);
    }
    db.bookings = db.bookings.filter((x) => x.id !== bookingId);
    const u = this.user(b.userId);
    const why = reason ? ` Reason: ${reason}` : '';
    if (self) {
      for (const m of this.managersFor(b.locationId).filter((m) => m.role === 'keyman')) {
        this.notify(m.id, `${u?.name} cancelled ${shiftText(loc, b.date, b.slot)}.${why}`, `schedule?loc=${loc.id}&week=${toISO(startOfWeek(fromISO(b.date)))}`, false);
      }
    } else {
      this.notify(b.userId, `${actor.name} removed you from ${shiftText(loc, b.date, b.slot)}.${why}`, 'my-shifts', false);
    }
    commit();
    return { ok: true };
  },

  // ---------- Notifications ----------
  notify(userId, text, link = '', save = true) {
    db.notifications.unshift({ id: uid('n'), userId, text, link, createdAt: new Date().toISOString(), read: false });
    if (db.notifications.length > 1000) db.notifications.length = 1000;
    if (save) commit();
  },
  notificationsFor(userId) { return db.notifications.filter((n) => n.userId === userId); },
  unreadCount(userId) { return db.notifications.filter((n) => n.userId === userId && !n.read).length; },
  markAllRead(userId) {
    let changed = false;
    db.notifications.forEach((n) => {
      if (n.userId === userId && !n.read) { n.read = true; changed = true; }
    });
    if (changed) commit();
  },
  // Reminder for shifts today and tomorrow, created once per booking.
  generateReminders(userId) {
    const t = todayISO();
    const tm = toISO(addDays(new Date(), 1));
    let changed = false;
    for (const b of db.bookings) {
      if (b.userId !== userId || b.reminded || (b.date !== t && b.date !== tm)) continue;
      if (slotStart(b.date, b.slot) < new Date()) continue;
      const loc = this.location(b.locationId);
      this.notify(userId, `Reminder: you are scheduled at ${shiftText(loc, b.date, b.slot)}.`, 'my-shifts', false);
      b.reminded = true;
      changed = true;
    }
    if (changed) commit();
  },

  // ---------- Data admin ----------
  exportJSON() { return JSON.stringify(db, null, 2); },
  importJSON(text) {
    const d = JSON.parse(text);
    if (d?.version !== DATA_VERSION || !Array.isArray(d.users) || !Array.isArray(d.locations)) {
      throw new Error('This file is not an SMPW data export.');
    }
    db = d;
    commit();
  },
  reset() {
    db = buildSeed();
    commit();
  },
};
