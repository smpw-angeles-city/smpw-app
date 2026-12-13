// Congregations, for coordinators: the list people choose from at sign-up, which location each belongs to,
// and each one's number and jwpub.org e-mail address.
import { html, openModal, toast, confirmDialog, busy } from '../utils.js';
import { store } from '../store.js';
import { refresh } from '../router.js';

const membersOf = (name) => store.users().filter((u) => u.congregation === name).length;

function editCongregation(c) {
  const isNew = !c;
  const cong = c || { name: '', city: '', section: '', number: '', email: '', active: true };
  const home = isNew ? null : store.locationOf(cong.name);
  const members = isNew ? 0 : membersOf(cong.name);
  const modal = openModal(isNew ? 'Add congregation' : `Edit ${cong.name}`, html`
    <form class="form" id="cong-form" novalidate>
      <label>Name *<input name="name" required value="${cong.name}" placeholder="e.g. Riverside - Angeles City PAM"></label>
      <div class="grid-2">
        <label>City<input name="city" value="${cong.city}" placeholder="e.g. Angeles City (PAM-PHL)"></label>
        <label>Circuit section<input name="section" list="cong-sections" value="${cong.section}" placeholder="e.g. PM-01">
          <datalist id="cong-sections">${store.sections().filter(Boolean).map((s) => html`<option value="${s}"></option>`)}</datalist></label>
      </div>
      <div class="grid-2">
        <label>Congregation number<input name="number" inputmode="numeric" value="${cong.number || ''}"></label>
        <label>E-mail (jwpub.org)<input name="email" type="email" value="${cong.email || ''}"></label>
      </div>
      <label>SMPW location
        <select name="locationId">
          <option value="">None: its volunteers go to the open-to-all location</option>
          ${store.locations({ includeInactive: true }).filter((l) => !l.openToAll).map((l) => html`<option value="${l.id}" ${home?.id === l.id ? 'selected' : ''}>${l.name}</option>`)}
        </select>
        <small class="muted">Its volunteers' home location. Changing it moves them.</small>
      </label>
      <label class="inline"><input type="checkbox" name="active" ${cong.active !== false ? 'checked' : ''}> Open for sign-up (shown in the congregation list)</label>
      ${isNew ? '' : html`<p class="hint">${members ? `${members} ${members === 1 ? 'person belongs' : 'people belong'} to this congregation. Renaming it moves them too.` : 'Nobody belongs to this congregation yet.'}</p>`}
      <p class="form-error" role="alert" hidden></p>
    </form>
    <div class="actions">
      ${isNew ? '' : html`<button class="btn btn-ghost-danger" data-remove>Remove</button><span class="grow"></span>`}
      <button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>
    </div>`, { wide: true });

  const form = modal.el.querySelector('#cong-form');
  const box = form.querySelector('.form-error');
  const showError = (msg) => {
    box.hidden = !msg;
    box.textContent = msg || '';
  };

  const save = modal.el.querySelector('[data-save]');
  save.addEventListener('click', () => busy(save, async () => {
    const fd = new FormData(form);
    const get = (k) => String(fd.get(k) ?? '').trim();
    const data = {
      id: cong.id, name: get('name'), city: get('city'), section: get('section'), number: get('number'), email: get('email'),
      locationId: get('locationId'), active: !!fd.get('active'),
    };
    if (!data.name) return showError('Enter the congregation name.');
    const r = await store.saveCongregation(data);
    if (!r.ok) return showError(r.error);
    modal.close();
    toast('Congregation saved.', 'success');
    refresh();
  }));

  const remove = modal.el.querySelector('[data-remove]');
  remove?.addEventListener('click', async () => {
    if (members) return showError(`${members} ${members === 1 ? 'person belongs' : 'people belong'} to this congregation. Move them to another congregation first, or untick "Open for sign-up" to hide it.`);
    if (!await confirmDialog(`Remove ${cong.name}?`, { okLabel: 'Remove', danger: true })) return;
    await busy(remove, async () => {
      const r = await store.removeCongregation(cong.id);
      if (!r.ok) return showError(r.error);
      modal.close();
      toast('Congregation removed.', 'success');
      refresh();
    });
  });
}

export function congregationsView(root) {
  const list = store.congregations({ includeInactive: true });
  root.innerHTML = String(html`
    <div class="page-head">
      <h1 class="page-title">Congregations</h1>
      <button class="btn btn-primary" id="add">+ Add congregation</button>
    </div>
    <section class="card">
      <p class="muted">The congregations volunteers choose from, by circuit section. Each belongs to one SMPW location, its volunteers' home location.
        Numbers and e-mail addresses are for coordinators only, for writing from your jwpub.org account.</p>
      <form class="filters" id="filter"><input name="q" type="search" placeholder="Search congregations" aria-label="Search congregations"></form>
      <div class="table-scroll">
        <table class="data-table cong-table">
          <thead><tr><th>Section</th><th>Congregation</th><th>City</th><th>Location</th><th class="num">People</th><th class="num">Number</th><th>E-mail</th><th></th></tr></thead>
          <tbody>${list.map((c) => html`<tr>
            <td>${c.section || '—'}</td>
            <td><strong>${c.name.replace(/\s+-\s+.*$/, '')}</strong>${c.active === false ? html` <span class="tag">hidden from sign-up</span>` : ''}</td>
            <td>${c.city || '—'}</td>
            <td>${store.locationOf(c.name)?.name || html`<span class="muted">Open-to-all</span>`}</td>
            <td class="num">${membersOf(c.name)}</td>
            <td class="num">${c.number || '—'}</td>
            <td>${c.email ? html`<a href="mailto:${c.email}">${c.email}</a>` : '—'}</td>
            <td><button class="btn btn-sm" data-edit="${c.id}">Edit</button></td>
          </tr>`)}</tbody>
        </table>
      </div>
    </section>`);

  root.querySelector('#add').addEventListener('click', () => editCongregation(null));
  root.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) editCongregation(store.congregations({ includeInactive: true }).find((c) => c.id === ed.dataset.edit));
  });
  const filter = root.querySelector('#filter');
  filter.addEventListener('submit', (e) => e.preventDefault());
  filter.q.addEventListener('input', () => {
    const term = filter.q.value.toLowerCase();
    root.querySelectorAll('.cong-table tbody tr').forEach((tr) => { tr.hidden = !!term && !tr.textContent.toLowerCase().includes(term); });
  });
}
