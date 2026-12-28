// Every action the app can perform, written once against a storage interface (`repo`).
// The browser demo runs it over localStorage (memory-repo.js); the server runs it over DynamoDB.
// Each action takes ctx = { actor, email }: the signed-in person's record, or just their verified e-mail
// when they have no record yet. Permissions are checked here, never in the views.
import { addDaysISO, fmtDate, isValidDate, isValidSlot, slotLabel, slotParts, slotStartMs, toMinutes, todayManila, weekStartISO } from './dates.js';
import {
  DEFAULT_SETTINGS, REPORT_KINDS, REPORT_LABEL, ROLES, SERVING, STATUSES, bookingId, canManage, canSeeVolunteer, canVolunteerAt, checkBook, checkCancel,
  PREPARATION, PREPARATION_FIELDS, congregationId, homeLocationFor, isManager, locationIdsOf, reportsOf, shiftNeeds, shiftText, slotsOn, unansweredPreparation, validTitle,
} from './rules.js';
import { CONGREGATIONS } from './congregations.js';
import { NOTICE_VERSION, hasAgreed } from './privacy.js';

const fail = (error) => ({ ok: false, error });
const NOT_ALLOWED = 'You do not have permission to do that.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AVAIL = ['M', 'A', 'E', 'H', 'F', 'NA'];
const YES_NO = ['yes', 'no'];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'];
// Against spam: the most reports one volunteer can send on one duty. Enforced here only; the app does
// not show the number.
const MAX_REPORTS_PER_DUTY = 10;
const MAX_PLACEMENTS = 999;
// A photo arrives as a JPEG data URL, already shrunk by the app (js/views/photo.js) to well under this.
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const MAX_PHOTO_CHARS = 200_000;

// What each kind of editor may change on a person's record.
const PROFILE_FIELDS = ['firstName', 'middleInitial', 'lastName', 'mobile', 'congregation', 'gender', 'servingAs',
  'availability', 'weekendSat', 'weekendSun', 'birthdate', 'emailNotifications', ...PREPARATION_FIELDS];
const MANAGER_FIELDS = ['email', 'status', 's73ApprovedDate', 'notes', 'extraLocationIds'];
const ADMIN_FIELDS = ['role', 'title', 'locationIds'];

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v.slice(0, 30).map((x) => text(x, 80)).filter(Boolean) : []);
const int = (v, min, max, dflt) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : dflt);

function cleanField(k, v) {
  if (k === 'availability') return Object.fromEntries(WEEKDAYS.map((d) => [d, AVAIL.includes(v?.[d]) ? v[d] : 'NA']));
  if (k === 'servingAs') return SERVING.filter((s) => Array.isArray(v) && v.includes(s));
  if (k === 'locationIds' || k === 'extraLocationIds') return list(v);
  if (k === 'title') return text(v, 20);
  if (k === 'weekendSat' || k === 'weekendSun') return int(v, 0, 5, 0);
  if (k === 'emailNotifications') return v !== false;
  if (k.endsWith('Attended')) return YES_NO.includes(v) ? v : '';
  if (k === 'trainingDate' || k === 'orientationDate') {
    const d = text(v, 10);
    return isValidDate(d) && d >= '2000-01-01' && d <= todayManila(Date.now()) ? d : '';
  }
  if (k === 'email') return text(v).toLowerCase();
  if (k === 'middleInitial') return text(v, 1).toUpperCase();
  if (k === 'notes') return text(v, 1000);
  if (k === 'birthdate') {
    const d = text(v, 10);
    return isValidDate(d) && d >= '1900-01-01' && d <= todayManila(Date.now()) ? d : '';
  }
  return text(v);
}

const randomId = (prefix) => {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-${[...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12)}`;
};

// What other people may see of someone they share a shift with: first name and last initial only.
const publicCard = (u) => ({
  id: u.id, limited: true, role: 'volunteer', firstName: u.firstName || u.name,
  name: u.firstName && u.lastName ? `${u.firstName} ${u.lastName.charAt(0)}.` : u.name,
});
// A shift someone else put this person on, which they have not yet confirmed. Shifts people book
// themselves count as confirmed.
const awaitingConfirmation = (b) => !!b.createdBy && b.createdBy !== b.userId && !b.confirmedAt;
const CLIENT_PLATFORMS = ['android', 'ios', 'web'];
const staffCard = (u) => ({
  id: u.id, limited: true, role: u.role, title: u.title || '', status: u.status, name: u.name, firstName: u.firstName, lastName: u.lastName,
  locationIds: u.locationIds || [], homeLocationId: u.homeLocationId ?? null, congregation: '',
});
const selfView = (u) => {
  if (isManager(u)) return u;
  const { notes, ...rest } = u; // notes are for Location Keymen only
  return rest;
};
// What everyone may see of a congregation; the number and e-mail are for coordinators.
const publicCongregation = (c) => ({ id: c.id, name: c.name, city: c.city, section: c.section, active: c.active !== false });
const byCongregation = (a, b) => (a.section || '').localeCompare(b.section || '') || a.name.localeCompare(b.name);

// `push`, when given, delivers a message to phones: push(tokens, { body, link }) resolves to the tokens that
// no longer exist. `mail`, when given, sends an e-mail: mail({ to, subject, text, link, install }); with
// `install` its button leads to the app stores instead of a screen in the app. Without them (the
// demo) notifications are only shown inside the app.
// `owners` are the e-mail addresses of the only people who may delete a Coordinator.
// `deleteSignIn(email)` deletes the sign-in account of a person being deleted; the demo and tests have none.
export function createService(repo, { clock = () => Date.now(), push = null, mail = null, owners = [], deleteSignIn = null } = {}) {
  const ownerEmails = new Set(owners.map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const isOwner = (u) => !!u?.email && ownerEmails.has(u.email.toLowerCase());
  // A Coordinator (not an assistant or the CO), or an owner. Only an owner may delete them or change what
  // would get round that: role, title, status and e-mail.
  const isProtected = (u) => isOwner(u) || (u.role === 'admin' && !validTitle(u.role, u.title || ''));
  const lockedFor = (actor, u) => u.id !== actor.id && !isOwner(actor) && isProtected(u);
  const stamp = () => new Date(clock()).toISOString();
  const getSettings = async () => ({ ...DEFAULT_SETTINGS, ...((await repo.getSettings()) || {}) });
  // A message with a `subject` is also e-mailed, unless the person turned e-mails off in My Profile.
  // `welcome` is the text of the e-mail to someone who does not have the app yet; the app shows `message`.
  async function notify(userId, message, link = '', subject = '', welcome = '') {
    await repo.addNotification({ userId, text: message, link, createdAt: stamp() });
    // A mailbox or phone that cannot be reached must never fail the action that caused the message.
    if (mail && subject) {
      try {
        const user = await repo.getUser(userId);
        if (user?.email && user.emailNotifications !== false) await mail({ to: user.email, subject, text: welcome || message, link, install: !!welcome });
      } catch (e) {
        console.error('mail', e);
      }
    }
    if (!push) return;
    try {
      const devices = await repo.listDevices(userId);
      if (!devices.length) return;
      const gone = await push(devices.map((d) => d.token), { body: message, link });
      for (const token of gone || []) await repo.deleteDevice(userId, token);
    } catch (e) {
      console.error('push', e);
    }
  }
  async function remind(b, loc) {
    const confirm = awaitingConfirmation(b) ? ' Please confirm it in My Shifts.' : '';
    await notify(b.userId, `Reminder: you are scheduled at ${shiftText(loc, b.date, b.slot)}.${confirm}`, 'my-shifts',
      `Shift reminder: ${shiftText(loc, b.date, b.slot)}`);
    await repo.markReminded(b);
  }
  // Reads { training: { attended, date }, orientation: {...} } into record fields; questions left out are
  // not changed.
  function readPreparation(answers) {
    const fields = {};
    for (const { key, label } of PREPARATION) {
      const a = answers?.[key];
      if (!a?.attended) continue;
      if (!YES_NO.includes(a.attended)) return { error: `Please answer Yes or No for the ${label}.` };
      const date = a.attended === 'yes' ? cleanField(`${key}Date`, a.date) : '';
      if (a.attended === 'yes' && a.date && !date) return { error: `Enter a valid ${label} date, not in the future, or leave it empty.` };
      fields[`${key}Attended`] = a.attended;
      fields[`${key}Date`] = date;
    }
    return { fields };
  }
  // Tells the Location Keymen of each of the volunteer's congregation's locations which preparation the
  // volunteer has newly answered "No" to.
  async function tellNotAttended(rec, before) {
    const missing = PREPARATION.filter(({ key }) => rec[`${key}Attended`] === 'no' && before?.[`${key}Attended`] !== 'no');
    if (!missing.length) return;
    const mine = locationIdsOf(rec, await repo.listLocations());
    if (!mine.length) return;
    const what = missing.map((p) => `the ${p.label}`).join(' or ');
    const keymen = (await repo.listUsers())
      .filter((u) => u.role === 'keyman' && u.status === 'approved' && u.id !== rec.id && mine.some((id) => canManage(u, id)));
    for (const k of keymen) {
      await notify(k.id, `${rec.name} has not attended ${what} yet.`, `volunteers?training=${missing[0].key}-no`);
    }
  }
  // The congregation list. The first time it is read it is filled from the starting list, with the numbers
  // and e-mails stored before congregations had records of their own.
  async function listCongregations() {
    const stored = await repo.listCongregations();
    if (stored.length) return stored.sort(byCongregation);
    const contacts = (await repo.getCongregationContacts()) || {};
    const filled = CONGREGATIONS.map((c) => ({
      id: congregationId(c.name), name: c.name, city: c.city, section: c.section,
      number: contacts[c.name]?.number || '', email: contacts[c.name]?.email || '', active: true,
    }));
    for (const c of filled) await repo.putCongregation(c);
    return filled.sort(byCongregation);
  }
  // Where a person serves is worked out from their congregation each time it is needed (rules.locationIdsOf).
  // Apps older than 1.7.0 read one location from the record instead, homeLocationId: after a location's or
  // congregation's list changes, it is updated on everyone it changed for.
  async function rehome(locations) {
    for (const u of await repo.listUsers()) {
      if (!u.congregation) continue;
      const home = homeLocationFor(u.congregation, locations);
      if (home !== (u.homeLocationId ?? null)) await repo.putUser({ ...u, homeLocationId: home }, u.email || '');
    }
  }
  const managersOf = (users, locId) => users.filter((u) => u.role === 'admin' || canManage(u, locId));

  // The actor's own booking for a duty that has started, or the refusal to return.
  async function ownStartedDuty(actor, id) {
    if (!actor) return fail(NOT_ALLOWED);
    const booking = await repo.getBooking(String(id || ''));
    if (!booking) return fail('Booking not found.');
    if (booking.userId !== actor.id) return fail(NOT_ALLOWED);
    if (slotStartMs(booking.date, booking.slot) > clock()) return fail('You can write a report once the shift has started.');
    return booking;
  }

  // Removes a booking and tells whoever needs to know.
  async function dropBooking(b, actor, reason, { users, loc }, declined = false) {
    if (!(await repo.removeBooking(b))) return;
    const why = reason ? ` Reason: ${reason}` : '';
    if (b.userId === actor.id) {
      const me = users.find((u) => u.id === b.userId);
      const tell = new Set(managersOf(users, b.locationId).filter((u) => u.role === 'keyman').map((u) => u.id));
      if (b.createdBy && users.some((u) => u.id === b.createdBy)) tell.add(b.createdBy); // whoever assigned it
      tell.delete(actor.id);
      const [verb, title] = declined ? ['declined', 'Shift declined'] : ['cancelled', 'Shift cancelled'];
      for (const id of tell) {
        await notify(id, `${me?.name} ${verb} ${shiftText(loc, b.date, b.slot)}.${why}`, `schedule?loc=${loc.id}&week=${weekStartISO(b.date)}`,
          `${title}: ${shiftText(loc, b.date, b.slot)}`);
      }
    } else {
      await notify(b.userId, `${actor.name} removed you from ${shiftText(loc, b.date, b.slot)}.${why}`, 'my-shifts',
        `Removed from shift: ${shiftText(loc, b.date, b.slot)}`);
    }
  }

  // After a location's days or times change: coming shifts booked in a time that day no longer has move to
  // the new time that overlaps the old one most, and the volunteer is told and asked to confirm. A shift
  // with no such time, or whose new time is full, is cancelled and the volunteer told why.
  async function followTimes(loc, actor) {
    const now = clock();
    const [users, coming] = await Promise.all([repo.listUsers(), repo.listBookings(todayManila(now))]);
    const done = { moved: 0, cancelled: 0 };
    const overlap = (a, b) => {
      const [a1, a2] = slotParts(a).map(toMinutes);
      const [b1, b2] = slotParts(b).map(toMinutes);
      return Math.min(a2, b2) - Math.max(a1, b1);
    };
    for (const b of coming.sort((x, y) => x.id.localeCompare(y.id))) {
      if (b.locationId !== loc.id || slotStartMs(b.date, b.slot) <= now) continue;
      const need = shiftNeeds(loc, b.date);
      const slots = need ? slotsOn(loc, b.date) : [];
      if (slots.includes(b.slot)) continue;
      const target = slots.map((s) => [overlap(s, b.slot), s]).filter(([o]) => o > 0).sort((x, y) => y[0] - x[0] || x[1].localeCompare(y[1]))[0]?.[1];
      const self = b.userId === actor.id;
      let result = 'none';
      if (target) {
        const moved = { locationId: b.locationId, date: b.date, slot: target, userId: b.userId, createdBy: actor.id, createdAt: stamp() };
        moved.id = bookingId(moved);
        result = await repo.addBooking(moved, need.capacity);
      }
      if (result === 'ok' || result === 'duplicate') {
        // 'duplicate': two of their old shifts fall into the same new time, and they are on it already.
        await repo.removeBooking(b);
        if (result === 'ok') done.moved++;
        if (result === 'ok' && !self) {
          await notify(b.userId, `${actor.name} changed the times at ${loc.name}: your shift on ${fmtDate(b.date)} is now ${slotLabel(target)} (was ${slotLabel(b.slot)}). Please confirm it in My Shifts.`,
            'my-shifts', `Shift time changed: ${shiftText(loc, b.date, target)}`);
        }
      } else {
        const why = !need ? 'There are no longer shifts on this day' : target ? 'The times changed and the new time is full' : 'The times changed';
        await dropBooking(b, { ...actor, id: '' }, why, { users, loc });
        done.cancelled++;
      }
    }
    return done;
  }

  // Side effects of a status change, run after the record is saved.
  async function afterStatusChange(user, prev, actor) {
    if (user.status === prev) return;
    if (user.status === 'approved' && prev === undefined) {
      const added = `${actor ? actor.name : 'A coordinator'} added you to the SMPW Scheduler.`;
      await notify(user.id, `${added} Sign in with this e-mail address to see the schedule and your shifts.`, 'schedule',
        'You have been added to the SMPW Scheduler',
        `${added} Use the SMPW app to see the schedule and your shifts:\n\n`
        + '1. Tap "Get the SMPW app" below and install the app.\n'
        + '2. Open the app and sign in with this e-mail address.\n'
        + '3. Enter the code we send to this e-mail address.');
    } else if (user.status === 'approved') {
      await notify(user.id, `Your SMPW volunteer account has been approved${actor ? ` by ${actor.name}` : ''}.`, 'schedule',
        'Your SMPW account is approved');
    }
    if (user.status === 'inactive' || user.status === 'declined') {
      const now = clock();
      for (const b of await repo.listUserBookings(user.id)) {
        if (slotStartMs(b.date, b.slot) >= now) await repo.removeBooking(b);
      }
      if (user.status === 'declined') {
        await notify(user.id, 'Your account could not be approved at this time. Please speak with your Location Keyman.', 'dashboard',
          'Your SMPW account');
      }
    }
  }

  // `before` is the stored record: a congregation hidden from the list may be kept, but not newly chosen.
  function validatePerson(rec, congregations, before = null) {
    if (!rec.firstName || !rec.lastName) return 'Enter the first and last name.';
    if (rec.email && !EMAIL_RE.test(rec.email)) return 'E-mail address looks incorrect.';
    if (!rec.congregation && rec.role === 'volunteer') return 'Select the congregation.';
    const cong = rec.congregation && congregations.find((c) => c.name === rec.congregation);
    if (rec.congregation && !cong) return 'Choose the congregation from the list.';
    if (cong && cong.active === false && rec.congregation !== before?.congregation) return 'That congregation is hidden from the list. Choose another.';
    return null;
  }

  function finishPerson(rec, locations) {
    rec.name = `${rec.firstName} ${rec.lastName}`.trim();
    delete rec.middleName;
    // For apps older than 1.7.0 (see rehome).
    rec.homeLocationId = rec.congregation
      ? homeLocationFor(rec.congregation, locations)
      : (rec.role === 'keyman' ? rec.locationIds?.[0] ?? null : null);
    // Other locations added for this volunteer personally: only ones that exist, never one of the congregation's.
    const mine = locationIdsOf(rec, locations);
    const extra = [...new Set(rec.extraLocationIds || [])].filter((id) => !mine.includes(id) && locations.some((l) => l.id === id));
    if (extra.length && rec.role === 'volunteer') rec.extraLocationIds = extra;
    else delete rec.extraLocationIds;
  }

  // The person whose photo the actor may see: their own, or that of someone they manage.
  async function photoOwner(actor, userId) {
    if (!actor) return fail(NOT_ALLOWED);
    const id = String(userId || actor.id);
    if (id === actor.id) return actor;
    const [person, locations] = await Promise.all([repo.getUser(id), repo.listLocations()]);
    if (!person) return fail('Person not found.');
    if (!isManager(actor) || !canSeeVolunteer(actor, person, locations)) return fail(NOT_ALLOWED);
    return person;
  }

  async function storePerson(rec, existing, actor) {
    const r = await repo.putUser(rec, existing?.email || '');
    if (!r.ok) return fail('Another person already uses this e-mail address.');
    await afterStatusChange(rec, existing?.status, actor);
    return { ok: true, user: rec };
  }

  const actions = {
    // Everything the caller is allowed to see, in one response. `from` extends the booking history loaded.
    async sync({ actor, email }, { from } = {}) {
      const now = clock();
      const today = todayManila(now);
      const [settings, locations, congregations] = await Promise.all([getSettings(), repo.listLocations(), listCongregations()]);
      // A verified e-mail that nobody has added as a volunteer sees nothing: people do not sign themselves up.
      if (!actor) {
        return { ok: true, me: null, email: email || '', settings, users: [], bookings: [], notifications: [], congregations: [], bookingsFrom: today, locations: [] };
      }
      const start = isValidDate(from) ? from : `${addDaysISO(`${today.slice(0, 8)}01`, -1).slice(0, 8)}01`;
      // Recent and future bookings come from a strongly consistent read. The per-person listing may lag a
      // moment behind a change, so it is used only for history older than that window.
      const inWindow = await repo.listBookings(start);
      const older = (await repo.listUserBookings(actor.id)).filter((b) => b.date < start);
      for (const b of inWindow) {
        // Reminder for shifts today and tomorrow, created once per booking.
        if (b.userId !== actor.id || b.reminded || b.date < today || b.date > addDaysISO(today, 1) || slotStartMs(b.date, b.slot) < now) continue;
        const loc = locations.find((l) => l.id === b.locationId);
        if (!loc) continue;
        await remind(b, loc);
      }
      // Asked once in the notification list; the app also prompts at start until it is answered.
      if (unansweredPreparation(actor).length && !actor.trainingAskedAt) {
        await notify(actor.id, 'Have you attended the On-site Training and the SMPW Orientation? Please answer in My Profile, so we can schedule you if not.', 'profile');
        actor = { ...actor, trainingAskedAt: stamp() };
        await repo.putUser(actor, actor.email || '');
      }
      const [users, notifications] = await Promise.all([repo.listUsers(), repo.listNotifications(actor.id)]);
      // Everyone signed in gets the Location Keymen' names and mobile numbers, so they know whom to call.
      const withContacts = (l) => ({
        ...l,
        contacts: users.filter((u) => u.role === 'keyman' && u.status === 'approved' && (u.locationIds || []).includes(l.id))
          .map((u) => ({ name: u.name, mobile: u.mobile || '', ...(validTitle(u.role, u.title) ? { title: u.title } : {}) })),
      });
      const staff = isManager(actor);
      const visibleLocs = staff ? locations : locations.filter((l) => l.active !== false);
      const viewable = new Set(visibleLocs.filter((l) => staff || canVolunteerAt(actor, l, settings, locations)).map((l) => l.id));
      const byId = new Map();
      const known = new Set(locations.map((l) => l.id)); // shifts at a location that was removed are not shown
      for (const b of [...inWindow.filter((x) => viewable.has(x.locationId) || x.userId === actor.id), ...older]) {
        if (!known.has(b.locationId)) continue;
        const out = { id: b.id, locationId: b.locationId, date: b.date, slot: b.slot, userId: b.userId };
        if (awaitingConfirmation(b)) out.awaiting = true;
        // Reports and the placement count are read by their writer, the Location Keyman and coordinators.
        if (b.userId === actor.id || canManage(actor, b.locationId)) {
          const reports = reportsOf(b);
          if (reports.length) {
            out.reports = reports;
            // Apps older than 1.6.0 show one report per duty: they get the latest.
            const last = reports[reports.length - 1];
            Object.assign(out, { experience: last.text, experienceAt: last.at, experienceKind: last.kind });
          }
          if (Number.isInteger(b.placements)) out.placements = b.placements;
        }
        byId.set(b.id, out);
      }
      const bookings = [...byId.values()];
      const onShifts = new Set(bookings.map((b) => b.userId));
      const people = [];
      for (const u of users) {
        if (u.id === actor.id) people.push(selfView(u));
        else if (staff && canSeeVolunteer(actor, u, locations)) people.push(lockedFor(actor, u) ? { ...u, locked: true } : u);
        else if (staff && u.role !== 'volunteer') people.push(staffCard(u));
        else if (onShifts.has(u.id)) people.push(publicCard(u));
      }
      const readAt = actor.notifReadAt || '';
      return {
        // Each congregation's number and jwpub.org e-mail: for coordinators only.
        congregations: actor.role === 'admin' ? congregations : congregations.map(publicCongregation),
        ok: true, me: selfView(actor), email: actor.email || '', settings, locations: visibleLocs.map(withContacts),
        noticeVersion: NOTICE_VERSION, // apps from 1.8.1 ask for consent when `me` has not agreed to this one
        users: people, bookings, bookingsFrom: start,
        notifications: notifications.map((n) => ({ ...n, read: n.createdAt <= readAt })),
      };
    },

    async book({ actor }, { locationId, date, slot, userId } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (!isValidDate(date) || !isValidSlot(slot)) return fail('That shift does not exist.');
      const [settings, locations, user] = await Promise.all([getSettings(), repo.listLocations(), repo.getUser(String(userId || ''))]);
      if (!user) return fail('Volunteer not found.');
      const loc = locations.find((l) => l.id === locationId);
      const ws = weekStartISO(date);
      const week = await repo.listBookings(ws, addDaysISO(ws, 6));
      const err = checkBook({
        settings, actor, user, loc, date, slot, locations, now: clock(),
        team: week.filter((b) => b.locationId === locationId && b.date === date && b.slot === slot),
        userBookings: week.filter((b) => b.userId === user.id),
      });
      if (err) return fail(err);
      const booking = { locationId, date, slot, userId: user.id, createdBy: actor.id, createdAt: stamp() };
      booking.id = bookingId(booking);
      const result = await repo.addBooking(booking, shiftNeeds(loc, date).capacity);
      if (result === 'full') return fail('This shift is full.');
      if (result === 'duplicate') return fail(`${user.name} is already on this shift.`);
      if (actor.id !== user.id) {
        await notify(user.id, `${actor.name} assigned you to ${shiftText(loc, date, slot)}. Please confirm it in My Shifts.`, 'my-shifts',
          `New shift: ${shiftText(loc, date, slot)}`);
      }
      return { ok: true, booking };
    },

    async cancel({ actor }, { id, reason } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      const booking = await repo.getBooking(String(id || ''));
      if (!booking) return fail('Booking not found.');
      const [settings, loc, users] = await Promise.all([getSettings(), repo.getLocation(booking.locationId), repo.listUsers()]);
      const err = checkCancel({ settings, actor, booking, now: clock() });
      if (err) return fail(err);
      await dropBooking(booking, actor, text(reason), { users, loc });
      return { ok: true };
    },

    // The person put on a shift by someone else accepts it; whoever assigned it is told.
    async confirmBooking({ actor }, { id } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      const booking = await repo.getBooking(String(id || ''));
      if (!booking || booking.userId !== actor.id) return fail('Booking not found.');
      if (!awaitingConfirmation(booking)) return { ok: true };
      if (slotStartMs(booking.date, booking.slot) <= clock()) return fail('This shift has already started.');
      if (!(await repo.patchBooking(booking, { confirmedAt: stamp() }))) return fail('Booking not found.');
      const loc = await repo.getLocation(booking.locationId);
      if (loc && booking.createdBy) {
        await notify(booking.createdBy, `${actor.name} confirmed ${shiftText(loc, booking.date, booking.slot)}.`,
          `schedule?loc=${loc.id}&week=${weekStartISO(booking.date)}`);
      }
      return { ok: true };
    },

    // Or turns it down. Allowed until the shift starts, even inside the cancellation cut-off, because the
    // person never accepted it.
    async declineBooking({ actor }, { id, reason } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      const booking = await repo.getBooking(String(id || ''));
      if (!booking || booking.userId !== actor.id) return fail('Booking not found.');
      if (!awaitingConfirmation(booking)) return fail('You already confirmed this shift. Use Cancel instead.');
      if (slotStartMs(booking.date, booking.slot) <= clock()) return fail('This shift has already started.');
      const [loc, users] = await Promise.all([repo.getLocation(booking.locationId), repo.listUsers()]);
      await dropBooking(booking, actor, text(reason), { users, loc }, true);
      return { ok: true };
    },

    // A volunteer's report on a duty they served: a notable experience, an incident or a concern.
    // A duty can have several (up to MAX_REPORTS_PER_DUTY); each is kept as sent. An incident is also
    // sent to every coordinator.
    async addReport({ actor }, { id, text: input, kind: kindInput } = {}) {
      const booking = await ownStartedDuty(actor, id);
      if (booking.error) return booking;
      const body = text(input, 2000);
      if (!body) return fail('Write what happened first.');
      const kind = REPORT_KINDS.includes(kindInput) ? kindInput : 'experience';
      const reports = reportsOf(booking);
      // The same report sent twice (a double tap, or an older app saving its form again) is kept once.
      const last = reports[reports.length - 1];
      if (last && last.text === body && last.kind === kind) return { ok: true };
      if (reports.length >= MAX_REPORTS_PER_DUTY) return fail('You have sent the most reports allowed for one duty. Please tell your Location Keyman directly.');
      const saved = await repo.patchBooking(booking, { reports: [...reports, { kind, text: body, at: stamp() }] });
      if (!saved) return fail('Booking not found.');
      const [loc, users] = await Promise.all([repo.getLocation(booking.locationId), repo.listUsers()]);
      const tell = new Set(managersOf(users, booking.locationId)
        .filter((u) => u.status === 'approved' && (u.role === 'keyman' || kind === 'incident')).map((u) => u.id));
      tell.delete(actor.id);
      const what = { experience: 'shared an experience from', incident: 'reported an INCIDENT at', concern: 'raised a concern about' }[kind];
      for (const uid of tell) {
        await notify(uid, `${actor.name} ${what} ${shiftText(loc, booking.date, booking.slot)}.`,
          `schedule?loc=${booking.locationId}&week=${weekStartISO(booking.date)}`);
      }
      return { ok: true };
    },
    // The name apps older than 1.6.0 call. They held one report per duty and edited it; from them a
    // changed text is a further report.
    saveExperience(ctx, args) { return this.addReport(ctx, args); },

    // How many publications the volunteer placed on a duty they served. Summed per location in Reports.
    async savePlacements({ actor }, { id, placements } = {}) {
      const booking = await ownStartedDuty(actor, id);
      if (booking.error) return booking;
      const n = placements === '' || placements == null ? NaN : Number(placements);
      if (!Number.isInteger(n) || n < 0 || n > MAX_PLACEMENTS) return fail(`Enter the total placements as a number from 0 to ${MAX_PLACEMENTS}.`);
      if (!(await repo.patchBooking(booking, { placements: n }))) return fail('Booking not found.');
      return { ok: true };
    },

    // A person's photo (passport-size or ID photo). The app shrinks it to a small JPEG before sending; it
    // is stored apart from the person's record, so the list of people stays light, and fetched one at a
    // time. Only the person can add, change or remove it; whoever manages them can see it.
    async savePhoto({ actor }, { userId, photo } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (userId && String(userId) !== actor.id) return fail('Only the volunteer can change their photo.');
      const person = actor;
      const data = String(photo || '');
      if (data && (!PHOTO_RE.test(data) || data.length > MAX_PHOTO_CHARS)) return fail('That photo could not be used. Please choose another picture.');
      if (data) await repo.putPhoto(person.id, data);
      else await repo.deletePhoto(person.id);
      // `photoAt` tells the apps that there is a photo, and when it last changed.
      await repo.putUser({ ...person, photoAt: data ? stamp() : '' }, person.email || '');
      return { ok: true };
    },
    // Read by the same people who may read the rest of the person's details.
    async getPhoto({ actor }, { userId } = {}) {
      const person = await photoOwner(actor, userId);
      if (person.error) return person;
      return { ok: true, photo: (person.photoAt && await repo.getPhoto(person.id)) || '' };
    },

    // Create or edit a person. Which fields are honoured depends on who is asking.
    async saveUser({ actor }, { user: input } = {}) {
      if (!actor || !input) return fail(NOT_ALLOWED);
      const [locations, congregations] = await Promise.all([repo.listLocations(), listCongregations()]);
      const existing = input.id ? await repo.getUser(String(input.id)) : null;
      if (input.id && !existing) return fail('Person not found.');
      const self = existing?.id === actor.id;
      const admin = actor.role === 'admin';
      const manages = admin || (isManager(actor) && !self && (!existing || existing.role === 'volunteer'));
      if (existing ? !self && !(manages && canSeeVolunteer(actor, existing, locations)) : !isManager(actor)) return fail(NOT_ALLOWED);

      const rec = existing ? { ...existing } : {
        id: randomId('u'), role: 'volunteer', status: 'approved', locationIds: [], source: 'keyman', createdAt: stamp(),
      };
      const allowed = [...PROFILE_FIELDS, ...(manages ? MANAGER_FIELDS : []), ...(admin ? ADMIN_FIELDS : [])];
      for (const k of allowed) {
        if (!(k in input)) continue;
        const v = cleanField(k, input[k]);
        if (k === 'status' && (!STATUSES.includes(v) || self)) continue;
        if ((k === 'role' || k === 'title') && self) continue; // nobody changes their own role, title or status
        if (k === 'role' && !ROLES.includes(v)) continue;
        rec[k] = v;
      }
      rec.title = validTitle(rec.role, rec.title || '');
      if (rec.locationIds?.length) rec.locationIds = rec.locationIds.filter((id) => locations.some((l) => l.id === id));
      for (const { key } of PREPARATION) if (rec[`${key}Attended`] !== 'yes') rec[`${key}Date`] = '';
      const err = validatePerson(rec, congregations, existing);
      if (err) return fail(err);
      finishPerson(rec, locations);
      if (existing && lockedFor(actor, existing) && (rec.role !== existing.role || rec.status !== existing.status
        || rec.title !== validTitle(existing.role, existing.title || '') || (rec.email || '') !== (existing.email || ''))) {
        return fail('Only the app owners can change a Coordinator\u2019s role, status or e-mail.');
      }
      // Nobody else may give a record an owner's address.
      if (!isOwner(actor) && isOwner(rec) && rec.email !== existing?.email) return fail('That e-mail address is reserved.');
      if (!admin && !self && !canSeeVolunteer(actor, rec, locations)) {
        return fail('That congregation belongs to a location you do not look after. Ask its Location Keyman or a coordinator.');
      }
      if (rec.status === 'approved' && existing?.status !== 'approved') {
        rec.approvedBy = actor.name;
        rec.approvedAt = stamp();
      }
      return storePerson(rec, existing, actor);
    },

    async setStatus({ actor }, { userId, status } = {}) {
      if (!isManager(actor) || !STATUSES.includes(status)) return fail(NOT_ALLOWED);
      const [locations, existing] = await Promise.all([repo.listLocations(), repo.getUser(String(userId || ''))]);
      if (!existing) return fail('Person not found.');
      const allowed = existing.id !== actor.id && canSeeVolunteer(actor, existing, locations) &&
        (actor.role === 'admin' || existing.role === 'volunteer');
      if (!allowed) return fail(NOT_ALLOWED);
      if (lockedFor(actor, existing)) return fail('Only the app owners can change a Coordinator\u2019s status.');
      const rec = { ...existing, status };
      if (status === 'approved' && existing.status !== 'approved') {
        rec.approvedBy = actor.name;
        rec.approvedAt = stamp();
      }
      return storePerson(rec, existing, actor);
    },

    async removeUser({ actor }, { userId } = {}) {
      if (actor?.role !== 'admin' || userId === actor.id) return fail(NOT_ALLOWED);
      const user = await repo.getUser(String(userId || ''));
      if (!user) return fail('Person not found.');
      if (lockedFor(actor, user)) return fail('Only the app owners can delete a Coordinator.');
      // The sign-in account goes first and the person's record last, so whatever fails, the person is still on
      // the list and can be deleted again. Both steps may be repeated.
      if (deleteSignIn && user.email) {
        try {
          await deleteSignIn(user.email);
        } catch (e) {
          console.error('removeUser: sign-in account not deleted', e?.name, e?.message);
          return fail(`Nothing was deleted: the sign-in account of ${user.name} could not be removed. Please try again later.`);
        }
      }
      try {
        for (const b of await repo.listUserBookings(user.id)) await repo.removeBooking(b);
        await repo.deleteNotifications(user.id);
        for (const d of await repo.listDevices(user.id)) await repo.deleteDevice(user.id, d.token);
        await repo.deletePhoto(user.id);
        await repo.deleteUser(user);
      } catch (e) {
        console.error('removeUser: details not all deleted', e?.name, e?.message);
        return fail(`Not everything was deleted: some details of ${user.name} are still stored. Please delete them again.`);
      }
      return { ok: true };
    },

    async saveLocation({ actor }, { location: input } = {}) {
      if (!actor || !input) return fail(NOT_ALLOWED);
      const existing = input.id ? await repo.getLocation(String(input.id)) : null;
      if (input.id && !existing) return fail('Location not found.');
      const admin = actor.role === 'admin';
      if (!admin && !(existing && canManage(actor, existing.id))) return fail(NOT_ALLOWED);
      const known = new Set((await listCongregations()).map((c) => c.name));
      const slots = [...new Set(list(input.slots))].sort();
      const rec = {
        ...(existing || { id: randomId('loc'), closures: [], active: true }),
        name: text(input.name), address: text(input.address), notes: text(input.notes),
        days: [...new Set((Array.isArray(input.days) ? input.days : []).map(Number).filter((d) => d >= 0 && d <= 6))],
        slots, capacity: int(input.capacity, 1, 10, 1), minPerShift: int(input.minPerShift, 1, 10, 1),
        carts: int(input.carts, 0, 99, 0), // how many carts the location has; 0 when not recorded
        keyPersons: list(input.keyPersons), congregations: [...new Set((Array.isArray(input.congregations) ? input.congregations : []).filter((c) => known.has(c)))], openToAll: !!input.openToAll,
        special: !!input.special,
      };
      // A weekday with shifts can have its own time slots; a day that matches the usual ones is not stored.
      if (input.daySlots && typeof input.daySlots === 'object') {
        rec.daySlots = {};
        for (const d of rec.days) {
          const own = [...new Set(list(input.daySlots[d]))].sort();
          if (own.length && own.join() !== slots.join()) rec.daySlots[d] = own;
        }
      }
      rec.events = existing?.events || [];
      if (admin && 'active' in input) rec.active = !!input.active;
      if (!rec.name) return fail('Enter a name.');
      if (!slots.length) return fail('Add at least one time slot.');
      const bad = [...slots, ...Object.values(rec.daySlots || {}).flat()].filter((s) => !isValidSlot(s));
      if (bad.length) return fail(`Invalid time slot: ${bad.join(', ')}. Use e.g. 07:00-09:00.`);
      if (rec.minPerShift > rec.capacity) return fail('Minimum cannot be more than the maximum.');
      await repo.putLocation(rec);
      // For apps older than 1.7.0: the one location they know for the people of the congregations just ticked or unticked.
      const locations = await repo.listLocations();
      await rehome(locations);
      return { ok: true, location: rec, ...(await followTimes(rec, actor)) };
    },

    // Coordinators add and edit congregations. `locationIds` (when given) are the locations it is assigned
    // to, all the same; with none, its people belong to the open-to-all location. Apps older than 1.7.0 send
    // one `locationId` instead ('' for none). Renaming moves everyone with it.
    async saveCongregation({ actor }, { congregation: input } = {}) {
      if (actor?.role !== 'admin' || !input) return fail(NOT_ALLOWED);
      const congregations = await listCongregations();
      const existing = input.id ? congregations.find((c) => c.id === input.id) : null;
      if (input.id && !existing) return fail('Congregation not found.');
      const rec = {
        ...(existing || { id: randomId('cong') }),
        name: text(input.name, 120), city: text(input.city, 80), section: text(input.section, 20).toUpperCase(),
        number: text(input.number, 20), email: text(input.email).toLowerCase(), active: input.active !== false,
      };
      if (!rec.name) return fail('Enter the congregation name.');
      if (rec.email && !EMAIL_RE.test(rec.email)) return fail('E-mail address looks incorrect.');
      if (congregations.some((c) => c.id !== rec.id && c.name.toLowerCase() === rec.name.toLowerCase())) {
        return fail('A congregation with this name already exists.');
      }
      let locations = await repo.listLocations();
      const assigned = Array.isArray(input.locationIds) ? [...new Set(input.locationIds.map(String))]
        : 'locationId' in input ? [String(input.locationId || '')].filter(Boolean) : null;
      if (assigned?.some((id) => !locations.some((l) => l.id === id))) return fail('Location not found.');
      await repo.putCongregation(rec);
      const oldName = existing?.name;
      if (oldName && oldName !== rec.name) {
        for (const u of await repo.listUsers()) {
          if (u.congregation === oldName) await repo.putUser({ ...u, congregation: rec.name }, u.email || '');
        }
      }
      locations = locations.map((l) => {
        let list = (l.congregations || []).map((c) => (c === oldName ? rec.name : c));
        if (assigned) list = list.filter((c) => c !== rec.name).concat(assigned.includes(l.id) ? [rec.name] : []);
        return { ...l, congregations: list, changed: list.join('\n') !== (l.congregations || []).join('\n') };
      });
      for (const { changed, ...l } of locations) if (changed) await repo.putLocation(l);
      await rehome(locations);
      return { ok: true, congregation: rec };
    },

    // A congregation people still belong to is not removed: they are moved first, or it is hidden from the list.
    async removeCongregation({ actor }, { congregationId: id } = {}) {
      if (actor?.role !== 'admin') return fail(NOT_ALLOWED);
      const cong = (await listCongregations()).find((c) => c.id === id);
      if (!cong) return fail('Congregation not found.');
      const members = (await repo.listUsers()).filter((u) => u.congregation === cong.name).length;
      if (members) {
        return fail(`${members} ${members === 1 ? 'person belongs' : 'people belong'} to ${cong.name}. Move them to another congregation first, or untick "Shown in the congregation list" to hide it.`);
      }
      for (const l of await repo.listLocations()) {
        if ((l.congregations || []).includes(cong.name)) await repo.putLocation({ ...l, congregations: l.congregations.filter((c) => c !== cong.name) });
      }
      await repo.deleteCongregation(cong.id);
      return { ok: true };
    },

    // Removing a location cancels its coming shifts, tells the volunteers, and unties its people.
    // A coordinator who only wants to pause a location makes it inactive instead.
    async removeLocation({ actor }, { locationId } = {}) {
      if (actor?.role !== 'admin') return fail(NOT_ALLOWED);
      const loc = await repo.getLocation(String(locationId || ''));
      if (!loc) return fail('Location not found.');
      const [users, bookings] = await Promise.all([repo.listUsers(), repo.listBookings('0000-01-01')]);
      const now = clock();
      for (const b of bookings) {
        if (b.locationId !== loc.id || slotStartMs(b.date, b.slot) <= now) continue;
        await dropBooking(b, { ...actor, id: '' }, 'Location removed', { users, loc });
      }
      await repo.deleteLocation(loc.id);
      const locations = await repo.listLocations();
      for (const u of users) {
        if (u.homeLocationId !== loc.id && !(u.locationIds || []).includes(loc.id) && !(u.extraLocationIds || []).includes(loc.id)) continue;
        const rec = { ...u, locationIds: (u.locationIds || []).filter((id) => id !== loc.id) };
        finishPerson(rec, locations);
        await repo.putUser(rec, u.email || '');
      }
      return { ok: true };
    },

    // A special event's dates. Each date has its own team size; adding a date again changes it.
    async addEvent({ actor }, { locationId, date, capacity, minPerShift } = {}) {
      const loc = await repo.getLocation(String(locationId || ''));
      if (!loc || !canManage(actor, loc.id)) return fail(NOT_ALLOWED);
      if (!loc.special) return fail('Only a special event location has event dates.');
      if (!isValidDate(date)) return fail('Choose a date.');
      const cap = int(capacity, 1, 300, 0);
      if (!cap) return fail('Enter how many volunteers are needed.');
      const event = { date, capacity: cap, minPerShift: Math.min(int(minPerShift, 1, 300, 1), cap) };
      loc.events = [...(loc.events || []).filter((e) => e.date !== date), event].sort((a, b) => a.date.localeCompare(b.date));
      await repo.putLocation(loc);
      return { ok: true };
    },

    // Taking a date off a special event cancels its bookings and tells the volunteers.
    async removeEvent({ actor }, { locationId, date } = {}) {
      const loc = await repo.getLocation(String(locationId || ''));
      if (!loc || !canManage(actor, loc.id)) return fail(NOT_ALLOWED);
      if (!(loc.events || []).some((e) => e.date === date)) return { ok: true };
      const [users, onDay] = await Promise.all([repo.listUsers(), repo.listBookings(date, date)]);
      const now = clock();
      for (const b of onDay) {
        if (b.locationId !== loc.id || slotStartMs(b.date, b.slot) <= now) continue;
        await dropBooking(b, { ...actor, id: '' }, 'Event date removed', { users, loc });
      }
      loc.events = loc.events.filter((e) => e.date !== date);
      await repo.putLocation(loc);
      return { ok: true };
    },

    // Closing a day cancels its bookings and tells the volunteers.
    async addClosure({ actor }, { locationId, date, reason } = {}) {
      const loc = await repo.getLocation(String(locationId || ''));
      if (!loc || !canManage(actor, loc.id)) return fail(NOT_ALLOWED);
      const why = text(reason);
      if (!isValidDate(date) || !why) return fail('Choose a date and give a reason.');
      const [users, onDay] = await Promise.all([repo.listUsers(), repo.listBookings(date, date)]);
      const now = clock();
      for (const b of onDay) {
        if (b.locationId !== loc.id || slotStartMs(b.date, b.slot) <= now) continue;
        // Reported to the volunteer as removed by the Location Keyman, including when it is their own booking.
        await dropBooking(b, { ...actor, id: '' }, `Location closed – ${why}`, { users, loc });
      }
      loc.closures = [...(loc.closures || []).filter((c) => c.date !== date), { date, reason: why }]
        .sort((a, b) => a.date.localeCompare(b.date));
      await repo.putLocation(loc);
      return { ok: true };
    },

    async removeClosure({ actor }, { locationId, date } = {}) {
      const loc = await repo.getLocation(String(locationId || ''));
      if (!loc || !canManage(actor, loc.id)) return fail(NOT_ALLOWED);
      loc.closures = (loc.closures || []).filter((c) => c.date !== date);
      await repo.putLocation(loc);
      return { ok: true };
    },

    async updateSettings({ actor }, { settings: input } = {}) {
      if (actor?.role !== 'admin' || !input) return fail(NOT_ALLOWED);
      const current = await getSettings();
      await repo.putSettings({
        selfBooking: 'selfBooking' in input ? !!input.selfBooking : current.selfBooking,
        allowAnyLocation: 'allowAnyLocation' in input ? !!input.allowAnyLocation : current.allowAnyLocation,
        maxShiftsPerWeek: int(input.maxShiftsPerWeek, 0, 21, current.maxShiftsPerWeek),
        bookingWindowDays: int(input.bookingWindowDays, 1, 365, current.bookingWindowDays),
        cancelCutoffHours: int(input.cancelCutoffHours, 0, 168, current.cancelCutoffHours),
      });
      return { ok: true };
    },

    async markAllRead({ actor }) {
      if (!actor) return fail(NOT_ALLOWED);
      await repo.putUser({ ...actor, notifReadAt: stamp() }, actor.email || '');
      return { ok: true };
    },

    // Answers to the preparation questions (On-site Training, SMPW Orientation), e.g. from the prompt.
    // A "No" is passed on to the Location Keymen, who schedule the volunteer separately.
    async saveTraining({ actor }, answers = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      const read = readPreparation(answers);
      if (read.error) return fail(read.error);
      if (!Object.keys(read.fields).length) return fail('Please answer Yes or No.');
      const rec = { ...actor, ...read.fields, trainingAnsweredAt: stamp() };
      await repo.putUser(rec, actor.email || '');
      await tellNotAttended(rec, actor);
      return { ok: true };
    },

    // Consent to the privacy notice, given on the consent screen. Always for the caller, never for someone
    // else; the date and the version come from here. `version` is the one the screen was shown for.
    async giveConsent({ actor }, { agree, version, userId } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (userId && String(userId) !== actor.id) return fail('Nobody can agree for someone else.');
      if (agree !== true) return fail('Tick the box to agree.');
      if (version !== NOTICE_VERSION) return { ...fail('The privacy notice has changed. Please read it again.'), noticeChanged: true };
      if (!hasAgreed(actor)) await repo.putUser({ ...actor, consentAt: stamp(), consentVersion: NOTICE_VERSION }, actor.email || '');
      return { ok: true };
    },

    // The app reports which app and version this person uses, once per start; staff see it on Volunteers.
    async reportClient({ actor }, { platform, version } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (!CLIENT_PLATFORMS.includes(platform)) return fail('Invalid app.');
      const lastClient = { platform, version: text(version, 20), at: stamp() };
      const prev = actor.lastClient;
      // Skip the write when nothing changed within the hour.
      if (prev?.platform === platform && prev?.version === lastClient.version && Date.parse(prev.at) > clock() - 3600e3) return { ok: true };
      await repo.putUser({ ...actor, lastClient }, actor.email || '');
      return { ok: true };
    },

    // The phone app reports its push token after sign-in, and withdraws it at sign-out.
    async registerDevice({ actor }, { token, platform } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (typeof token !== 'string' || token.length < 20 || token.length > 4096 || !['android', 'ios'].includes(platform)) {
        return fail('Invalid device.');
      }
      await repo.putDevice({ userId: actor.id, token, platform, updatedAt: stamp() });
      return { ok: true };
    },
    async unregisterDevice({ actor }, { token } = {}) {
      if (!actor) return fail(NOT_ALLOWED);
      if (typeof token === 'string' && token) await repo.deleteDevice(actor.id, token);
      return { ok: true };
    },

    // Not an API action: run on a schedule. Reminds everyone with a shift today or tomorrow that has not
    // started, once per booking (the same mark `sync` uses, so nobody is reminded twice).
    async sendReminders() {
      const now = clock();
      const today = todayManila(now);
      const locations = await repo.listLocations();
      let sent = 0;
      for (const b of await repo.listBookings(today, addDaysISO(today, 1))) {
        if (b.reminded || slotStartMs(b.date, b.slot) < now) continue;
        const loc = locations.find((l) => l.id === b.locationId);
        if (!loc) continue;
        await remind(b, loc);
        sent++;
      }
      return { ok: true, sent };
    },
  };
  return actions;
}
