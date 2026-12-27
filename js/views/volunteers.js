import { html, openModal, toast, confirmDialog, busy, download, toCSV, todayISO, slotStart, slotHours, ageOn } from '../utils.js';
import { store } from '../store.js';
import { answerLabel } from './training.js';
import { PREPARATION } from '../shared/rules.js';

// Preparation filter: "No" to one question, no answer yet, or Yes to both.
const TRAINING_FILTER = {
  ...Object.fromEntries(PREPARATION.map((p) => [`${p.key}-no`, `${p.label}: No`])),
  none: 'Training/Orientation: not answered',
  yes: 'Training and Orientation: both Yes',
};
const inTraining = (u, f) => {
  if (!f) return true;
  if (f === 'none') return PREPARATION.some(({ key }) => !u[`${key}Attended`]);
  if (f === 'yes') return PREPARATION.every(({ key }) => u[`${key}Attended`] === 'yes');
  return u[`${f.replace(/-no$/, '')}Attended`] === 'no';
};
const prepCell = (u) => PREPARATION.map(({ key, label }) => {
  const a = answerLabel(u, key);
  return html`<small class="block">${label.replace('SMPW ', '').replace('On-site ', '')}: ${a === 'No' ? html`<span class="tag tag-awaiting">No</span>` : a || '—'}</small>`;
});
import { navigate, refresh } from '../router.js';
import { showPhoto } from './photo.js';
import { consentLabel, consentSummary } from './consent.js';
import { todayManila } from '../shared/dates.js';
import {
  volunteerForm, bindVolunteerForm, readVolunteerForm, showFormErrors, availabilitySummary, STATUS_LABEL, middleInitialOf,
  minorTag, approveAllowed, clientLabel,
} from './forms.js';

// Age groups for the volunteers filter: [label, lowest age, highest age]; 'none' is people with no birthdate.
const AGE_GROUPS = {
  minor: ['Under 18', 0, 17],
  adult: ['18 to 59', 18, 59],
  senior: ['60 and over', 60, Infinity],
  none: ['No birthdate'],
};
const inAgeGroup = (age, group) => {
  if (!group) return true;
  if (group === 'none') return age === null;
  const [, lo, hi] = AGE_GROUPS[group] || [];
  return age !== null && age >= lo && age <= hi;
};

// The locations a person belongs to through their congregation, by name.
const locationNames = (u) => store.congregationLocations(u).map((l) => l.name).join(', ');
// The other locations added for a volunteer personally, by name.
const alsoAt = (u) => (u.extraLocationIds || []).map((id) => store.location(id)?.name).filter(Boolean).join(', ');

export function editVolunteer(u, me, onSaved) {
  const isNew = !u?.id;
  const modal = openModal(isNew ? 'Add volunteer' : `Edit ${u.name}`, html`
    ${volunteerForm(u || { status: 'approved', s73ApprovedDate: todayISO() }, 'manage', me)}
    <div class="actions">
      ${!isNew && me.role === 'admin' && u.id !== me.id && !u.locked ? html`<button class="btn btn-ghost-danger" data-delete>Delete</button><span class="grow"></span>` : ''}
      <button class="btn" data-close>Cancel</button>
      <button class="btn btn-primary" data-save>${isNew ? 'Add volunteer' : 'Save changes'}</button>
    </div>`, { wide: true });
  const form = modal.el.querySelector('#vol-form');
  bindVolunteerForm(form);

  const save = modal.el.querySelector('[data-save]');
  save.addEventListener('click', () => busy(save, async () => {
    const { data, errors } = readVolunteerForm(form, 'manage', u);
    showFormErrors(form, errors);
    if (errors.length) return;
    const r = await store.saveUser({ ...data, id: u?.id });
    if (!r.ok) return showFormErrors(form, [r.error]);
    modal.close();
    toast(isNew ? `${r.user.name} added.` : 'Changes saved.', 'success');
    onSaved?.();
  }));
  modal.el.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!await confirmDialog(`Permanently delete ${u.name}, all their bookings and reports, and their sign-in account?`, { okLabel: 'Delete', danger: true })) return;
    const r = await store.removeUser(u.id);
    // In its own window, not a passing message: nobody should think that everything is gone.
    if (!r.ok) {
      return openModal('Not deleted', html`<p>${r.error}</p>
        <div class="actions"><button class="btn btn-primary" data-close>OK</button></div>`);
    }
    modal.close();
    toast(`${u.name} was deleted${u.email ? ', with their sign-in account' : ''}.`, 'success');
    onSaved?.();
  });
}

export function volunteersView(root, params) {
  const me = store.current();
  const f = { q: params.q || '', status: params.status || '', loc: params.loc || '', age: params.age || '', training: params.training || '', consent: params.consent || '' };
  const now = new Date();
  const today = todayISO();
  const ageOf = (u) => ageOn(u.birthdate, today);
  const monthStart = todayISO().slice(0, 8) + '01';

  const list = store.users()
    .filter((u) => !u.limited)
    .filter((u) => store.canSeeVolunteer(me, u))
    .filter((u) => !f.status || u.status === f.status)
    .filter((u) => !f.loc || store.servesAt(u, f.loc))
    .filter((u) => inAgeGroup(ageOf(u), f.age))
    .filter((u) => inTraining(u, f.training))
    .filter((u) => f.consent !== 'no' || !store.hasAgreed(u))
    .filter((u) => !f.q || `${u.name} ${store.congregationLabel(u.congregation)} ${u.mobile} ${u.email}`.toLowerCase().includes(f.q.toLowerCase()))
    .sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0) || a.name.localeCompare(b.name));

  const stats = (u) => {
    const bs = store.bookingsForUser(u.id);
    const month = bs.filter((b) => b.date >= monthStart && slotStart(b.date, b.slot) <= now);
    return { month: month.length, upcoming: bs.filter((b) => slotStart(b.date, b.slot) > now).length };
  };

  root.innerHTML = String(html`
    <div class="page-head">
      <h1 class="page-title">Volunteers</h1>
      <div class="actions">
        <button class="btn" id="export">Export CSV</button>
        <button class="btn btn-primary" id="add">+ Add volunteer</button>
      </div>
    </div>
    <form class="filters" id="filters">
      <input type="search" name="q" placeholder="Search name, congregation, phone…" value="${f.q}">
      <select name="status">
        <option value="">All statuses</option>
        ${Object.entries(STATUS_LABEL).map(([k, v]) => html`<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`)}
      </select>
      <select name="loc">
        <option value="">All locations</option>
        ${store.locations().map((l) => html`<option value="${l.id}" ${f.loc === l.id ? 'selected' : ''}>${l.name}</option>`)}
      </select>
      <select name="age">
        <option value="">All ages</option>
        ${Object.entries(AGE_GROUPS).map(([k, [label]]) => html`<option value="${k}" ${f.age === k ? 'selected' : ''}>${label}</option>`)}
      </select>
      <select name="training">
        <option value="">Any training answer</option>
        ${Object.entries(TRAINING_FILTER).map(([k, label]) => html`<option value="${k}" ${f.training === k ? 'selected' : ''}>${label}</option>`)}
      </select>
      <select name="consent">
        <option value="">Any privacy consent</option>
        <option value="no" ${f.consent === 'no' ? 'selected' : ''}>Not agreed yet</option>
      </select>
    </form>
    <p class="muted small">${list.length} ${list.length === 1 ? 'person' : 'people'}</p>
    <div class="table-scroll card flush">
      <table class="data-table vol-table">
        <thead><tr><th>Name</th><th>Congregation</th><th></th></tr></thead>
        <tbody>
          ${list.map((u) => {
            const s = stats(u);
            return html`<tr>
              <td><strong>${u.name}</strong>${u.role !== 'volunteer' ? html` <span class="tag">${store.roleLabel(u)}</span>` : ''}${u.status !== 'approved' ? html` <span class="status status-${u.status}">${STATUS_LABEL[u.status] || u.status}</span>` : ''}
                <small class="block">${u.mobile || u.email || ''}</small></td>
              <td>${u.congregation ? store.congregationLabel(u.congregation) : '—'}</td>
              <td class="row-actions">
                ${u.status === 'pending' ? html`<button class="btn btn-sm btn-primary" data-approve="${u.id}">Approve</button>
                  <button class="btn btn-sm" data-decline="${u.id}">Decline</button>` : ''}
                <button class="btn btn-sm" data-edit="${u.id}">Edit</button>
                <button class="chev-btn" data-details="${u.id}" aria-expanded="false" aria-label="Show details" title="Details"><span aria-hidden="true"></span></button>
              </td>
            </tr>
            <tr class="vol-details" data-details-for="${u.id}" hidden>
              <td colspan="3">
                <div class="vol-detail">
                  ${u.photoAt ? html`<div class="photo-frame" data-photo-frame><span class="muted small">Loading…</span></div>` : ''}
                  <dl class="facts">
                    <dt>Status</dt><dd><span class="status status-${u.status}">${STATUS_LABEL[u.status] || u.status}</span>${u.status === 'pending' && u.source === 'self' ? ' · self sign-up' : ''}</dd>
                    <dt>Mobile</dt><dd>${u.mobile || '—'}</dd>
                    <dt>E-mail</dt><dd>${u.email || '—'}</dd>
                    <dt>Age</dt><dd>${ageOf(u) ?? '—'}${minorTag(u)}</dd>
                    <dt>Locations</dt><dd>${locationNames(u) || '—'}${alsoAt(u) ? ` · also ${alsoAt(u)}` : ''}</dd>
                    <dt>Availability</dt><dd>${availabilitySummary(u)}</dd>
                    <dt>Shifts this month</dt><dd>${s.month}</dd>
                    <dt>Upcoming shifts</dt><dd>${s.upcoming}</dd>
                    <dt>Training / Orientation</dt><dd>${prepCell(u)}</dd>
                    <dt>Privacy notice</dt><dd>${consentLabel(u)}</dd>
                    <dt>App</dt><dd>${clientLabel(u) ? `${clientLabel(u)} · last opened ${new Date(u.lastClient.at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : '—'}</dd>
                  </dl>
                </div>
              </td>
            </tr>`;
          })}
        </tbody>
      </table>
      ${list.length ? '' : html`<p class="muted pad">No volunteers match these filters.</p>`}
    </div>`);

  const filters = root.querySelector('#filters');
  const apply = () => {
    const fd = new FormData(filters);
    navigate('volunteers', Object.fromEntries([...fd].filter(([, v]) => v)));
  };
  filters.addEventListener('change', apply);
  filters.addEventListener('submit', (e) => { e.preventDefault(); apply(); });

  root.querySelector('#add').addEventListener('click', () => editVolunteer(null, me, refresh));
  root.querySelector('#export').addEventListener('click', async () => {
    await store.loadBookingsFrom('2000-01-01'); // the hours column counts every past shift
    const rows = [['Last name', 'First name', 'M.I.', 'Congregation', 'Locations', 'Status', 'Mobile', 'E-mail', 'Gender', 'Birthdate', 'Age', 'Serving as', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Saturdays/month', 'Sundays/month', 'S-73 approved', 'Hours (all time)', ...PREPARATION.flatMap((p) => [p.label, `${p.label} date`]), 'Privacy notice agreed', 'App', 'App last opened']];
    for (const u of list) {
      const hours = store.bookingsForUser(u.id).filter((b) => slotStart(b.date, b.slot) <= now).reduce((s, b) => s + slotHours(b.slot), 0);
      const a = u.availability || {};
      rows.push([u.lastName, u.firstName, middleInitialOf(u), u.congregation, [locationNames(u), alsoAt(u)].filter(Boolean).join('; '), u.status, u.mobile, u.email, u.gender, u.birthdate, ageOf(u),
        (u.servingAs || []).join('; '), a.mon, a.tue, a.wed, a.thu, a.fri, u.weekendSat, u.weekendSun, u.s73ApprovedDate, hours, ...PREPARATION.flatMap(({ key }) => [{ yes: 'Yes', no: 'No' }[u[`${key}Attended`]] || '', u[`${key}Date`] || '']), store.hasAgreed(u) ? todayManila(Date.parse(u.consentAt)) : 'Not agreed yet', clientLabel(u), u.lastClient?.at?.slice(0, 10) || '']);
    }
    download(`smpw-volunteers-${todayISO()}.csv`, toCSV(rows), 'text/csv');
  });
  root.querySelector('.data-table').addEventListener('click', async (e) => {
    const t = e.target;
    // Details: the rest of what is known about the person, under their row.
    const dt = t.closest('[data-details]');
    if (dt) {
      const row = root.querySelector(`[data-details-for="${dt.dataset.details}"]`);
      row.hidden = !row.hidden;
      dt.setAttribute('aria-expanded', String(!row.hidden));
      dt.setAttribute('aria-label', row.hidden ? 'Show details' : 'Hide details');
      const frame = row.querySelector('[data-photo-frame]');
      if (frame && !row.hidden && !frame.dataset.loaded) {
        frame.dataset.loaded = '1';
        showPhoto(frame, await store.photo(store.user(dt.dataset.details)));
      }
      return;
    }
    const ed = t.closest('[data-edit]');
    if (ed) return editVolunteer(store.user(ed.dataset.edit), me, refresh);
    const ap = t.closest('[data-approve]');
    if (ap) {
      if (!(await approveAllowed(store.user(ap.dataset.approve)))) return;
      ap.disabled = true;
      const r = await store.setStatus(ap.dataset.approve, 'approved');
      toast(r.ok ? `${r.user.name} approved and notified.` : r.error, r.ok ? 'success' : 'error');
      return refresh();
    }
    const de = t.closest('[data-decline]');
    if (de && await confirmDialog(`Decline ${store.user(de.dataset.decline).name}?`, { okLabel: 'Decline', danger: true })) {
      const r = await store.setStatus(de.dataset.decline, 'declined');
      if (!r.ok) toast(r.error, 'error');
      refresh();
    }
  });
}

export function profileView(root) {
  const me = store.current();
  root.innerHTML = String(html`
    <h1 class="page-title">My profile</h1>
    <div class="card">
      <div class="profile-status">
        <span class="status status-${me.status}">${STATUS_LABEL[me.status] || me.status}</span>
        <span class="muted">${store.roleLabel(me)}${locationNames(me) ? ` · ${store.congregationLocations(me).length > 1 ? 'Locations' : 'Location'}: ${locationNames(me)}` : ''}${alsoAt(me) ? ` · Also serves at: ${alsoAt(me)}` : ''}</span>
      </div>
      ${volunteerForm(me, 'profile', me)}
      <div class="actions"><button class="btn btn-primary" id="save">Save changes</button></div>
    </div>
    ${consentSummary(me)}`);
  const form = root.querySelector('#vol-form');
  bindVolunteerForm(form);
  const save = root.querySelector('#save');
  save.addEventListener('click', () => busy(save, async () => {
    const { data, errors } = readVolunteerForm(form, 'profile', me);
    showFormErrors(form, errors);
    if (errors.length) return;
    const r = await store.saveUser({ ...data, id: me.id });
    if (!r.ok) return showFormErrors(form, [r.error]);
    toast('Profile saved.', 'success');
    refresh();
  }));
}
