import { html, raw, initials, toISO, fromISO, startOfWeek, openModal } from './utils.js';
import { store, platform } from './store.js';
import { needsTrainingAnswer, openTrainingPrompt } from './views/training.js';
import { startPush } from './push.js';
import { startLinks } from './links.js';
import { startRouter, parseHash, navigate, refresh } from './router.js';
import { loginView } from './views/login.js';
import { consentView } from './views/consent.js';
import { dashboardView } from './views/dashboard.js';
import { scheduleView } from './views/schedule.js';
import { myShiftsView } from './views/myshifts.js';
import { volunteersView, profileView } from './views/volunteers.js';
import { locationsView } from './views/locations.js';
import { congregationsView } from './views/congregations.js';
import { reportsView } from './views/reports.js';
import { notificationsView, directoryView, settingsView } from './views/misc.js';

const ICONS = {
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  calendar: 'M7 2v3M17 2v3M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  check: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  pin: 'M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  chart: 'M3 3v18h18M8 17V11M13 17V7M18 17v-4',
  hall: 'M2 21h20M4 21V9l8-5 8 5v12M9 21v-5h6v5M8 12h2M14 12h2',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  menu: 'M3 6h18M3 12h18M3 18h18',
  more: 'M4.5 12h1M11.5 12h1M18.5 12h1',
  chevron: 'M9 6l6 6-6 6',
};
const icon = (name) => raw(`<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);

const ALL = ['admin', 'keyman', 'volunteer'];
const STAFF = ['admin', 'keyman'];
// pendingOk: visible to accounts that are not yet approved.
const ROUTES = {
  dashboard: { label: 'Dashboard', icon: 'home', roles: ALL, view: dashboardView, pendingOk: true },
  schedule: { label: 'Schedule', icon: 'calendar', roles: ALL, view: scheduleView, pendingOk: true },
  'my-shifts': { label: 'My Shifts', icon: 'check', roles: ALL, view: myShiftsView },
  volunteers: { label: 'Volunteers', icon: 'users', roles: STAFF, view: volunteersView },
  locations: { label: 'Locations', icon: 'pin', roles: STAFF, view: locationsView },
  congregations: { label: 'Congregations', icon: 'hall', roles: ['admin'], view: congregationsView },
  reports: { label: 'Reports', icon: 'chart', roles: STAFF, view: reportsView },
  notifications: { label: 'Notifications', icon: 'bell', roles: ALL, view: notificationsView, pendingOk: true },
  directory: { label: 'Directory', icon: 'book', roles: ALL, view: directoryView, pendingOk: true },
  profile: { label: 'My Profile', icon: 'user', roles: ALL, view: profileView, pendingOk: true },
  settings: { label: 'Settings', icon: 'gear', roles: ['admin'], view: settingsView },
};
// Phones: these screens are tabs at the bottom; every other screen is under More.
const TABS = { dashboard: 'Home', schedule: 'Schedule', 'my-shifts': 'My Shifts', notifications: 'Alerts' };
const platformLabel = () => ({ android: 'Android app', ios: 'iPhone app' })[platform()] || 'Website';

const allowed = (me, key) => {
  const r = ROUTES[key];
  return r && r.roles.includes(me.role) && (me.status === 'approved' || r.pendingOk);
};

function shell(me, active) {
  const unread = store.unreadCount();
  const nav = Object.entries(ROUTES).filter(([k]) => allowed(me, k));
  const banner = store.reviewDemo ? 'App Review demo · sample data, every person is fictional'
    : store.demo ? 'Concept preview · sample data saved only in this browser'
    : store.devAuth ? 'Local development · test data, no real sign-in' : '';
  return html`
  <div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/dashboard">
        <img src="assets/logo.jpeg" alt="">
        <span><strong>SMPW</strong><small>Angeles City · Pampanga</small></span>
      </a>
      <nav>
        ${nav.map(([k, r]) => html`<a href="#/${k}" class="${k === active ? 'active' : ''}">${icon(r.icon)}<span>${r.label}</span>
          ${k === 'notifications' && unread ? html`<span class="badge">${unread}</span>` : ''}</a>`)}
      </nav>
      <div class="sidebar-foot">
        <div class="me">
          <span class="avatar">${initials(me.name)}</span>
          <span><strong>${me.name}</strong><small>${store.roleLabel(me)}</small></span>
        </div>
        <button class="btn btn-sm btn-block" id="logout">${icon('logout')} ${store.demo ? 'Switch profile' : 'Sign out'}</button>
        <small class="app-version">Version ${store.version} · ${platformLabel()}</small>
      </div>
    </aside>
    <div class="scrim" id="scrim"></div>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menu" aria-label="Open menu">${icon('menu')}</button>
        <span class="topbar-title">${ROUTES[active].label}</span>
        <a class="icon-btn bell" href="#/notifications" aria-label="Notifications">${icon('bell')}${unread ? html`<span class="badge">${unread}</span>` : ''}</a>
      </header>
      ${banner ? html`<div class="demo-banner">${banner}</div>` : ''}
      <main id="view" class="view"></main>
    </div>
    <nav class="tabbar" aria-label="Main">
      ${nav.filter(([k]) => TABS[k]).map(([k, r]) => html`<a href="#/${k}" class="${k === active ? 'active' : ''}">${icon(r.icon)}<span>${TABS[k]}</span>
        ${k === 'notifications' && unread ? html`<span class="badge">${unread}</span>` : ''}</a>`)}
      <button type="button" id="more" class="${TABS[active] ? '' : 'active'}">${icon('more')}<span>More</span></button>
    </nav>
  </div>`;
}

// Phones: the screens that are not tabs, the person signed in, sign out and the app version.
function openMore(me, active) {
  const rest = Object.entries(ROUTES).filter(([k]) => allowed(me, k) && !TABS[k]);
  openModal('More', html`
    <div class="more-me">
      <span class="avatar">${initials(me.name)}</span>
      <span><strong>${me.name}</strong><small>${store.roleLabel(me)}</small></span>
    </div>
    <nav class="more-list">
      ${rest.map(([k, r]) => html`<a href="#/${k}" data-close class="${k === active ? 'active' : ''}">${icon(r.icon)}<span>${r.label}</span>${icon('chevron')}</a>`)}
    </nav>
    <button class="btn btn-block" id="more-logout">${icon('logout')} ${store.demo ? 'Switch profile' : 'Sign out'}</button>
    <p class="app-version">Version ${store.version} · ${platformLabel()}</p>`, {
    onMount: ({ el, close }) => el.querySelector('#more-logout').addEventListener('click', async () => {
      close();
      await store.logout();
      navigate('login');
    }),
  });
}

// Bookings older than the start of last month are fetched only when a screen asks for them.
function historyNeeded(path, params) {
  if (path === 'schedule' && /^\d{4}-\d{2}-\d{2}$/.test(params.week || '')) return toISO(startOfWeek(fromISO(params.week)));
  if (path === 'reports' && /^\d{4}-\d{2}$/.test(params.month || '')) return `${params.month}-01`;
  return null;
}

let renderSeq = 0;
let trainingAskedFor = ''; // the training prompt shows once per app start
async function render() {
  const seq = ++renderSeq;
  const app = document.getElementById('app');
  const { path, params } = parseHash();
  const view = document.createElement('div');

  if (store.signedIn()) {
    if (!store.loaded() || store.isStale()) await store.sync();
    const from = historyNeeded(path, params);
    if (from && !store.hasBookingsFrom(from)) await store.loadBookingsFrom(from);
    if (seq !== renderSeq) return; // a newer navigation took over while loading
    if (store.signedIn() && !store.loaded()) {
      app.innerHTML = String(html`<div class="boot"><p>Could not load your data. Check your connection.</p>
        <p><button class="btn btn-primary" id="retry">Try again</button> <button class="btn" id="signout">Sign out</button></p></div>`);
      app.querySelector('#retry').addEventListener('click', render);
      app.querySelector('#signout').addEventListener('click', async () => {
        await store.logout();
        navigate('login');
      });
      return;
    }
  }

  const me = store.current();
  if (!me) {
    // Signed out, or signed in with a verified e-mail that nobody has added as a volunteer: the sign-in
    // page says which. People do not sign themselves up; a coordinator or Location Keyman adds them.
    if (path !== 'login') return navigate('login');
    app.replaceChildren(view);
    loginView(view, params);
    window.scrollTo(0, 0);
    return;
  }
  // Before any other screen or prompt. The address stays, so agreeing goes on to the screen asked for.
  if (store.consentDue()) {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    delete app.dataset.route;
    app.replaceChildren(view);
    consentView(view, render);
    document.title = 'Your data privacy · SMPW Angeles City';
    window.scrollTo(0, 0);
    return;
  }
  if (!allowed(me, path)) return navigate('dashboard');

  const prevScroll = app.dataset.route === location.hash ? window.scrollY : 0;
  app.dataset.route = location.hash;
  app.innerHTML = String(shell(me, path));
  app.querySelector('#view').replaceWith(view);
  view.id = 'view';
  view.className = 'view';
  ROUTES[path].view(view, params);
  document.title = `${ROUTES[path].label} · SMPW Angeles City`;
  window.scrollTo(0, prevScroll);
  if (needsTrainingAnswer(me) && trainingAskedFor !== me.id) {
    trainingAskedFor = me.id;
    openTrainingPrompt(render);
  }

  const sidebar = app.querySelector('#sidebar');
  const toggle = (open) => app.querySelector('.app-shell').classList.toggle('nav-open', open);
  app.querySelector('#menu').addEventListener('click', () => toggle(true));
  app.querySelector('#scrim').addEventListener('click', () => toggle(false));
  sidebar.addEventListener('click', (e) => e.target.closest('nav a') && toggle(false));
  app.querySelector('#more').addEventListener('click', () => openMore(me, path));
  app.querySelector('#logout').addEventListener('click', async () => {
    await store.logout();
    navigate('login');
  });
}

// Keep the notification badges current when data changes from a modal.
store.subscribe(() => {
  if (!store.current()) return;
  const n = store.unreadCount();
  const holders = '.sidebar nav a[href="#/notifications"], .tabbar a[href="#/notifications"], .topbar .bell';
  document.querySelectorAll(holders).forEach((h) => {
    h.querySelector('.badge')?.remove();
    if (n) h.insertAdjacentHTML('beforeend', `<span class="badge">${n}</span>`);
  });
});

// Back in the app after a while (a phone keeps it open for days): show the current day and what others have
// sent since. Only on screens without a form, and never under an open pop-up.
const LIVE_SCREENS = ['dashboard', 'schedule', 'my-shifts', 'reports'];
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && store.current() && !store.consentDue() && store.isStale()
    && LIVE_SCREENS.includes(parseHash().path) && !document.querySelector('dialog[open]')) render();
});

// Another tab changed the sample data or signed in or out: re-render this one.
window.addEventListener('storage', (e) => {
  if (e.key?.startsWith('smpw-app')) location.reload();
});

await store.init();
startRouter(render);
startPush();
startLinks();
export { refresh };
