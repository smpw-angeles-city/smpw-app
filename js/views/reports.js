import { html, toISO, fromISO, slotHours, slotLabel, slotStart, download, toCSV, fmtDate } from '../utils.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { REPORT_LABEL } from '../shared/rules.js';

export function reportsView(root, params) {
  const me = store.current();
  const month = /^\d{4}-\d{2}$/.test(params.month || '') ? params.month : toISO(new Date()).slice(0, 7);
  const from = `${month}-01`;
  const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0);
  const to = toISO(last);
  const locs = me.role === 'admin' ? store.locations() : store.locations().filter((l) => me.locationIds?.includes(l.id));
  const now = new Date();

  const rows = locs.map((loc) => {
    const shifts = store.shiftsBetween(loc, from, to);
    let staffed = 0; let partial = 0; let empty = 0; let hours = 0; let bookings = 0; let placements = 0;
    for (const s of shifts) {
      const team = store.shiftTeam(loc.id, s.date, s.slot);
      const n = team.length;
      placements += team.reduce((sum, b) => sum + (b.placements || 0), 0);
      if (n >= s.minPerShift) staffed++;
      else if (n) partial++;
      else empty++;
      bookings += n;
      hours += n * slotHours(s.slot);
    }
    return { loc, total: shifts.length, staffed, partial, empty, hours, bookings, placements, pct: shifts.length ? Math.round((staffed / shifts.length) * 100) : 0 };
  });

  const locIds = new Set(locs.map((l) => l.id));
  const monthBookings = store.bookingsBetween(from, to).filter((b) => locIds.has(b.locationId));
  const byPerson = new Map();
  const byCong = new Map();
  for (const b of monthBookings) {
    const u = store.user(b.userId);
    if (!u) continue;
    const h = slotHours(b.slot);
    const p = byPerson.get(u.id) || { u, shifts: 0, hours: 0 };
    p.shifts++; p.hours += h;
    byPerson.set(u.id, p);
    const key = u.congregation || '(none)';
    const c = byCong.get(key) || { name: u.congregation ? store.congregationLabel(u.congregation) : key, people: new Set(), hours: 0 };
    c.people.add(u.id); c.hours += h;
    byCong.set(key, c);
  }
  const people = [...byPerson.values()].sort((a, b) => b.hours - a.hours);
  // Incidents first, then concerns, then experiences; newest first within each.
  const rank = { incident: 0, concern: 1, experience: 2 };
  const experiences = monthBookings.flatMap((b) => (b.reports || []).map((r) => ({ b, r }))).sort((a, c) =>
    rank[a.r.kind] - rank[c.r.kind] || (c.b.date + c.b.slot).localeCompare(a.b.date + a.b.slot) || c.r.at.localeCompare(a.r.at));
  const congs = [...byCong.values()].sort((a, b) => b.hours - a.hours);
  const totals = rows.reduce((t, r) => ({ total: t.total + r.total, staffed: t.staffed + r.staffed, hours: t.hours + r.hours, placements: t.placements + r.placements }), { total: 0, staffed: 0, hours: 0, placements: 0 });
  const monthLabel = fromISO(from).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });

  root.innerHTML = String(html`
    <div class="page-head">
      <h1 class="page-title keep">Reports · ${monthLabel}</h1>
      <div class="actions">
        <input type="month" id="month" value="${month}" aria-label="Month">
        <button class="btn" id="csv">Export bookings CSV</button>
        <button class="btn" onclick="window.print()">Print</button>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="kpi-value">${totals.total ? Math.round((totals.staffed / totals.total) * 100) : 0}%</div><div class="kpi-label">Shifts staffed</div><div class="kpi-sub">${totals.staffed} of ${totals.total}</div></div>
      <div class="kpi"><div class="kpi-value">${monthBookings.length}</div><div class="kpi-label">Bookings</div></div>
      <div class="kpi"><div class="kpi-value">${totals.hours}</div><div class="kpi-label">Volunteer hours</div></div>
      <div class="kpi"><div class="kpi-value">${people.length}</div><div class="kpi-label">Publishers who served</div></div>
    </div>

    <section class="card">
      <h2>Coverage by location</h2>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Location</th><th class="num">Shifts</th><th class="num">Staffed</th><th class="num">Short</th><th class="num">Empty</th><th class="num">Hours</th><th class="num">Total placements</th><th style="min-width:160px">Coverage</th></tr></thead>
          <tbody>${rows.map((r) => html`<tr>
            <td><a href="#/schedule?loc=${r.loc.id}&week=${from}">${r.loc.name}</a></td>
            <td class="num">${r.total}</td><td class="num">${r.staffed}</td><td class="num">${r.partial}</td><td class="num">${r.empty}</td><td class="num">${r.hours}</td><td class="num">${r.placements}</td>
            <td><div class="bar-row"><div class="bar"><span style="width:${r.pct}%"></span></div><span class="num">${r.pct}%</span></div></td>
          </tr>`)}</tbody>
        </table>
      </div>
      <p class="hint">“Staffed” means the shift reached the location's minimum team size. Closed dates are excluded. Total placements are what the volunteers entered in their duty reports: ${totals.placements} this month.</p>
    </section>

    <div class="grid-2 align-start">
      <section class="card">
        <h2>Publishers</h2>
        ${people.length ? html`<div class="table-scroll"><table class="data-table">
          <thead><tr><th>Name</th><th>Congregation</th><th class="num">Shifts</th><th class="num">Hours</th></tr></thead>
          <tbody>${people.map((p) => html`<tr><td>${p.u.name}</td><td>${p.u.congregation ? store.congregationLabel(p.u.congregation) : '—'}</td><td class="num">${p.shifts}</td><td class="num">${p.hours}</td></tr>`)}</tbody>
        </table></div>` : html`<p class="muted">No bookings this month.</p>`}
      </section>
      <section class="card">
        <h2>Congregations</h2>
        ${congs.length ? html`<div class="table-scroll"><table class="data-table">
          <thead><tr><th>Congregation</th><th class="num">Publishers</th><th class="num">Hours</th></tr></thead>
          <tbody>${congs.map((c) => html`<tr><td>${c.name}</td><td class="num">${c.people.size}</td><td class="num">${c.hours}</td></tr>`)}</tbody>
        </table></div>` : html`<p class="muted">No bookings this month.</p>`}
      </section>
    </div>

    <section class="card">
      <h2>Duty reports</h2>
      ${experiences.length ? html`<ul class="experience-list">
        ${experiences.map(({ b, r }) => html`<li>
          <span class="tag tag-${r.kind}">${REPORT_LABEL[r.kind]}</span>
          <strong>${store.user(b.userId)?.name || 'Volunteer'}</strong>
          <small class="muted"> · ${store.location(b.locationId)?.name} · ${fmtDate(b.date)} · ${slotLabel(b.slot)}</small>
          <p>${r.text}</p>
        </li>`)}
      </ul>` : html`<p class="muted">No reports were written this month.</p>`}
    </section>`);

  root.querySelector('#month').addEventListener('change', (e) => e.target.value && navigate('reports', { month: e.target.value }));
  root.querySelector('#csv').addEventListener('click', () => {
    const out = [['Date', 'Day', 'Time', 'Location', 'Publisher', 'Congregation', 'Hours', 'Status', 'Placements']];
    for (const b of [...monthBookings].sort((a, c) => (a.date + a.slot).localeCompare(c.date + c.slot))) {
      const u = store.user(b.userId);
      out.push([b.date, fmtDate(b.date, { weekday: 'short' }), slotLabel(b.slot), store.location(b.locationId)?.name, u?.name, u?.congregation,
        slotHours(b.slot), slotStart(b.date, b.slot) <= now ? 'completed' : 'scheduled', b.placements ?? '']);
    }
    download(`smpw-bookings-${month}.csv`, toCSV(out), 'text/csv');
  });
}
