import { html, openModal, toast, confirmDialog, download, toCSV, todayISO, slotStart, slotHours } from '../utils.js';
import { store } from '../store.js';
import { navigate, refresh } from '../router.js';
import {
  volunteerForm, bindVolunteerForm, readVolunteerForm, showFormErrors, availabilitySummary, STATUS_LABEL, middleInitialOf, S73_STATUS,
} from './forms.js';

const ROLE_LABEL = { admin: 'Coordinator', keyman: 'Key person', volunteer: 'Volunteer' };

export function editVolunteer(u, me, onSaved) {
  const isNew = !u?.id;
  const modal = openModal(isNew ? 'Add approved volunteer' : `Edit ${u.name}`, html`
    ${volunteerForm(u || { status: 'approved', s73ApprovedDate: todayISO() }, 'manage', me)}
    <div class="actions">
      ${!isNew && me.role === 'admin' && u.id !== me.id ? html`<button class="btn btn-ghost-danger" data-delete>Delete</button><span class="grow"></span>` : ''}
      <button class="btn" data-close>Cancel</button>
      <button class="btn btn-primary" data-save>${isNew ? 'Add volunteer' : 'Save changes'}</button>
    </div>`, { wide: true });
  const form = modal.el.querySelector('#vol-form');
  bindVolunteerForm(form);

  modal.el.querySelector('[data-save]').addEventListener('click', () => {
    const { data, errors } = readVolunteerForm(form, 'manage', u);
    showFormErrors(form, errors);
    if (errors.length) return;
    const before = u?.status;
    const saved = store.saveUser({ ...(u || { source: 'keyman' }), ...data, id: u?.id });
    if (saved.status === 'approved' && before !== 'approved') store.setStatus(saved.id, 'approved', me);
    else if (saved.status !== before && ['inactive', 'declined'].includes(saved.status)) store.setStatus(saved.id, saved.status, me);
    modal.close();
    toast(isNew ? `${saved.name} added.` : 'Changes saved.', 'success');
    onSaved?.();
  });
  modal.el.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!await confirmDialog(`Permanently delete ${u.name} and all their bookings?`, { okLabel: 'Delete', danger: true })) return;
    store.removeUser(u.id);
    modal.close();
    toast('Volunteer deleted.', 'success');
    onSaved?.();
  });
}

export function volunteersView(root, params) {
  const me = store.current();
  const f = { q: params.q || '', status: params.status || '', loc: params.loc || '' };
  const now = new Date();
  const monthStart = todayISO().slice(0, 8) + '01';

  const list = store.volunteers()
    .filter((u) => store.canSeeVolunteer(me, u))
    .filter((u) => !f.status || u.status === f.status)
    .filter((u) => !f.loc || u.homeLocationId === f.loc)
    .filter((u) => !f.q || `${u.name} ${u.congregation} ${u.mobile} ${u.email}`.toLowerCase().includes(f.q.toLowerCase()))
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
        <option value="">All home locations</option>
        ${store.locations().map((l) => html`<option value="${l.id}" ${f.loc === l.id ? 'selected' : ''}>${l.name}</option>`)}
      </select>
    </form>
    <p class="muted small">${list.length} ${list.length === 1 ? 'person' : 'people'}</p>
    <div class="table-scroll card flush">
      <table class="data-table">
        <thead><tr><th>Name</th><th>Congregation</th><th>Home location</th><th>Status</th><th>Availability</th><th class="num">Shifts this month</th><th class="num">Upcoming</th><th></th></tr></thead>
        <tbody>
          ${list.map((u) => {
            const s = stats(u);
            return html`<tr>
              <td><strong>${u.name}</strong>${u.role !== 'volunteer' ? html` <span class="tag">${ROLE_LABEL[u.role]}</span>` : ''}
                <small class="block">${u.mobile || u.email || ''}</small></td>
              <td>${u.congregation || '—'}</td>
              <td>${store.location(u.homeLocationId)?.name || '—'}</td>
              <td><span class="status status-${u.status}">${STATUS_LABEL[u.status] || u.status}</span>
                ${u.status === 'pending' && u.source === 'self' ? html`<small class="block">self sign-up</small>` : ''}
                ${u.role === 'volunteer' && u.status !== 'approved' ? html`<small class="block">S-73: ${S73_STATUS[u.s73Status] ? u.s73Status.replace('-', ' ') : 'not stated'}</small>` : ''}</td>
              <td><small>${availabilitySummary(u)}</small></td>
              <td class="num">${s.month}</td>
              <td class="num">${s.upcoming}</td>
              <td class="row-actions">
                ${u.status === 'pending' ? html`<button class="btn btn-sm btn-primary" data-approve="${u.id}">Approve</button>
                  <button class="btn btn-sm" data-decline="${u.id}">Decline</button>` : ''}
                <button class="btn btn-sm" data-edit="${u.id}">Edit</button>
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
  root.querySelector('#export').addEventListener('click', () => {
    const rows = [['Last name', 'First name', 'M.I.', 'Congregation', 'Home location', 'Status', 'Mobile', 'E-mail', 'Gender', 'Languages', 'Serving as', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Saturdays/month', 'Sundays/month', 'S-73 approved', 'Hours (all time)']];
    for (const u of list) {
      const hours = store.bookingsForUser(u.id).filter((b) => slotStart(b.date, b.slot) <= now).reduce((s, b) => s + slotHours(b.slot), 0);
      const a = u.availability || {};
      rows.push([u.lastName, u.firstName, middleInitialOf(u), u.congregation, store.location(u.homeLocationId)?.name, u.status, u.mobile, u.email, u.gender,
        u.languages, (u.servingAs || []).join('; '), a.mon, a.tue, a.wed, a.thu, a.fri, u.weekendSat, u.weekendSun, u.s73ApprovedDate, hours]);
    }
    download(`smpw-volunteers-${todayISO()}.csv`, toCSV(rows), 'text/csv');
  });
  root.querySelector('.data-table').addEventListener('click', async (e) => {
    const t = e.target;
    const ed = t.closest('[data-edit]');
    if (ed) return editVolunteer(store.user(ed.dataset.edit), me, refresh);
    const ap = t.closest('[data-approve]');
    if (ap) {
      store.setStatus(ap.dataset.approve, 'approved', me);
      toast(`${store.user(ap.dataset.approve).name} approved and notified.`, 'success');
      return refresh();
    }
    const de = t.closest('[data-decline]');
    if (de && await confirmDialog(`Decline the sign-up from ${store.user(de.dataset.decline).name}?`, { okLabel: 'Decline', danger: true })) {
      store.setStatus(de.dataset.decline, 'declined', me);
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
        <span class="muted">${ROLE_LABEL[me.role]}${me.homeLocationId ? ` · Home location: ${store.location(me.homeLocationId)?.name}` : ''}</span>
      </div>
      ${volunteerForm(me, 'profile', me)}
      <div class="actions"><button class="btn btn-primary" id="save">Save changes</button></div>
    </div>`);
  const form = root.querySelector('#vol-form');
  bindVolunteerForm(form);
  root.querySelector('#save').addEventListener('click', () => {
    const { data, errors } = readVolunteerForm(form, 'profile', me);
    showFormErrors(form, errors);
    if (errors.length) return;
    store.saveUser({ ...me, ...data, id: me.id });
    toast('Profile saved.', 'success');
    refresh();
  });
}
