import { html, openModal, toast, confirmDialog, busy, fmtDate, slotLabel, isValidSlot, todayISO, pad, DAY_SHORT, DAY_NAMES, WEEK_ORDER } from '../utils.js';
import { store } from '../store.js';
import { refresh } from '../router.js';

// Which congregations may join a location: ticks from the congregation list, by circuit section.
function congregationPicker(chosen) {
  return html`
    <div class="field cong-picker">
      <span class="field-label">Congregations that may join this location</span>
      <div class="cong-search">
        <input type="search" data-cong-search placeholder="Search congregations…" aria-label="Search congregations" autocomplete="off" enterkeyhint="search">
        <small class="muted" data-cong-count></small>
      </div>
      <p class="muted" data-cong-none hidden>No congregation matches.</p>
      ${store.sections().map((s) => {
        const list = store.congregations({ includeInactive: true }).filter((c) => c.section === s);
        return html`<fieldset class="cong-section">
          <legend><label class="inline"><input type="checkbox" data-section="${s}" ${list.every((c) => chosen.includes(c.name)) ? 'checked' : ''}> ${s || 'No section'} (all ${list.length})</label></legend>
          <div class="check-grid">
            ${list.map((c) => html`<label class="inline"><input type="checkbox" name="congregations" value="${c.name}" data-in="${s}" ${chosen.includes(c.name) ? 'checked' : ''}> ${store.congregationLabel(c.name, { section: false })}</label>`)}
          </div>
        </fieldset>`;
      })}
    </div>`;
}

// A time slot as typed, in the stored form: "6am-12pm", "1 pm to 5 pm", "7:30-9" and "0700-0900" all
// become HH:MM-HH:MM. Anything else is returned as typed, so the error message can show it.
function readSlot(typed) {
  const s = typed.toLowerCase().replace(/\s/g, '').replace(/[–—]|to/g, '-');
  const m = s.match(/^(\d{1,2})(?::?(\d{2}))?(am|pm)?-(\d{1,2})(?::?(\d{2}))?(am|pm)?$/);
  if (!m) return s;
  const time = (hour, min, half) => {
    let h = Number(hour);
    if (half === 'pm' && h < 12) h += 12;
    if (half === 'am' && h === 12) h = 0;
    return `${pad(h)}:${min || '00'}`;
  };
  return `${time(m[1], m[2], m[3])}-${time(m[4], m[5], m[6])}`;
}
const readSlots = (typed) => [...new Set(String(typed || '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean).map(readSlot))].sort();

function editLocation(loc, me) {
  const isNew = !loc;
  const l = loc || { name: '', days: [1, 2, 3, 4, 5, 6], slots: ['07:00-09:00', '09:00-11:00', '14:00-16:00', '16:00-18:00'], capacity: 3, minPerShift: 2, keyPersons: [], congregations: [], active: true };
  const modal = openModal(isNew ? 'Add location' : `Edit ${l.name}`, html`
    <form class="form" id="loc-form" novalidate>
      <label>Location name *<input name="name" required value="${l.name}"></label>
      <label>Address / meeting point<input name="address" value="${l.address || ''}"></label>
      <label>Notes shown on the schedule<input name="notes" value="${l.notes || ''}" placeholder="e.g. Cart is stored at …"></label>
      <label class="inline"><input type="checkbox" name="special" ${l.special ? 'checked' : ''}> Special event: shifts only on chosen dates, with the number of volunteers set for each date</label>
      <p class="hint">For a special event, save first, then add its dates on the Locations page. The days and team size below are not used.</p>
      <div class="field">
        <span class="field-label">Days with shifts</span>
        <div class="check-row">
          ${WEEK_ORDER.map((d) => html`<label class="inline"><input type="checkbox" name="days" value="${d}" ${l.days.includes(d) ? 'checked' : ''}> ${DAY_SHORT[d]}</label>`)}
        </div>
      </div>
      <label>Time slots (one per line, e.g. 07:00-09:00 or 7am-9am)
        <textarea name="slots" rows="5">${l.slots.join('\n')}</textarea></label>
      <details class="day-slots" ${Object.keys(l.daySlots || {}).length ? 'open' : ''}>
        <summary>Different times on particular days</summary>
        <p class="hint">Fill in only the days whose times differ from the time slots above, one per line (e.g. 6am-12pm). A day left empty uses the time slots above.</p>
        <div class="day-slots-grid">
          ${WEEK_ORDER.map((d) => html`<label>${DAY_NAMES[d]}
            <textarea name="daySlots_${d}" rows="2" placeholder="Same as above">${(l.daySlots?.[d] || []).join('\n')}</textarea></label>`)}
        </div>
      </details>
      <div class="grid-2">
        <label>Publishers per shift (maximum)<input name="capacity" type="number" min="1" max="10" value="${l.capacity}"></label>
        <label>Minimum to staff a cart<input name="minPerShift" type="number" min="1" max="10" value="${l.minPerShift}"></label>
        <label>Number of carts<input name="carts" type="number" inputmode="numeric" min="0" max="99" value="${l.carts || ''}" placeholder="Not recorded"></label>
      </div>
      <label>Location Keymen (one per line)<textarea name="keyPersons" rows="2">${l.keyPersons.join('\n')}</textarea></label>
      <label class="inline"><input type="checkbox" name="openToAll" ${l.openToAll ? 'checked' : ''}> Open to all congregations</label>
      ${congregationPicker(l.congregations)}
      ${me.role === 'admin' ? html`<label class="inline"><input type="checkbox" name="active" ${l.active !== false ? 'checked' : ''}> Location is active</label>` : ''}
      <p class="form-error" role="alert" hidden></p>
    </form>
    <div class="actions">
      ${!isNew && me.role === 'admin' ? html`<button class="btn btn-ghost-danger" data-remove>Remove location</button>` : ''}
      <button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>
    </div>`, { wide: true });

  const remove = modal.el.querySelector('[data-remove]');
  remove?.addEventListener('click', async () => {
    const upcoming = store.bookingsBetween(todayISO(), '9999-12-31', l.id).length;
    const ok = await confirmDialog(
      `Remove ${l.name} for good? ${upcoming ? `Its ${upcoming} upcoming booking(s) will be cancelled and the volunteers notified. ` : ''}` +
      'Its past shifts will no longer be shown, and this cannot be undone. To pause a location instead, untick "Location is active".',
      { okLabel: 'Remove location', danger: true });
    if (!ok) return;
    await busy(remove, async () => {
      const r = await store.removeLocation(l.id);
      if (!r.ok) return toast(r.error, 'error');
      modal.close();
      toast('Location removed.', 'success');
      refresh();
    });
  });

  // Ticking a section ticks all its congregations; "Open to all" makes the list unnecessary.
  const picker = modal.el.querySelector('.cong-picker');
  const openToAll = modal.el.querySelector('[name=openToAll]');
  const showPicker = () => { picker.hidden = openToAll.checked; };
  openToAll.addEventListener('change', showPicker);
  showPicker();
  const boxes = [...picker.querySelectorAll('[name=congregations]')];
  const count = () => {
    const n = boxes.filter((b) => b.checked).length;
    picker.querySelector('[data-cong-count]').textContent = `${n} selected`;
  };
  // A section's tick shows whether all of its congregations in view are ticked, and ticks those.
  const inView = (s) => boxes.filter((b) => b.dataset.in === s && !b.closest('label').hidden);
  const syncSection = (s) => {
    const shown = inView(s);
    picker.querySelector(`[data-section="${s}"]`).checked = shown.length > 0 && shown.every((b) => b.checked);
  };
  picker.addEventListener('change', (e) => {
    if ('section' in e.target.dataset) inView(e.target.dataset.section).forEach((b) => { b.checked = e.target.checked; });
    else if ('in' in e.target.dataset) syncSection(e.target.dataset.in);
    count();
  });
  count();
  // Search: shows only the congregations whose name, city or section contains every word typed. Ticks on
  // hidden ones are kept.
  const search = picker.querySelector('[data-cong-search]');
  // The search box stays in view, just under the pop-up's title, while the list scrolls.
  search.parentElement.style.top = `${modal.el.querySelector('.modal-head')?.offsetHeight || 0}px`;
  search.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const set of picker.querySelectorAll('.cong-section')) {
      const s = set.querySelector('[data-section]').dataset.section;
      for (const b of boxes.filter((x) => x.dataset.in === s)) {
        const text = `${b.closest('label').textContent} ${b.value} ${s}`.toLowerCase();
        b.closest('label').hidden = !words.every((w) => text.includes(w));
      }
      set.hidden = !inView(s).length;
      syncSection(s);
    }
    picker.querySelector('[data-cong-none]').hidden = boxes.some((b) => !b.closest('label').hidden);
  });
  // Enter in the search box must not submit or close anything.
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  const save = modal.el.querySelector('[data-save]');
  save.addEventListener('click', () => busy(save, async () => {
    const form = modal.el.querySelector('#loc-form');
    const fd = new FormData(form);
    const lines = (k) => String(fd.get(k) || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const slots = readSlots(fd.get('slots'));
    const days = fd.getAll('days').map(Number);
    const daySlots = {};
    for (const d of WEEK_ORDER) {
      const own = readSlots(fd.get(`daySlots_${d}`));
      if (own.length) daySlots[d] = own;
    }
    const data = {
      id: l.id,
      name: String(fd.get('name')).trim(),
      address: String(fd.get('address')).trim(),
      notes: String(fd.get('notes')).trim(),
      days,
      slots,
      daySlots,
      capacity: Number(fd.get('capacity')) || 1,
      minPerShift: Number(fd.get('minPerShift')) || 1,
      carts: Number(fd.get('carts')) || 0,
      keyPersons: lines('keyPersons'),
      congregations: fd.getAll('congregations'),
      openToAll: !!fd.get('openToAll'),
      special: !!fd.get('special'),
      active: me.role === 'admin' ? !!fd.get('active') : l.active !== false,
    };
    const errors = [];
    if (!data.name) errors.push('Enter a name.');
    const bad = [...slots, ...Object.values(daySlots).flat()].filter((s) => !isValidSlot(s));
    const unticked = Object.keys(daySlots).map(Number).filter((d) => !days.includes(d));
    if (unticked.length && !data.special) errors.push(`${unticked.map((d) => DAY_NAMES[d]).join(' and ')} has its own times but is not ticked under "Days with shifts". Tick it, or clear its times.`);
    if (bad.length) errors.push(`Invalid time slot: ${bad.join(', ')}. Use e.g. 07:00-09:00.`);
    if (!slots.length) errors.push('Add at least one time slot.');
    if (data.minPerShift > data.capacity) errors.push('Minimum cannot be more than the maximum.');
    const box = form.querySelector('.form-error');
    box.hidden = !errors.length;
    box.textContent = errors.join(' ');
    if (errors.length) return;
    const r = await store.saveLocation(data);
    if (!r.ok) {
      box.hidden = false;
      box.textContent = r.error;
      return;
    }
    modal.close();
    const changed = [r.moved && `${r.moved} booked shift${r.moved === 1 ? '' : 's'} moved to the new times`, r.cancelled && `${r.cancelled} cancelled`].filter(Boolean);
    toast(`Location saved.${changed.length ? ` ${changed.join(', ')}; the volunteers were notified.` : ''}`, 'success');
    refresh();
  }));
}

export function locationsView(root) {
  const me = store.current();
  const locs = store.locations({ includeInactive: true })
    .filter((l) => me.role === 'admin' || me.locationIds?.includes(l.id));
  const t = todayISO();

  root.innerHTML = String(html`
    <div class="page-head">
      <h1 class="page-title">Locations</h1>
      ${me.role === 'admin' ? html`<button class="btn btn-primary" id="add">+ Add location</button>` : ''}
    </div>
    <div class="loc-grid">
      ${locs.map((l) => html`
      <section class="card loc-detail${l.active === false ? ' inactive' : ''}">
        <div class="card-head">
          <h2>${l.name}${l.special ? html` <span class="tag">Special event</span>` : ''}${l.active === false ? html` <span class="tag">inactive</span>` : ''}</h2>
          <button class="btn btn-sm" data-edit="${l.id}">Edit</button>
        </div>
        ${l.address ? html`<p class="muted small">${l.address}</p>` : ''}
        <dl class="facts">
          <dt>Location Keyman${l.keyPersons.length > 1 ? 's' : ''}</dt><dd>${l.keyPersons.join(', ') || '—'}</dd>
          <dt>Days</dt><dd>${l.special ? 'Only on the event dates below' : WEEK_ORDER.filter((d) => l.days.includes(d)).map((d) => DAY_SHORT[d]).join(', ') || '—'}</dd>
          <dt>Time slots</dt><dd>${!l.special && Object.keys(l.daySlots || {}).length
            ? WEEK_ORDER.filter((d) => l.days.includes(d)).map((d) => html`<div class="day-times"><strong>${DAY_SHORT[d]}</strong> ${(l.daySlots[d] || l.slots).map((s) => html`<span class="chip">${slotLabel(s)}</span>`)}</div>`)
            : l.slots.map((s) => html`<span class="chip">${slotLabel(s)}</span>`)}</dd>
          <dt>Per shift</dt><dd>${l.special ? 'Set for each event date' : `${l.minPerShift}–${l.capacity} publishers`}</dd>
          ${l.carts ? html`<dt>Carts</dt><dd>${l.carts}</dd>` : ''}
          <dt>Congregations</dt><dd>${l.openToAll ? (l.notes || 'Open to all congregations') : `${l.congregations.length}: ${l.congregations.map((c) => store.congregationLabel(c, { section: false })).join(', ')}`}</dd>
        </dl>
        ${l.special ? html`
        <h3 class="section-title">Event dates</h3>
        <ul class="simple-list compact">
          ${(l.events || []).filter((e) => e.date >= t).map((e) => html`<li>
            <span class="grow"><strong>${fmtDate(e.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</strong>
              <small>${e.minPerShift}–${e.capacity} volunteers per shift</small></span>
            <a class="btn btn-sm" href="#/schedule?loc=${l.id}&week=${e.date}">Schedule</a>
            <button class="btn btn-sm btn-ghost-danger" data-unevent="${l.id}|${e.date}">Remove</button></li>`)}
        </ul>
        <form class="event-form closure-form" data-loc="${l.id}">
          <input type="date" name="date" min="${t}" required aria-label="Event date">
          <input type="number" name="capacity" min="1" max="300" placeholder="Volunteers per shift" required aria-label="Volunteers per shift">
          <input type="number" name="minPerShift" min="1" max="300" placeholder="Minimum" aria-label="Minimum volunteers per shift">
          <button class="btn btn-sm">Add</button>
        </form>
        <p class="hint">Adding a date that is already listed changes its numbers.</p>` : ''}
        <h3 class="section-title">Closed dates</h3>
        <ul class="simple-list compact">
          ${(l.closures || []).filter((c) => c.date >= t).map((c) => html`<li>
            <span class="grow"><strong>${fmtDate(c.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</strong> <small>${c.reason}</small></span>
            <button class="btn btn-sm btn-ghost-danger" data-unclose="${l.id}|${c.date}">Remove</button></li>`)}
        </ul>
        <form class="closure-form" data-loc="${l.id}">
          <input type="date" name="date" min="${t}" required aria-label="Closed date">
          <input name="reason" placeholder="Reason (e.g. Circuit assembly)" required aria-label="Reason">
          <button class="btn btn-sm">Add</button>
        </form>
      </section>`)}
    </div>`);

  root.querySelector('#add')?.addEventListener('click', () => editLocation(null, me));
  root.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) editLocation(store.location(ed.dataset.edit), me);
    const ev = e.target.closest('[data-unevent]');
    if (ev) {
      const [id, date] = ev.dataset.unevent.split('|');
      const booked = store.bookingsOn(id, date).length;
      if (!await confirmDialog(`Remove this event date?${booked ? ` Its ${booked} booking(s) will be cancelled and the volunteers notified.` : ''}`, { okLabel: 'Remove date', danger: true })) return;
      const r = await store.removeEvent(id, date);
      if (!r.ok) toast(r.error, 'error');
      refresh();
    }
    const un = e.target.closest('[data-unclose]');
    if (un) {
      const [id, date] = un.dataset.unclose.split('|');
      const r = await store.removeClosure(id, date);
      if (!r.ok) toast(r.error, 'error');
      refresh();
    }
  });
  root.querySelectorAll('.event-form').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    const fd = new FormData(f);
    const r = await store.addEvent(f.dataset.loc, {
      date: String(fd.get('date')), capacity: Number(fd.get('capacity')), minPerShift: Number(fd.get('minPerShift')) || 1,
    });
    toast(r.ok ? 'Event date saved.' : r.error, r.ok ? 'success' : 'error');
    refresh();
  }));
  root.querySelectorAll('.closure-form:not(.event-form)').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const date = String(fd.get('date'));
    const reason = String(fd.get('reason')).trim();
    if (!date || !reason) return toast('Choose a date and give a reason.', 'error');
    const locId = f.dataset.loc;
    const affected = store.bookingsOn(locId, date);
    if (affected.length && !await confirmDialog(`${affected.length} booking(s) exist on that day. They will be cancelled and the volunteers notified.`, { okLabel: 'Close day', danger: true })) return;
    const r = await store.addClosure(locId, date, reason);
    toast(r.ok ? 'Closed date added.' : r.error, r.ok ? 'success' : 'error');
    refresh();
  }));
}
