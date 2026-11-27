import { html, toast } from '../utils.js';
import { store } from '../store.js';
import { volunteerForm, bindVolunteerForm, readVolunteerForm, showFormErrors } from './forms.js';
import { navigate } from '../router.js';

const ROLE_LABEL = { admin: 'Coordinator', keyman: 'Key person', volunteer: 'Volunteer' };

function profileButton(u) {
  const loc = u.role === 'keyman' ? store.location(u.locationIds?.[0])?.name : u.congregation;
  return html`
    <button class="profile-pick" data-login="${u.id}">
      <span class="avatar sm">${u.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
      <span><strong>${u.name}</strong><small>${ROLE_LABEL[u.role]}${loc ? ` · ${loc}` : ''}${u.status === 'pending' ? ' · pending approval' : ''}</small></span>
    </button>`;
}

export function loginView(root) {
  const users = store.users();
  const admins = users.filter((u) => u.role === 'admin');
  const keymen = users.filter((u) => u.role === 'keyman');
  const vols = users.filter((u) => u.role === 'volunteer');
  const sampleVols = store.locations().map((l) => vols.find((v) => v.homeLocationId === l.id && v.status === 'approved')).filter(Boolean);
  const pending = vols.filter((v) => v.status === 'pending');

  root.innerHTML = String(html`
  <div class="auth-page">
    <div class="auth-hero">
      <img src="assets/logo.jpeg" alt="SMPW Angeles City, Pampanga logo" class="auth-logo">
      <h1>SMPW Scheduler</h1>
      <p>Special Metropolitan Public Witnessing · Angeles City, Pampanga</p>
      <div class="auth-cta">
        <a class="btn btn-primary btn-lg" href="#/apply">Volunteer sign-up</a>
      </div>
      <p class="muted small">Book cart witnessing shifts at Tarlac Downtown Market, Capas Public Market, Concepcion Municipal Hall, PSAU and New Clark City.</p>
    </div>

    <div class="auth-panel card">
      <div class="notice">
        <strong>Concept demo.</strong> Pick any profile below to see the app from that person's point of view.
        All data is sample data stored only in this browser. The production version will use a secure sign-in.
      </div>
      <h3>Coordinators</h3>
      <div class="profile-list">${admins.map(profileButton)}</div>
      <h3>Key persons</h3>
      <div class="profile-list">${keymen.map(profileButton)}</div>
      <h3>Volunteers (sample)</h3>
      <div class="profile-list">${sampleVols.map(profileButton)}${pending.map(profileButton)}</div>
      <details class="more-vols">
        <summary>All ${vols.length} volunteers</summary>
        <div class="profile-list">${vols.map(profileButton)}</div>
      </details>
    </div>
  </div>`);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-login]');
    if (!b) return;
    store.login(b.dataset.login);
    toast(`Signed in as ${store.current().name}`, 'success');
    navigate('dashboard');
  });
}

export function applyView(root) {
  const me = store.current();
  root.innerHTML = String(html`
  <div class="apply-page">
    <header class="apply-head">
      <a href="#/${me ? 'dashboard' : 'login'}" class="back-link">← Back</a>
      <img src="assets/logo.jpeg" alt="" class="apply-logo">
      <div>
        <h1>Volunteer sign-up</h1>
        <p class="muted">Special Metropolitan Public Witnessing · Angeles City</p>
      </div>
    </header>
    <div class="card">
      <div class="notice">
        Sign up with your name, contact details and congregation. After signing up you can add your
        <strong>S-73</strong> application details and availability in <em>My Profile</em>.
        Once your key person confirms your S-73 is approved, you can book shifts.
      </div>
      ${volunteerForm({}, 'apply', me)}
      <div class="actions">
        <a class="btn" href="#/${me ? 'dashboard' : 'login'}">Cancel</a>
        <button class="btn btn-primary" id="submit-apply">Submit sign-up</button>
      </div>
    </div>
  </div>`);

  const form = root.querySelector('#vol-form');
  bindVolunteerForm(form);
  root.querySelector('#submit-apply').addEventListener('click', () => {
    const { data, errors } = readVolunteerForm(form, 'apply');
    showFormErrors(form, errors);
    if (errors.length) return;
    const u = store.submitApplication(data);
    store.login(u.id);
    toast('Sign-up received. Your key person will review it.', 'success');
    navigate('dashboard');
  });
}
