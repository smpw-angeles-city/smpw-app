// Notifications, directory and settings views.
import { html, timeAgo, toast, confirmDialog, download, todayISO } from '../utils.js';
import { store } from '../store.js';
import { refresh, navigate } from '../router.js';

export function notificationsView(root) {
  const me = store.current();
  const list = store.notificationsFor(me.id);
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
    <p class="hint">In this concept, notifications appear inside the app. The production version can also send them by e-mail, SMS or phone push notification.</p>`);
  // Mark as read after showing the unread highlight.
  setTimeout(() => store.markAllRead(me.id), 1500);
}

export function directoryView(root) {
  const locs = store.locations();
  root.innerHTML = String(html`
    <h1 class="page-title">Directory</h1>
    <section class="card">
      <h2>Key persons &amp; areas</h2>
      <div class="table-scroll">
        <table class="data-table directory">
          <thead><tr><th>Location</th><th>Key person</th><th>Congregations</th></tr></thead>
          <tbody>${locs.map((l) => html`<tr>
            <td><a href="#/schedule?loc=${l.id}"><strong>${l.name}</strong></a></td>
            <td>${l.keyPersons.join(' & ')}</td>
            <td>${l.openToAll ? (l.notes || 'All congregations') : html`${l.congregations.join(', ')} <small class="muted">(${l.congregations.length})</small>`}</td>
          </tr>`)}</tbody>
        </table>
      </div>
      <p class="muted small">Total congregations: ${locs.reduce((s, l) => s + l.congregations.length, 0)}</p>
    </section>
    <section class="card">
      <h2>Committee</h2>
      <div class="committee">
        ${store.committee.map((c) => html`<div class="committee-group"><h3>${c.role}</h3><ul>${c.people.map((p) => html`<li>${p}</li>`)}</ul></div>`)}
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
      <h2>Demo data</h2>
      <p class="muted">Everything in this concept is stored in this browser only. Export a copy to move it to another device or to keep a backup.</p>
      <div class="actions wrap left">
        <button class="btn" id="export">Export data (JSON)</button>
        <label class="btn file-btn">Import data…<input type="file" id="import" accept="application/json,.json" hidden></label>
        <button class="btn btn-ghost-danger" id="reset">Reset to sample data</button>
      </div>
    </section>`);

  root.querySelector('#rules').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    store.updateSettings({
      allowAnyLocation: !!fd.get('allowAnyLocation'),
      maxShiftsPerWeek: Math.max(0, Number(fd.get('maxShiftsPerWeek')) || 0),
      bookingWindowDays: Math.max(1, Number(fd.get('bookingWindowDays')) || 60),
      cancelCutoffHours: Math.max(0, Number(fd.get('cancelCutoffHours')) || 0),
    });
    toast('Booking rules saved.', 'success');
  });
  root.querySelector('#export').addEventListener('click', () =>
    download(`smpw-data-${todayISO()}.json`, store.exportJSON(), 'application/json'));
  root.querySelector('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      store.importJSON(await file.text());
      toast('Data imported.', 'success');
      if (!store.current()) navigate('login');
      else refresh();
    } catch (err) {
      toast(err.message || 'Import failed.', 'error');
    }
  });
  root.querySelector('#reset').addEventListener('click', async () => {
    if (!await confirmDialog('Replace all data in this browser with fresh sample data? This cannot be undone.', { okLabel: 'Reset', danger: true })) return;
    store.reset();
    store.logout();
    navigate('login');
  });
}
