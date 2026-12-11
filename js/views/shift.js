// Shift detail modal shared by the schedule, dashboard and My Shifts views.
import {
  html, openModal, toast, confirmDialog, busy, fmtLongDate, fmtDate, slotLabel, slotStart, slotPeriod, fromISO,
  shareText, copyText, download, buildICS, DAY_NAMES,
} from '../utils.js';
import { store } from '../store.js';
import { REPORT_KINDS, REPORT_LABEL, congregationLabel } from '../shared/rules.js';

// Does the volunteer's stated availability cover this day/slot?
export function availableFor(u, date, slot) {
  const day = fromISO(date).getDay();
  if (day === 6) return (u.weekendSat || 0) > 0;
  if (day === 0) return (u.weekendSun || 0) > 0;
  const code = u.availability?.[['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][day]] || 'NA';
  const p = slotPeriod(slot);
  if (code === 'F') return true;
  if (code === 'H') return p !== 'E';
  return code === p;
}

export function teamMessage(loc, date, slot) {
  const bookings = store.shiftTeam(loc.id, date, slot);
  const team = bookings.map((b) => store.user(b.userId)?.name).filter(Boolean);
  const lead = store.user(bookings.find((b) => b.lead)?.userId)?.name;
  return [
    `SMPW – ${loc.name}`,
    `${fmtLongDate(date)}`,
    `${slotLabel(slot)}`,
    '',
    team.length ? `Team: ${team.join(', ')}` : 'Team: (no one booked yet)',
    ...(lead ? [`Shift Keyman: ${lead}`] : []),
    `Volunteers needed: ${Math.max(0, (store.needsOn(loc, date)?.capacity ?? loc.capacity) - team.length)}`,
  ].join('\n');
}

// Accepting or turning down a shift someone else assigned. Both resolve to true when something changed.
export async function confirmShift(b) {
  const r = await store.confirmBooking(b.id);
  toast(r.ok ? 'Shift confirmed. Thank you!' : r.error, r.ok ? 'success' : 'error');
  return r.ok;
}
export function declineShift(b) {
  const loc = store.location(b.locationId);
  return new Promise((resolve) => {
    let done = false;
    const m = openModal('Cannot make this shift', html`
      <p>${loc?.name} · ${fmtLongDate(b.date)} · ${slotLabel(b.slot)}</p>
      <label>Reason (optional, shared with your Location Keyman)
        <textarea id="decline-reason" rows="3" maxlength="200"></textarea></label>
      <div class="actions">
        <button class="btn" data-close>Back</button>
        <button class="btn btn-danger" data-ok>Decline shift</button>
      </div>`);
    m.el.querySelector('[data-ok]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      const r = await store.declineBooking(b.id, m.el.querySelector('#decline-reason').value);
      if (!r.ok) return toast(r.error, 'error');
      done = true;
      m.close();
      toast('Shift declined. Your Location Keyman has been told.', 'success');
      resolve(true);
    }));
    m.el.addEventListener('close', () => !done && resolve(false));
  });
}

// What the team list says about a booking's confirmation, for the people arranging the shift.
const confirmTag = (b) => (b.awaiting
  ? html` <span class="tag tag-awaiting">Awaiting confirmation</span>`
  : html` <span class="tag tag-confirmed">✓ Confirmed</span>`);

export function exportShiftICS(bookings) {
  const events = bookings.map((b) => {
    const loc = store.location(b.locationId);
    const team = store.shiftTeam(b.locationId, b.date, b.slot).map((x) => store.user(x.userId)?.name).filter(Boolean);
    return { id: b.id, date: b.date, slot: b.slot, location: loc?.name || '', description: `Team: ${team.join(', ')}` };
  });
  download(bookings.length === 1 ? `smpw-${bookings[0].date}.ics` : 'smpw-shifts.ics', buildICS(events), 'text/calendar');
}

export function openShift(locId, date, slot, onChange) {
  const me = store.current();
  // Team size for this date: a special event sets it per date.
  const loc = { ...store.location(locId), ...(store.needsOn(store.location(locId), date) || {}) };
  const manage = store.canManage(me, locId);
  const team = store.shiftTeam(locId, date, slot);
  const mine = team.find((b) => b.userId === me.id);
  const past = slotStart(date, slot) <= new Date();
  const full = team.length >= loc.capacity;
  const selfBooking = manage || store.settings.selfBooking;
  const canSelfBook = selfBooking && !past && !mine && !full && me.status === 'approved' && store.canVolunteerAt(me, locId);
  const showContacts = manage || !!mine;
  const leads = !!mine?.lead;
  const shared = team.filter((b) => b.experience && b.userId !== me.id);

  let candidates = [];
  if (manage && !past && !full) {
    const booked = new Set(team.map((b) => b.userId));
    candidates = store.users()
      .filter((u) => u.status === 'approved' && !booked.has(u.id))
      .filter((u) => (u.role === 'volunteer'
        ? loc.openToAll || u.homeLocationId === locId || store.settings.allowAnyLocation
        : u.locationIds?.includes(locId)))
      .map((u) => ({ u, avail: availableFor(u, date, slot) }))
      .sort((a, b) => (b.avail - a.avail) || a.u.name.localeCompare(b.u.name));
  }

  const body = html`
    <div class="shift-head">
      <div>
        <div class="shift-loc">${loc.name}</div>
        <div class="shift-when">${fmtLongDate(date)} · ${slotLabel(slot)}</div>
      </div>
      <span class="pill ${team.length >= loc.capacity ? 'pill-full' : team.length >= loc.minPerShift ? 'pill-ok' : 'pill-low'}">${team.length}/${loc.capacity} booked</span>
    </div>

    <h3 class="section-title">Team</h3>
    ${team.length ? html`<ul class="team-list">
      ${team.map((b) => {
        const u = store.user(b.userId);
        if (!u) return '';
        return html`<li>
          <span class="avatar sm">${u.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
          <span class="grow"><strong>${u.name}</strong>${u.id === me.id ? html` <span class="tag">You</span>` : ''}${b.lead ? html` <span class="tag">Shift Keyman</span>` : ''}${(manage || leads) && !past ? confirmTag(b) : ''}
            <small>${congregationLabel(u.congregation, { section: false })}${showContacts && u.mobile ? ` · ${u.mobile}` : ''}</small></span>
          ${manage ? html`<button class="btn btn-sm" data-lead="${b.id}">${b.lead ? 'Unset Shift Keyman' : 'Make Shift Keyman'}</button>` : ''}
          ${!past && (manage || (u.id === me.id && !b.awaiting)) ? html`<button class="btn btn-sm btn-ghost-danger" data-remove="${b.id}">${u.id === me.id ? 'Cancel' : 'Remove'}</button>` : ''}
        </li>`;
      })}
    </ul>` : html`<p class="muted">No one has booked this shift yet.</p>`}
    ${mine?.awaiting && !past ? html`
      <div class="notice confirm-box">You were assigned to this shift. Please confirm that you can serve.
        <div class="actions"><button class="btn btn-primary" data-confirm>Confirm</button><button class="btn" data-decline>Can't make it</button></div>
      </div>` : ''}
    ${team.length < loc.minPerShift && !past ? html`<p class="warn-text">At least ${loc.minPerShift} publishers are needed for this cart.</p>` : ''}

    ${past ? html`<p class="muted">This shift has already started or finished.</p>` : ''}
    ${past && mine ? html`
      <h3 class="section-title">Your report on this duty</h3>
      <label>Type
        <select id="experience-kind">
          ${REPORT_KINDS.map((k) => html`<option value="${k}" ${(mine.experienceKind || 'experience') === k ? 'selected' : ''}>${REPORT_LABEL[k]}</option>`)}
        </select></label>
      <label>What happened (optional)
        <textarea id="experience" rows="4" maxlength="2000">${mine.experience || ''}</textarea></label>
      <p class="hint">Read by your Shift Keyman, your Location Keyman and the coordinators. An incident is sent to the coordinators right away.</p>
      <div class="actions"><button class="btn btn-primary" data-experience>Save report</button></div>` : ''}
    ${shared.length ? html`
      <h3 class="section-title">Reports from this duty</h3>
      <ul class="experience-list">
        ${shared.map((b) => html`<li><strong>${store.user(b.userId)?.name || 'Volunteer'}</strong>
          <span class="tag tag-${b.experienceKind || 'experience'}">${REPORT_LABEL[b.experienceKind] || REPORT_LABEL.experience}</span>
          <p>${b.experience}</p></li>`)}
      </ul>` : ''}
    ${!selfBooking && !past ? html`<p class="muted">Shifts are arranged by your Location Keyman. Contact them to be scheduled.</p>` : ''}
    ${selfBooking && me.status !== 'approved' ? html`<p class="muted">Your account is awaiting approval, so you cannot book yet.</p>` : ''}
    ${selfBooking && !past && me.status === 'approved' && !store.canVolunteerAt(me, locId) ? html`<p class="muted">This location is served by its assigned congregations.</p>` : ''}

    ${manage && candidates.length ? html`
      <h3 class="section-title">Assign a volunteer</h3>
      <div class="assign-row">
        <select id="assign-user">
          ${candidates.map(({ u, avail }) => html`<option value="${u.id}">${avail ? '✓ ' : ''}${u.name} – ${u.congregation ? congregationLabel(u.congregation, { section: false }) : 'Location Keyman'}</option>`)}
        </select>
        <button class="btn btn-primary" data-assign>Assign</button>
      </div>
      <p class="hint">✓ = available on ${DAY_NAMES[fromISO(date).getDay()]} ${({ M: 'morning', A: 'afternoon', E: 'evening' })[slotPeriod(slot)]}s according to the availability in their profile.</p>` : ''}

    <div class="actions wrap">
      ${manage ? html`<button class="btn btn-sm" data-share>Share with team</button>
        <button class="btn btn-sm" data-copy>Copy team message</button>` : ''}
      ${mine ? html`<button class="btn btn-sm" data-ics>Add to calendar</button>` : ''}
      ${canSelfBook ? html`<button class="btn btn-primary" data-book>Book this shift</button>` : ''}
    </div>`;

  const modal = openModal('Shift details', body, { wide: manage });
  const done = (msg) => {
    modal.close();
    toast(msg, 'success');
    onChange?.();
  };
  // The server may refuse what this screen offered, e.g. when someone else took the last place first.
  const failed = (r) => {
    toast(r.error, 'error');
    onChange?.();
  };
  modal.el.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-confirm]')) {
      await busy(t.closest('[data-confirm]'), async () => {
        if (await confirmShift(mine)) { modal.close(); onChange?.(); }
      });
    } else if (t.closest('[data-decline]')) {
      if (await declineShift(mine)) { modal.close(); onChange?.(); }
    } else if (t.closest('[data-book]')) {
      await busy(t.closest('[data-book]'), async () => {
        const r = await store.book({ locationId: locId, date, slot, userId: me.id });
        if (!r.ok) return failed(r);
        done('Shift booked. Thank you!');
      });
    } else if (t.closest('[data-assign]')) {
      await busy(t.closest('[data-assign]'), async () => {
        const userId = modal.el.querySelector('#assign-user').value;
        const name = store.user(userId)?.name;
        const r = await store.book({ locationId: locId, date, slot, userId });
        if (!r.ok) return failed(r);
        done(`${name} assigned.`);
      });
    } else if (t.closest('[data-remove]')) {
      const b = store.booking(t.closest('[data-remove]').dataset.remove);
      const self = b.userId === me.id;
      const ok = await confirmDialog(self
        ? `Cancel your shift at ${loc.name} on ${fmtDate(date)}? Your Location Keyman will be notified.`
        : `Remove ${store.user(b.userId)?.name} from this shift? They will be notified.`, { okLabel: self ? 'Cancel shift' : 'Remove', danger: true });
      if (!ok) return;
      const r = await store.cancel(b.id);
      if (!r.ok) return failed(r);
      done(self ? 'Your shift was cancelled.' : 'Volunteer removed.');
    } else if (t.closest('[data-lead]')) {
      const btn = t.closest('[data-lead]');
      await busy(btn, async () => {
        const b = store.booking(btn.dataset.lead);
        const r = await store.setShiftLead(b.id, !b.lead);
        if (!r.ok) return failed(r);
        done(b.lead ? 'Shift Keyman unset.' : `${store.user(b.userId)?.name} is now the Shift Keyman.`);
      });
    } else if (t.closest('[data-experience]')) {
      await busy(t.closest('[data-experience]'), async () => {
        const r = await store.saveExperience(mine.id, modal.el.querySelector('#experience').value, modal.el.querySelector('#experience-kind').value);
        if (!r.ok) return failed(r);
        done('Report saved. Thank you.');
      });
    } else if (t.closest('[data-share]')) {
      shareText(teamMessage(loc, date, slot));
    } else if (t.closest('[data-copy]')) {
      copyText(teamMessage(loc, date, slot));
    } else if (t.closest('[data-ics]')) {
      exportShiftICS([mine]);
    }
  });
}
