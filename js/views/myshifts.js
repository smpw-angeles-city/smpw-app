import { html, fmtDate, fromISO, slotLabel, slotStart, slotHours, shareText } from '../utils.js';
import { store } from '../store.js';
import { refresh } from '../router.js';
import { openShift, exportShiftICS, teamMessage, confirmShift, declineShift } from './shift.js';

export function myShiftsView(root) {
  const me = store.current();
  const now = new Date();
  const all = store.bookingsForUser(me.id);
  const upcoming = all.filter((b) => slotStart(b.date, b.slot) > now);
  const past = all.filter((b) => slotStart(b.date, b.slot) <= now).reverse().slice(0, 30);
  const totalHours = all.filter((b) => slotStart(b.date, b.slot) <= now).reduce((s, b) => s + slotHours(b.slot), 0);

  const row = (b, isPast) => {
    const loc = store.location(b.locationId);
    const team = store.shiftTeam(b.locationId, b.date, b.slot).filter((x) => x.userId !== me.id)
      .map((x) => store.user(x.userId)?.name).filter(Boolean);
    return html`
      <li class="shift-row${isPast ? ' is-past' : ''}${!isPast && b.awaiting ? ' is-awaiting' : ''}">
        <div class="date-badge"><span>${fmtDate(b.date, { month: 'short' })}</span><strong>${fromISO(b.date).getDate()}</strong></div>
        <div class="grow">
          <strong>${fmtDate(b.date, { weekday: 'long' })} · ${slotLabel(b.slot)}</strong>${b.lead ? html` <span class="tag">Shift Keyman</span>` : ''}${!isPast && b.awaiting ? html` <span class="tag tag-awaiting">Please confirm</span>` : ''}
          <small>${loc?.name}</small>
          <small>${team.length ? `With ${team.join(', ')}` : 'No partner booked yet'}</small>
        </div>
        ${isPast ? html`<div class="row-actions">
          <button class="btn btn-sm" data-open="${b.id}">${b.experience ? 'Edit report' : 'Add a report'}</button>
        </div>` : html`<div class="row-actions">
          <button class="btn btn-sm" data-open="${b.id}">Details</button>
          <button class="btn btn-sm" data-ics="${b.id}">Calendar</button>
          <button class="btn btn-sm" data-share="${b.id}">Share</button>
        </div>`}
        ${!isPast && b.awaiting ? html`<div class="row-actions confirm-actions">
          <button class="btn btn-sm btn-primary" data-confirm="${b.id}">Confirm</button>
          <button class="btn btn-sm" data-decline="${b.id}">Can't make it</button>
        </div>` : ''}
      </li>`;
  };

  const awaiting = upcoming.filter((b) => b.awaiting).length;
  root.innerHTML = String(html`
    <div class="page-head">
      <h1 class="page-title">My shifts</h1>
      ${upcoming.length ? html`<button class="btn" id="ics-all">Add all to calendar</button>` : ''}
    </div>
    ${awaiting ? html`<div class="notice">You have ${awaiting} assigned ${awaiting === 1 ? 'shift' : 'shifts'} to confirm. Please confirm, or tell your Location Keyman you can't make it.</div>` : ''}
    <section class="card">
      <h2>Upcoming</h2>
      ${upcoming.length ? html`<ul class="shift-list">${upcoming.map((b) => row(b, false))}</ul>`
        : html`<p class="muted">No upcoming shifts. <a href="#/schedule">Find a shift →</a></p>`}
    </section>
    <section class="card">
      <h2>History <span class="muted small">· ${totalHours} hours in total</span></h2>
      ${past.length ? html`<ul class="shift-list">${past.map((b) => row(b, true))}</ul>` : html`<p class="muted">No past shifts yet.</p>`}
    </section>`);

  root.addEventListener('click', async (e) => {
    const cf = e.target.closest('[data-confirm]');
    if (cf) {
      cf.disabled = true;
      await confirmShift(store.booking(cf.dataset.confirm));
      return refresh();
    }
    const dc = e.target.closest('[data-decline]');
    if (dc) {
      if (await declineShift(store.booking(dc.dataset.decline))) refresh();
      return;
    }
    const o = e.target.closest('[data-open]');
    if (o) {
      const b = store.booking(o.dataset.open);
      openShift(b.locationId, b.date, b.slot, refresh);
    }
    const c = e.target.closest('[data-ics]');
    if (c) exportShiftICS([store.booking(c.dataset.ics)]);
    const sh = e.target.closest('[data-share]');
    if (sh) {
      const b = store.booking(sh.dataset.share);
      shareText(teamMessage(store.location(b.locationId), b.date, b.slot));
    }
  });
  root.querySelector('#ics-all')?.addEventListener('click', () => exportShiftICS(upcoming));
}
