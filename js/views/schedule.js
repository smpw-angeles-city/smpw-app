import {
  html, toISO, fromISO, addDays, startOfWeek, fmtDate, slotLabel, slotStart, todayISO, DAY_SHORT,
} from '../utils.js';
import { store } from '../store.js';
import { navigate, refresh } from '../router.js';
import { openShift } from './shift.js';

export function scheduleView(root, params) {
  const me = store.current();
  const active = me.role === 'volunteer' ? store.locationsFor(me) : store.locations();
  // A location made inactive stays open to those who manage it while it has duties, so their reports can be read.
  const paused = store.locations({ includeInactive: true })
    .filter((l) => l.active === false && store.canManage(me, l.id) && store.bookingsBetween('0000-01-01', '9999-12-31', l.id).length);
  const locs = [...active, ...paused];
  if (!locs.length) {
    root.innerHTML = '<div class="card"><p>No locations are available.</p></div>';
    return;
  }
  const preferred = me.role === 'keyman' ? me.locationIds?.[0] : store.congregationLocations(me)[0]?.id;
  const loc = locs.find((l) => l.id === params.loc) || active.find((l) => l.id === preferred) || locs[0];
  const t = todayISO();
  // A special event has shifts only on its dates: open on the week of the next one.
  const eventDates = loc.special ? (loc.events || []).map((e) => e.date) : [];
  const nextEvent = eventDates.find((d) => d >= t);
  const week = startOfWeek(params.week ? fromISO(params.week) : nextEvent ? fromISO(nextEvent) : new Date());
  const days = [...Array(7)].map((_, i) => addDays(week, i));
  const weekIso = toISO(week);
  const manage = store.canManage(me, loc.id);
  const now = new Date();
  // One row per time slot used on any day of this week: a weekday can have its own slots.
  // Times that still have people on them are shown too: after a location's days or times change, the duties
  // already served stay under their old time, and their reports are opened from here.
  const slotsFor = (date) => (loc.active !== false && store.needsOn(loc, date) ? store.slotsOn(loc, date) : []);
  const offered = (date, slot) => slotsFor(date).includes(slot);
  const used = days.map(toISO).flatMap((date) => [...slotsFor(date), ...store.bookingsOn(loc.id, date).map((b) => b.slot)]);
  const rows = used.length ? [...new Set(used)].sort() : loc.slots;

  const cell = (d, slot) => {
    const date = toISO(d);
    const team = store.shiftTeam(loc.id, date, slot);
    if (!offered(date, slot) && !team.length) return html`<td class="cell cell-off"><span>—</span></td>`;
    const need = store.needsOn(loc, date) || { capacity: loc.capacity || team.length, minPerShift: loc.minPerShift || 1 };
    const closure = store.closureOn(loc.id, date);
    if (closure && !team.length) return html`<td class="cell cell-closed" title="${closure.reason}"><span>Closed</span><small>${closure.reason}</small></td>`;
    const past = slotStart(date, slot) <= now;
    const mine = team.some((b) => b.userId === me.id);
    const state = team.length >= need.capacity ? 'full' : team.length >= need.minPerShift ? 'ok' : team.length ? 'low' : 'empty';
    return html`
      <td class="cell cell-${state}${past ? ' cell-past' : ''}${mine ? ' cell-mine' : ''}">
        <button data-date="${date}" data-slot="${slot}" aria-label="${fmtDate(date)} ${slotLabel(slot)}: ${team.length} of ${need.capacity} booked">
          <span class="cell-count">${team.length}/${need.capacity}</span>
          <span class="cell-names">${team.map((b) => {
            const u = store.user(b.userId);
            const awaiting = manage && b.awaiting && !past;
            return u ? html`<span class="chip${u.id === me.id ? ' chip-me' : ''}${awaiting ? ' chip-awaiting' : ''}" title="${awaiting ? 'Awaiting confirmation' : ''}">${u.firstName || u.name}</span>` : '';
          })}</span>
          ${!past && offered(date, slot) && team.length < need.capacity ? html`<span class="cell-open">${need.capacity - team.length} open</span>` : ''}
        </button>
      </td>`;
  };

  root.innerHTML = String(html`
    <div class="toolbar">
      <label class="loc-select">
        <span class="sr-only">Location</span>
        <select id="loc">${locs.map((l) => html`<option value="${l.id}" ${l.id === loc.id ? 'selected' : ''}>${l.name}${l.active === false ? ' (inactive)' : ''}</option>`)}</select>
      </label>
      <div class="week-nav">
        <button class="btn btn-sm" data-week="-7" aria-label="Previous week">‹</button>
        <button class="btn btn-sm" data-week="0">This week</button>
        <button class="btn btn-sm" data-week="7" aria-label="Next week">›</button>
        <span class="week-label">${fmtDate(toISO(days[0]), { month: 'short', day: 'numeric' })} – ${fmtDate(toISO(days[6]), { month: 'short', day: 'numeric', year: 'numeric' })}</span>
      </div>
    </div>

    <div class="loc-banner">
      <div>
        <strong>${loc.name}</strong>
        <span class="muted"> · Location Keyman${loc.keyPersons.length > 1 ? 's' : ''}: ${loc.keyPersons.join(' & ')}</span>
        ${loc.notes ? html`<div class="muted small">${loc.notes}</div>` : ''}
        ${loc.special ? html`<div class="small">Special event · ${eventDates.filter((d) => d >= t).length
          ? html`dates: ${eventDates.filter((d) => d >= t).slice(0, 6).map((d) => html`<a class="chip" href="#/schedule?loc=${loc.id}&week=${d}">${fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' })}</a> `)}`
          : 'no coming dates yet'}</div>` : ''}
      </div>
      <div class="legend">
        <span><i class="dot dot-full"></i>Full</span>
        <span><i class="dot dot-ok"></i>Staffed${loc.special ? '' : ` (${loc.minPerShift}+)`}</span>
        <span><i class="dot dot-low"></i>Needs more</span>
        <span><i class="dot dot-empty"></i>Empty</span>
        ${manage ? html`<span><i class="chip chip-awaiting chip-key"></i>Awaiting confirmation</span>` : ''}
      </div>
    </div>

    <div class="table-scroll">
      <table class="schedule">
        <thead>
          <tr>
            <th class="slot-col">Time</th>
            ${days.map((d) => html`<th class="${toISO(d) === t ? 'today' : ''}"><span>${DAY_SHORT[d.getDay()]}</span><small>${fmtDate(toISO(d), { month: 'short', day: 'numeric' })}</small></th>`)}
          </tr>
        </thead>
        <tbody>
          ${rows.map((slot) => html`<tr><th class="slot-col">${slotLabel(slot)}</th>${days.map((d) => cell(d, slot))}</tr>`)}
        </tbody>
      </table>
    </div>
    <p class="hint">${manage ? 'Tap a shift to assign or remove volunteers, or to share the team list.'
      : store.settings.selfBooking ? 'Tap a shift with open places to book it.' : 'Your Location Keyman arranges the schedule. Tap a shift to see who is on it.'}
      ${loc.special ? 'The number of volunteers needed is set for each event date.' : `Each shift needs ${loc.minPerShift}–${loc.capacity} publishers.`}</p>`);

  root.querySelector('#loc').addEventListener('change', (e) => navigate('schedule', { loc: e.target.value, week: weekIso }));
  root.querySelectorAll('[data-week]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.week);
    navigate('schedule', { loc: loc.id, week: toISO(n ? addDays(week, n) : startOfWeek(new Date())) });
  }));
  root.querySelector('table.schedule').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-date]');
    if (b) openShift(loc.id, b.dataset.date, b.dataset.slot, refresh);
  });
}
