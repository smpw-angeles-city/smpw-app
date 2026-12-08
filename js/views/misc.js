// Notifications, directory and settings views.
import { html, timeAgo, toast, confirmDialog, download, todayISO } from '../utils.js';
import { store } from '../store.js';
import { refresh, navigate } from '../router.js';
import { CONGREGATIONS } from '../shared/congregations.js';

export function notificationsView(root) {
  const me = store.current();
  const list = store.notifications();
  root.innerHTML = String(html`
    <div class="page-head"><h1 class="page-title">Notifications</h1></div>
    <section class="card flush">
      ${list.length ? html`<ul class="notif-list">
        ${list.map((n) => html`<li class="${n.read ? '' : 'unread'}">
          ${n.link ? html`<a href="#/${n.link}">${n.text}</a>` : html`<span>${n.text}</span>`}
          <small>${timeAgo(n.createdAt)}</small>
        </li>`)}
      </ul>` : html`<p class="muted pad">No notifications yet.</p>`}
    </section>
    <p class="hint">Notifications appear here, inside the app.</p>`);
  // Mark as read after showing the unread highlight.
  setTimeout(() => store.current()?.id === me.id && store.markAllRead(), 1500);
}

export function directoryView(root) {
  const locs = store.locations();
  root.innerHTML = String(html`
    <h1 class="page-title">Directory</h1>
    <section class="card">
      <div class="table-scroll">
        <table class="data-table directory">
          <thead><tr><th>Location</th><th>Location Keyman</th><th>Contact number</th></tr></thead>
          <tbody>${locs.map((l) => {
            // Location Keymen with an account, else the names typed on the location.
            const people = l.contacts?.length ? l.contacts : l.keyPersons.map((name) => ({ name, mobile: '' }));
            return html`<tr>
              <td><a href="#/schedule?loc=${l.id}"><strong>${l.name}</strong></a></td>
              <td>${people.map((p) => html`<div>${p.name}</div>`)}</td>
              <td>${people.map((p) => html`<div>${p.mobile ? html`<a href="tel:${p.mobile.replace(/\s/g, '')}">${p.mobile}</a>` : '—'}</div>`)}</td>
            </tr>`;
          })}</tbody>
        </table>
      </div>
    </section>`);
}

export function settingsView(root) {
  const s = store.settings;
  root.innerHTML = String(html`
    <h1 class="page-title">Settings</h1>
    <section class="card">
      <h2>Booking rules</h2>
      <form class="form" id="rules">
        <label class="inline"><input type="checkbox" name="selfBooking" ${s.selfBooking ? 'checked' : ''}>
          Volunteers may book open shifts themselves (otherwise only Location Keymen and coordinators schedule)</label>
        <p class="hint">The rules below apply only when volunteers book for themselves, except the self-cancel cut-off.</p>
        <label class="inline"><input type="checkbox" name="allowAnyLocation" ${s.allowAnyLocation ? 'checked' : ''}>
          Volunteers may book any location (otherwise only their congregation's location and New Clark City)</label>
        <div class="grid-3">
          <label>Max shifts per volunteer per week (0 = no limit)<input type="number" name="maxShiftsPerWeek" min="0" max="21" value="${s.maxShiftsPerWeek}"></label>
          <label>Booking window (days ahead)<input type="number" name="bookingWindowDays" min="1" max="365" value="${s.bookingWindowDays}"></label>
          <label>Self-cancel cut-off (hours before)<input type="number" name="cancelCutoffHours" min="0" max="168" value="${s.cancelCutoffHours}"></label>
        </div>
        <div class="actions"><button class="btn btn-primary">Save rules</button></div>
      </form>
    </section>
    <section class="card">
      <h2>Congregations</h2>
      <p class="muted">The official list, by circuit section. Numbers and e-mail addresses are for coordinators only, for writing from your jwpub.org account.</p>
      <div class="table-scroll">
        <table class="data-table cong-table">
          <thead><tr><th>Section</th><th>Congregation</th><th>City</th><th class="num">Number</th><th>E-mail</th></tr></thead>
          <tbody>${CONGREGATIONS.map((c) => {
            const k = store.congregationContacts()[c.name] || {};
            return html`<tr><td>${c.section}</td><td>${c.name.replace(/\s+-\s+.*$/, '')}</td><td>${c.city}</td>
              <td class="num">${k.number || '—'}</td><td>${k.email ? html`<a href="mailto:${k.email}">${k.email}</a>` : '—'}</td></tr>`;
          })}</tbody>
        </table>
      </div>
    </section>
    ${store.demo ? html`<section class="card">
      <h2>Demo data</h2>
      <p class="muted">Everything in this concept is stored in this browser only. Export a copy to move it to another device or to keep a backup.</p>
      <div class="actions wrap left">
        <button class="btn" id="export">Export data (JSON)</button>
        <label class="btn file-btn">Import data…<input type="file" id="import" accept="application/json,.json" hidden></label>
        <button class="btn btn-ghost-danger" id="reset">Reset to sample data</button>
      </div>
    </section>` : ''}`);

  root.querySelector('#rules').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const r = await store.updateSettings({
      selfBooking: !!fd.get('selfBooking'),
      allowAnyLocation: !!fd.get('allowAnyLocation'),
      maxShiftsPerWeek: Math.max(0, Number(fd.get('maxShiftsPerWeek')) || 0),
      bookingWindowDays: Math.max(1, Number(fd.get('bookingWindowDays')) || 60),
      cancelCutoffHours: Math.max(0, Number(fd.get('cancelCutoffHours')) || 0),
    });
    toast(r.ok ? 'Booking rules saved.' : r.error, r.ok ? 'success' : 'error');
  });
  if (!store.demo) return;
  root.querySelector('#export').addEventListener('click', () =>
    download(`smpw-data-${todayISO()}.json`, store.exportJSON(), 'application/json'));
  root.querySelector('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      await store.importJSON(await file.text());
      toast('Data imported.', 'success');
      if (!store.current()) navigate('login');
      else refresh();
    } catch (err) {
      toast(err.message || 'Import failed.', 'error');
    }
  });
  root.querySelector('#reset').addEventListener('click', async () => {
    if (!await confirmDialog('Replace all data in this browser with fresh sample data? This cannot be undone.', { okLabel: 'Reset', danger: true })) return;
    await store.reset();
    navigate('login');
  });
}
