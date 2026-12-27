import {
  html, toISO, addDays, startOfWeek, fmtDate, slotLabel, slotStart, todayISO, fromISO,
} from '../utils.js';
import { store } from '../store.js';
import { refresh } from '../router.js';
import { openShift, availableFor } from './shift.js';
import { needsAvailability } from './forms.js';
import { needsTrainingAnswer, openTrainingPrompt } from './training.js';
import { PREPARATION, REPORT_LABEL } from '../shared/rules.js';

const kpi = (label, value, sub = '', tone = '') => html`
  <div class="kpi ${tone}"><div class="kpi-value">${value}</div><div class="kpi-label">${label}</div>${sub ? html`<div class="kpi-sub">${sub}</div>` : ''}</div>`;

function shiftRow(b, { showLoc = true } = {}) {
  const loc = store.location(b.locationId);
  return html`
    <li class="shift-row" data-open="${b.locationId}|${b.date}|${b.slot}">
      <div class="date-badge"><span>${fmtDate(b.date, { month: 'short' })}</span><strong>${fromISO(b.date).getDate()}</strong></div>
      <div class="grow">
        <strong>${fmtDate(b.date, { weekday: 'long' })} · ${slotLabel(b.slot)}</strong>${b.awaiting ? html` <span class="tag tag-awaiting">Please confirm</span>` : ''}
        ${showLoc ? html`<small>${loc?.name}</small>` : ''}
      </div>
      <span class="chev">›</span>
    </li>`;
}

// "A", "A or B", "A, B or C".
const listed = (names, last) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}` : names[0] || '');

function volunteerDashboard(me) {
  const now = new Date();
  // The locations of the volunteer's congregation: one or several, all the same.
  const mine = store.congregationLocations(me);
  const names = mine.map((l) => l.name);
  const upcoming = store.bookingsForUser(me.id).filter((b) => slotStart(b.date, b.slot) > now);
  const monthStart = todayISO().slice(0, 8) + '01';
  const monthDone = store.bookingsForUser(me.id).filter((b) => b.date >= monthStart && slotStart(b.date, b.slot) <= now);

  // Open shifts in the next 14 days where the volunteer is available and has no clash.
  const open = [];
  const max = store.settings.maxShiftsPerWeek;
  const weekFull = (date) => {
    if (!max) return false;
    const ws = toISO(startOfWeek(fromISO(date)));
    const we = toISO(addDays(startOfWeek(fromISO(date)), 6));
    return store.bookingsForUser(me.id).filter((b) => b.date >= ws && b.date <= we).length >= max;
  };
  const selfBooking = store.settings.selfBooking;
  if (me.status === 'approved' && selfBooking) {
    const from = todayISO();
    const to = toISO(addDays(new Date(), 14));
    for (const loc of store.locationsFor(me)) {
      for (const s of store.shiftsBetween(loc, from, to)) {
        if (slotStart(s.date, s.slot) <= now) continue;
        const team = store.shiftTeam(loc.id, s.date, s.slot);
        if (team.length >= s.capacity || team.some((b) => b.userId === me.id)) continue;
        if (upcoming.some((b) => b.date === s.date && b.slot === s.slot)) continue;
        if (weekFull(s.date)) continue;
        open.push({ ...s, need: s.minPerShift - team.length, avail: availableFor(me, s.date, s.slot), loc });
      }
    }
    open.sort((a, b) => (b.avail - a.avail) || (b.need - a.need) || (a.date + a.slot).localeCompare(b.date + b.slot));
  }

  const statusCard = me.status === 'pending' ? html`
    <div class="card status-card">
      <h2>Your account is awaiting approval</h2>
      <p>A Location Keyman for <strong>${listed(names, 'or') || 'your area'}</strong> will confirm that your S-73 application has been approved by your elders and circuit overseer.
      You will get a notification when your account is approved.</p>
      <p class="muted small">Meanwhile you can look at the schedule.</p>
    </div>` : me.status !== 'approved' ? html`
    <div class="card status-card"><h2>Your account is ${me.status}</h2><p>Please speak with your Location Keyman.</p></div>` : '';

  // Each location's Location Keymen, with the location under the name when there are several locations.
  const contacts = mine.flatMap((l) => (l.contacts?.length ? l.contacts : (l.keyPersons || []).map((name) => ({ name, mobile: '' })))
    .map((c) => ({ ...c, at: mine.length > 1 ? l.name : '' })));
  const notYet = PREPARATION.filter(({ key }) => me[`${key}Attended`] === 'no').map((p) => `the ${p.label}`);
  const trainingCard = needsTrainingAnswer(me) ? html`
    <div class="card status-card info training-card">
      <h2>Have you attended the On-site Training and the SMPW Orientation?</h2>
      <p>Please tell us, so your Location Keyman can schedule you if you have not attended yet.</p>
      <button class="btn btn-primary" data-training>Answer now</button>
    </div>` : notYet.length ? html`
    <div class="card status-card info">
      <h2>Your SMPW preparation</h2>
      <p>You have not attended ${notYet.join(' or ')} yet. Your Location Keyman will schedule you. Attended already? Update it in <a href="#/profile">My Profile</a>.</p>
    </div>` : '';
  const detailsCard = needsAvailability(me) ? html`
    <div class="card status-card info">
      <h2>Add your availability</h2>
      <p>Tell your Location Keyman which days and times you can serve, so they can schedule you on shifts that suit you.</p>
      <a class="btn btn-primary" href="#/profile">Complete my profile</a>
    </div>` : '';

  return html`
    ${statusCard}
    ${trainingCard}
    ${detailsCard}
    <div class="kpis">
      ${kpi('Upcoming shifts', upcoming.length)}
      ${kpi('Shifts this month', monthDone.length)}
    </div>
    <div class="grid-2 align-start">
      <section class="card">
        <div class="card-head"><h2>My next shifts</h2><a href="#/my-shifts">All</a></div>
        ${upcoming.length ? html`<ul class="shift-list">${upcoming.slice(0, 5).map((b) => shiftRow(b))}</ul>`
          : html`<p class="muted">You have no upcoming shifts.</p>`}
      </section>
      ${selfBooking ? '' : html`<section class="card">
        <div class="card-head"><h2>Your Location Keyman</h2><a href="#/directory">Directory</a></div>
        <p class="muted">Shifts at ${listed(names, 'and') || 'your location'} are arranged by ${mine.length > 1 ? 'each location\u2019s' : 'your'} Location Keyman. Contact them to be scheduled or to change a shift.</p>
        <ul class="simple-list">
          ${contacts.map((c) => html`<li><span class="grow"><strong>${c.name}</strong>${c.at ? html`<small>${c.at}</small>` : ''}</span>
            ${c.mobile ? html`<a href="tel:${c.mobile.replace(/\s/g, '')}">${c.mobile}</a>` : ''}</li>`)}
        </ul>
      </section>`}
      ${!selfBooking ? '' : html`<section class="card">
        <div class="card-head"><h2>Shifts that need you</h2><a href="#/schedule">Schedule</a></div>
        ${me.status !== 'approved' ? html`<p class="muted">Available once your account is approved.</p>` : open.length ? html`
          <ul class="shift-list">
            ${open.slice(0, 6).map((s) => html`
              <li class="shift-row" data-open="${s.loc.id}|${s.date}|${s.slot}">
                <div class="date-badge"><span>${fmtDate(s.date, { month: 'short' })}</span><strong>${fromISO(s.date).getDate()}</strong></div>
                <div class="grow"><strong>${fmtDate(s.date, { weekday: 'long' })} · ${slotLabel(s.slot)}</strong>
                  <small>${s.loc.name}${s.avail ? ' · matches your availability' : ''}</small></div>
                ${s.need > 0 ? html`<span class="pill pill-low">needs ${s.need}</span>` : ''}
              </li>`)}
          </ul>` : html`<p class="muted">All shifts in the next two weeks are full. Thank you!</p>`}
      </section>`}
    </div>`;
}

function managerDashboard(me) {
  const now = new Date();
  const locs = me.role === 'admin' ? store.locations() : store.locations().filter((l) => me.locationIds?.includes(l.id));
  const ws = toISO(startOfWeek(now));
  const we = toISO(addDays(startOfWeek(now), 6));
  const t = todayISO();
  const next7 = toISO(addDays(now, 7));

  let shifts = 0; let staffed = 0;
  const understaffed = [];
  const today = [];
  for (const loc of locs) {
    for (const s of store.shiftsBetween(loc, ws, we)) {
      shifts++;
      if (store.shiftTeam(loc.id, s.date, s.slot).length >= s.minPerShift) staffed++;
    }
    for (const s of store.shiftsBetween(loc, t, next7)) {
      if (slotStart(s.date, s.slot) <= now) continue;
      const n = store.shiftTeam(loc.id, s.date, s.slot).length;
      if (n < s.minPerShift) understaffed.push({ ...s, loc, n });
    }
    for (const slot of store.slotsOn(loc, t)) {
      const team = store.shiftTeam(loc.id, t, slot);
      if (team.length) today.push({ loc, slot, team, need: store.needsOn(loc, t) || loc });
    }
  }
  const visible = store.users().filter((u) => u.role === 'volunteer' && store.canSeeVolunteer(me, u));
  const active = visible.filter((u) => u.status === 'approved');
  const coverage = shifts ? Math.round((staffed / shifts) * 100) : 0;
  const locIds = new Set(locs.map((l) => l.id));
  const awaiting = store.bookingsBetween(t, next7)
    .filter((b) => b.awaiting && locIds.has(b.locationId) && slotStart(b.date, b.slot) > now).length;

  // Daily reports: the duties of the last seven days that have a report or a placement count, newest first.
  // Duties at a location made inactive since are included.
  const managed = new Set(store.locations({ includeInactive: true }).filter((l) => store.canManage(me, l.id)).map((l) => l.id));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = toISO(addDays(now, -i));
    const duties = new Map();
    for (const b of store.bookingsBetween(date, date)) {
      if (!managed.has(b.locationId) || !(b.reports?.length || Number.isInteger(b.placements))) continue;
      const key = `${b.locationId}|${b.date}|${b.slot}`;
      const d = duties.get(key) || { key, loc: store.location(b.locationId), slot: b.slot, placements: 0, reports: [] };
      d.placements += b.placements || 0;
      d.reports.push(...(b.reports || []));
      duties.set(key, d);
    }
    if (duties.size) {
      const list = [...duties.values()].sort((a, b) => a.slot.localeCompare(b.slot) || a.loc.name.localeCompare(b.loc.name));
      days.push({ date, list, placements: list.reduce((sum, d) => sum + d.placements, 0) });
    }
  }

  return html`
    <div class="kpis">
      ${kpi('Coverage this week', `${coverage}%`, `${staffed} of ${shifts} shifts staffed`, coverage >= 80 ? 'good' : coverage >= 50 ? 'warn' : 'bad')}
      ${kpi('Need volunteers', understaffed.length, 'next 7 days', understaffed.length ? 'warn' : 'good')}
      ${kpi('Awaiting confirmation', awaiting, 'assigned shifts, next 7 days', awaiting ? 'warn' : 'good')}
      ${kpi('Active volunteers', active.length)}
    </div>

    <div class="grid-2 align-start">
      <section class="card">
        <div class="card-head"><h2>Today · ${fmtDate(t, { weekday: 'long', month: 'long', day: 'numeric' })}</h2></div>
        ${today.length ? html`<ul class="simple-list">
          ${today.map(({ loc, slot, team, need }) => html`<li data-open="${loc.id}|${t}|${slot}" class="clickable">
            <span class="grow"><strong>${slotLabel(slot)}</strong> <small>${loc.name}</small>
              <small>${team.map((b) => store.user(b.userId)?.name).join(', ')}</small></span>
            <span class="pill ${team.length >= need.minPerShift ? 'pill-ok' : 'pill-low'}">${team.length}/${need.capacity}</span>
          </li>`)}
        </ul>` : html`<p class="muted">No shifts booked today.</p>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Shifts that need volunteers</h2><span class="muted small">next 7 days</span></div>
        ${understaffed.length ? html`<ul class="simple-list">
          ${understaffed.slice(0, 12).map((s) => html`<li data-open="${s.loc.id}|${s.date}|${s.slot}" class="clickable">
            <span class="grow"><strong>${fmtDate(s.date)} · ${slotLabel(s.slot)}</strong><small>${s.loc.name}</small></span>
            <span class="pill ${s.n ? 'pill-low' : 'pill-empty'}">${s.n}/${s.capacity}</span>
          </li>`)}
        </ul>
        ${understaffed.length > 12 ? html`<p class="muted small">and ${understaffed.length - 12} more…</p>` : ''}` : html`<p class="muted">Every shift in the next 7 days has at least the minimum team. </p>`}
      </section>
    </div>

    <section class="card">
      <div class="card-head"><h2>Daily reports</h2><a href="#/reports">All reports</a></div>
      ${days.length ? days.map(({ date, list, placements }) => html`
        <h3 class="section-title">${fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${placements} ${placements === 1 ? 'placement' : 'placements'}</h3>
        <ul class="simple-list">
          ${list.map((d) => html`<li data-open="${d.key}" class="clickable">
            <span class="grow"><strong>${slotLabel(d.slot)}</strong><small>${d.loc.name}</small>
              ${d.reports.map((r) => html`<span class="tag tag-${r.kind}">${REPORT_LABEL[r.kind]}</span> `)}</span>
            <span class="pill">${d.placements}</span>
          </li>`)}
        </ul>`) : html`<p class="muted">No reports in the last 7 days.</p>`}
      <p class="hint">The last 7 days. Tap a duty to read its reports.</p>
    </section>

    <section class="card">
      <div class="card-head"><h2>Locations</h2><a href="#/locations">Manage</a></div>
      <div class="loc-cards">
        ${locs.map((loc) => {
          const list = store.shiftsBetween(loc, ws, we);
          const ok = list.filter((s) => store.shiftTeam(loc.id, s.date, s.slot).length >= s.minPerShift).length;
          const pct = list.length ? Math.round((ok / list.length) * 100) : 0;
          return html`<a class="loc-card" href="#/schedule?loc=${loc.id}">
            <strong>${loc.name}</strong>
            <small>${loc.keyPersons.join(' & ')}</small>
            <div class="bar"><span style="width:${pct}%"></span></div>
            <small>${pct}% staffed this week</small>
          </a>`;
        })}
      </div>
    </section>`;
}

export function dashboardView(root) {
  const me = store.current();
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';
  root.innerHTML = String(html`
    <h1 class="page-title keep">${hello}, ${me.firstName || me.name}</h1>
    ${store.isManager(me) ? managerDashboard(me) : volunteerDashboard(me)}`);

  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-training]')) return openTrainingPrompt(refresh);
    const open = e.target.closest('[data-open]');
    if (open) {
      const [loc, date, slot] = open.dataset.open.split('|');
      openShift(loc, date, slot, refresh);
      return;
    }
  });
}
