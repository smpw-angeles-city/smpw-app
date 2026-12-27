// Data layer for the views. Reads are synchronous, from the last snapshot the backend sent (already limited
// to what this person may see). Changes are asynchronous: they go to the backend, which checks permissions
// and rules, and the snapshot is then refreshed. The backend is the server in 'api' mode, or the same
// service running in this browser over sample data in 'demo' mode.
import { config } from './config.js';
import * as auth from './auth.js';
import * as rules from './shared/rules.js';
import { addDaysISO } from './shared/dates.js';
import { hasAgreed } from './shared/privacy.js';
import { VERSION } from './version.js';

// The demo: the public concept site, or the App Store review account in the live site and apps.
const reviewDemo = config.mode === 'api' && auth.reviewDemo();
const demo = config.mode !== 'api' || reviewDemo;
const listeners = new Set();
const EMPTY = { me: null, email: '', settings: {}, locations: [], congregations: [], users: [], bookings: [], notifications: [], bookingsFrom: '9999-12-31' };
const OFFLINE = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };

let backend = null;
let snap = EMPTY;
let usersById = new Map();
const photos = new Map(); // photos already fetched, by person and photo version
let congsByName = new Map();
let teams = new Map(); // "loc|date|slot" -> bookings
let historyFrom = null; // earliest booking date requested so far
let syncedAt = 0;
let reportedFor = ''; // the person this app's version was last reported for

const teamKey = (locId, date, slot) => `${locId}|${date}|${slot}`;

// The iOS app's pages come from capacitor://localhost, an origin API Gateway will not accept, so there
// the call goes through the phone's own HTTP stack (Capacitor's built-in CapacitorHttp) instead.
const nativeHttp = () => (window.Capacitor?.getPlatform?.() === 'ios' ? window.Capacitor.Plugins?.CapacitorHttp : null);

async function postJson(url, headers, args) {
  const http = nativeHttp();
  if (http) {
    const r = await http.request({ url, method: 'POST', headers, data: args });
    return { status: r.status, json: async () => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) };
  }
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(args) });
}

const apiBackend = {
  signedIn: () => auth.signedIn(),
  async call(action, args = {}) {
    try {
      // Refreshing the sign-in needs the network too: without it the person stays signed in.
      const authorization = await auth.token();
      if (!authorization) return { ok: false, error: 'Please sign in again.', signedOut: true };
      const res = await postJson(`${config.apiUrl}/${action}`, { Authorization: authorization, 'Content-Type': 'application/json' }, args);
      if (res.status === 401) {
        auth.signOut();
        return { ok: false, error: 'Please sign in again.', signedOut: true };
      }
      return await res.json();
    } catch {
      return OFFLINE;
    }
  },
  logout: () => auth.signOut(),
};

function adopt(s) {
  snap = s;
  usersById = new Map(s.users.map((u) => [u.id, u]));
  congsByName = new Map((s.congregations || []).map((c) => [c.name, c]));
  teams = new Map();
  for (const b of s.bookings) {
    const k = teamKey(b.locationId, b.date, b.slot);
    if (!teams.has(k)) teams.set(k, []);
    teams.get(k).push(b);
  }
  syncedAt = Date.now();
  listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
}

// Signed in, but not agreed to the privacy notice the server asks for. A server older than 1.8.1 asks for none.
const consentDue = () => !!snap.me && !!snap.noticeVersion && !hasAgreed(snap.me, snap.noticeVersion);

async function pull() {
  // Signed out there is nothing to show; the server gives nothing.
  if (!demo && !backend.signedIn()) {
    adopt(EMPTY);
    return { ok: true };
  }
  const r = await backend.call('sync', historyFrom ? { from: historyFrom } : {});
  if (r.ok) adopt(r);
  if (r.ok && r.me && !consentDue() && reportedFor !== r.me.id) {
    reportedFor = r.me.id;
    backend.call('reportClient', { platform: platform(), version: VERSION });
  }
  else if (r.signedOut) adopt(EMPTY);
  return r;
}

async function change(action, args) {
  const r = await backend.call(action, args);
  if (r.ok) await pull();
  else if (r.signedOut) adopt(EMPTY);
  return r;
}

// 'android' or 'ios' in the phone app, 'web' in a browser.
export const platform = () => window.Capacitor?.getPlatform?.() || 'web';

export const store = {
  demo,
  version: VERSION,
  devAuth: !demo && config.auth === 'dev',
  reviewDemo,
  // Leaves the review demo for the real sign-in page.
  endReviewDemo() {
    auth.endReviewDemo();
    location.hash = '#/login';
    location.reload();
  },

  async init() {
    backend = demo ? (await import('./demo-backend.js')).demoBackend : apiBackend;
    return pull();
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  sync: () => pull(),
  isStale: (ms = 60e3) => Date.now() - syncedAt > ms,

  // ---------- Session ----------
  signedIn: () => !!backend?.signedIn(),
  current: () => snap.me,
  email: () => snap.email || auth.email(),
  demoProfiles: () => backend.profiles(),
  async login(id) { // demo only
    backend.login(id);
    return pull();
  },
  startSignIn: (address) => auth.start(address),
  async confirmSignIn(code) {
    if (!(await auth.confirm(code))) return { ok: false, resent: true };
    if (auth.reviewDemo()) {
      // The review account: start again in the demo, at its profile picker.
      location.hash = '#/login';
      location.reload();
      return new Promise(() => {});
    }
    return pull();
  },
  // Set by push.js in the phone app: withdraws this phone's push token while still signed in.
  beforeLogout: null,
  async logout() {
    try { await this.beforeLogout?.(); } catch (e) { console.error(e); }
    backend.logout();
    historyFrom = null;
    reportedFor = '';
    return pull();
  },
  // False when signed in but the first load failed (e.g. offline).
  loaded: () => snap !== EMPTY,

  // ---------- Settings ----------
  get settings() { return { ...rules.DEFAULT_SETTINGS, ...snap.settings }; },
  updateSettings: (settings) => change('updateSettings', { settings }),

  // ---------- Locations ----------
  locations({ includeInactive = false } = {}) {
    return snap.locations.filter((l) => includeInactive || l.active !== false);
  },
  location(id) { return snap.locations.find((l) => l.id === id); },
  saveLocation: (location) => change('saveLocation', { location }),
  removeLocation: (locationId) => change('removeLocation', { locationId }),
  addClosure: (locationId, date, reason) => change('addClosure', { locationId, date, reason }),
  removeClosure: (locationId, date) => change('removeClosure', { locationId, date }),
  addEvent: (locationId, event) => change('addEvent', { locationId, ...event }),
  removeEvent: (locationId, date) => change('removeEvent', { locationId, date }),
  closureOn(locId, date) {
    return this.location(locId)?.closures?.find((c) => c.date === date) || null;
  },
  canVolunteerAt(user, locId) { return rules.canVolunteerAt(user, this.location(locId), this.settings, snap.locations); },
  locationsFor(user) { return this.locations().filter((l) => this.canVolunteerAt(user, l.id)); },

  // ---------- People ----------
  users() { return snap.users; },
  user(id) { return usersById.get(id); },
  saveUser: (user) => change('saveUser', { user }),
  removeUser: (userId) => change('removeUser', { userId }),
  setStatus: (userId, status) => change('setStatus', { userId, status }),
  consentDue,
  hasAgreed: (u) => hasAgreed(u, snap.noticeVersion),
  async giveConsent() {
    const r = await change('giveConsent', { agree: true, version: snap.noticeVersion });
    if (r.noticeChanged) await pull();
    return r;
  },
  // A person's photo as a data URL ('' when none), fetched once per version of the photo.
  async photo(u) {
    if (!u?.photoAt) return '';
    const key = `${u.id}|${u.photoAt}`;
    if (!photos.has(key)) {
      const r = await backend.call('getPhoto', { userId: u.id });
      if (!r.ok) return '';
      photos.set(key, r.photo || '');
    }
    return photos.get(key);
  },
  savePhoto: (userId, photo) => change('savePhoto', { userId, photo }),
  isManager: rules.isManager,
  roleLabel: rules.roleLabel,
  canManage: rules.canManage,
  servesAt: (u, locId) => rules.servesAt(u, locId, snap.locations),
  // The locations a person belongs to through their congregation (every one that lists it, all the same).
  congregationLocations(u) { return rules.locationIdsOf(u, snap.locations).map((id) => this.location(id)).filter(Boolean); },
  canSeeVolunteer(me, u) { return rules.canSeeVolunteer(me, u, snap.locations); },

  // ---------- Bookings ----------
  booking(id) { return snap.bookings.find((b) => b.id === id); },
  bookingsOn(locId, date) { return snap.bookings.filter((b) => b.locationId === locId && b.date === date); },
  shiftTeam(locId, date, slot) { return teams.get(teamKey(locId, date, slot)) || []; },
  bookingsForUser(userId) {
    return snap.bookings.filter((b) => b.userId === userId)
      .sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));
  },
  bookingsBetween(fromIso, toIso, locId) {
    return snap.bookings.filter((b) => b.date >= fromIso && b.date <= toIso && (!locId || b.locationId === locId));
  },
  // Team size for a location on a date (null when it has no shifts that day).
  needsOn(loc, date) { return rules.shiftNeeds(loc, date); },
  // The time slots a location has on a date (a weekday can have its own).
  slotsOn(loc, date) { return rules.slotsOn(loc, date); },
  // Every scheduled shift instance for a location between two dates (inclusive), with its team size.
  shiftsBetween(loc, fromIso, toIso) {
    const out = [];
    for (let date = fromIso; date <= toIso; date = addDaysISO(date, 1)) {
      const need = rules.shiftNeeds(loc, date);
      if (!need || this.closureOn(loc.id, date)) continue;
      for (const slot of rules.slotsOn(loc, date)) out.push({ locationId: loc.id, date, slot, ...need });
    }
    return out;
  },
  // Other people's bookings are loaded from the start of last month; older ones on request.
  hasBookingsFrom: (date) => snap.bookingsFrom <= date,
  async loadBookingsFrom(date) {
    if (snap.bookingsFrom <= date) return { ok: true };
    historyFrom = date;
    return pull();
  },
  book: (shift) => change('book', shift),
  cancel: (id, reason = '') => change('cancel', { id, reason }),
  confirmBooking: (id) => change('confirmBooking', { id }),
  saveTraining: (answers) => change('saveTraining', answers),
  declineBooking: (id, reason = '') => change('declineBooking', { id, reason }),
  addReport: (id, text, kind) => change('addReport', { id, text, kind }),
  savePlacements: (id, placements) => change('savePlacements', { id, placements }),

  // ---------- Congregations ----------
  // Sorted by circuit section. Coordinators also get each one's number and jwpub.org e-mail.
  congregations({ includeInactive = false } = {}) {
    return (snap.congregations || []).filter((c) => includeInactive || c.active !== false);
  },
  congregation: (name) => congsByName.get(name),
  // e.g. "South Maimpis - San Fernando City - PM-03"; a name not on the list is shown as it is.
  congregationLabel: (name, opts) => (congsByName.has(name) ? rules.congregationLabel(congsByName.get(name), opts) : name || ''),
  sections() { return [...new Set(this.congregations({ includeInactive: true }).map((c) => c.section))]; },
  saveCongregation: (congregation) => change('saveCongregation', { congregation }),
  removeCongregation: (congregationId) => change('removeCongregation', { congregationId }),
  // The locations a congregation is assigned to: none means its people belong to the open-to-all location.
  locationsOf(name) { return snap.locations.filter((l) => !l.openToAll && (l.congregations || []).includes(name)); },

  // ---------- Notifications ----------
  notifications() { return snap.notifications; },
  unreadCount() { return snap.notifications.filter((n) => !n.read).length; },
  async markAllRead() {
    if (this.unreadCount()) await change('markAllRead');
  },
  registerDevice: (token, platform) => backend.call('registerDevice', { token, platform }),
  unregisterDevice: (token) => backend.call('unregisterDevice', { token }),

  // ---------- Demo data ----------
  exportJSON: () => backend.exportJSON(),
  async importJSON(text) {
    backend.importJSON(text);
    return pull();
  },
  reset() {
    backend.reset();
    return this.logout();
  },
};
