import { html, toast, busy, privacyLink } from '../utils.js';
import { store } from '../store.js';
import { navigate } from '../router.js';
import { declinedNotice } from './consent.js';


function profileButton(u) {
  const loc = u.role === 'keyman' ? store.location(u.locationIds?.[0])?.name : store.congregationLabel(u.congregation, { section: false });
  return html`
    <button class="profile-pick" data-login="${u.id}">
      <span class="avatar sm">${u.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
      <span><strong>${u.name}</strong><small>${store.roleLabel(u)}${loc ? ` · ${loc}` : ''}${u.status === 'pending' ? ' · pending approval' : ''}</small></span>
    </button>`;
}

// Demo: pick any sample person to see the app from their point of view.
function demoPanel() {
  const users = store.demoProfiles();
  const admins = users.filter((u) => u.role === 'admin');
  const keymen = users.filter((u) => u.role === 'keyman');
  const vols = users.filter((u) => u.role === 'volunteer');
  const sampleVols = store.locations().map((l) => vols.find((v) => store.servesAt(v, l.id) && v.status === 'approved')).filter(Boolean);
  const pending = vols.filter((v) => v.status === 'pending');
  return html`
    <div class="auth-panel card">
      <div class="notice">
        ${store.reviewDemo ? html`<strong>App Review demo.</strong> Real volunteers sign in with a code e-mailed to them. For review, pick
          any profile below to see the app from that person's point of view: a coordinator or Circuit Overseer sees every feature.
          All data is sample data stored only on this device, and every person shown is fictional.`
        : html`<strong>Concept demo.</strong> Pick any profile below to see the app from that person's point of view.
          All data is sample data stored only in this browser, and every person shown is fictional.`}
      </div>
      ${store.reviewDemo ? html`<button class="btn btn-block" id="leave-review">Leave the demo</button>` : ''}
      <h3>Coordinators</h3>
      <div class="profile-list">${admins.map(profileButton)}</div>
      <h3>Location Keymen</h3>
      <div class="profile-list">${keymen.map(profileButton)}</div>
      <h3>Volunteers (sample)</h3>
      <div class="profile-list">${sampleVols.map(profileButton)}${pending.map(profileButton)}</div>
      <details class="more-vols">
        <summary>All ${vols.length} volunteers</summary>
        <div class="profile-list">${vols.map(profileButton)}</div>
      </details>
    </div>`;
}

// Real sign-in: an e-mailed one-time code, for people a coordinator or Location Keyman has already added.
function signInPanel() {
  return html`
    <div class="auth-panel card">
      <h2>Sign in</h2>
      <form class="form" id="email-form" novalidate>
        <p>Enter your e-mail address and we will send you a sign-in code.</p>
        <p class="muted small">New volunteer? Your Location Keyman or a coordinator adds you first, then you can sign in here.</p>
        ${store.devAuth ? html`<div class="notice"><strong>Local development.</strong> No e-mail is sent and any code is accepted.
          Try <code>smpw.coordinator@example.com</code> or <code>andres.villanueva@example.com</code>.</div>` : ''}
        <label>E-mail address<input name="email" type="email" autocomplete="email" placeholder="name@example.com" required></label>
        <div class="actions"><button class="btn btn-primary btn-lg">Send code</button></div>
      </form>
      <form class="form" id="code-form" novalidate hidden>
        <p id="code-note">We sent a code to <strong id="sent-to"></strong>. It can take a minute to arrive; check your spam folder too.</p>
        <p id="password-note" hidden>This account signs in with a password.</p>
        <label><span id="code-label">Sign-in code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></label>
        <div class="actions">
          <button type="button" class="btn" id="change-email">Use a different e-mail</button>
          <button class="btn btn-primary btn-lg">Sign in</button>
        </div>
      </form>
      <p class="form-error" role="alert" hidden></p>
    </div>`;
}

// Signed in with a verified e-mail address that nobody has added as a volunteer yet.
function notAddedPanel() {
  return html`
    <div class="auth-panel card">
      <h2>Not added yet</h2>
      <p><strong>${store.email()}</strong> is not on the volunteer list.</p>
      <p>Ask your Location Keyman or a coordinator to add you with this e-mail address, then sign in again.
        If they added you with a different address, sign in with that one.</p>
      <div class="actions"><button class="btn btn-primary btn-lg" id="other-email">Use a different e-mail</button></div>
    </div>`;
}

function bindSignIn(root) {
  const emailForm = root.querySelector('#email-form');
  const codeForm = root.querySelector('#code-form');
  const error = root.querySelector('.form-error');
  const fail = (msg) => {
    error.hidden = !msg;
    error.textContent = msg || '';
  };
  const step = (code) => {
    emailForm.hidden = code;
    codeForm.hidden = !code;
    // In the phone app a field focused by script gets no on-screen keyboard, and tapping a field that is
    // already focused may not bring it up either. Leave it unfocused there so the tap opens the keyboard.
    if (!window.Capacitor?.isNativePlatform?.()) (code ? codeForm.elements.code : emailForm.elements.email).focus();
  };

  emailForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const address = emailForm.elements.email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) return fail('Please enter a valid e-mail address.');
    busy(emailForm.querySelector('button'), async () => {
      try {
        const method = await store.startSignIn(address);
        fail('');
        root.querySelector('#sent-to').textContent = address;
        usePassword(method === 'password');
        step(true);
      } catch (err) {
        fail(err.message);
      }
    });
  });
  // The App Store review account enters a password in the same field instead of a code.
  const usePassword = (on) => {
    const input = codeForm.elements.code;
    input.value = '';
    root.querySelector('#code-note').hidden = on;
    root.querySelector('#password-note').hidden = !on;
    root.querySelector('#code-label').textContent = on ? 'Password' : 'Sign-in code';
    input.type = on ? 'password' : 'text';
    input.inputMode = on ? 'text' : 'numeric';
    input.autocomplete = on ? 'current-password' : 'one-time-code';
    if (on) input.removeAttribute('maxlength');
    else input.maxLength = 8;
  };
  root.querySelector('#change-email').addEventListener('click', () => {
    fail('');
    step(false);
  });
  codeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = codeForm.elements.code.value.trim();
    if (!code) return fail(codeForm.elements.code.type === 'password' ? 'Enter the password.' : 'Enter the code from the e-mail.');
    busy(codeForm.querySelector('button.btn-primary'), async () => {
      try {
        const r = await store.confirmSignIn(code);
        if (r.resent) {
          codeForm.reset();
          return fail('Your e-mail address is confirmed. We have sent one more code to finish signing in; please enter it.');
        }
        if (!r.ok) return fail(r.error);
        navigate('dashboard');
      } catch (err) {
        fail(err.message);
      }
    });
  });
}

export function loginView(root, params = {}) {
  root.innerHTML = String(html`
  <div class="auth-page">
    <div class="auth-hero">
      <img src="assets/logo.jpeg" alt="SMPW Angeles City, Pampanga logo" class="auth-logo">
      <h1>SMPW Scheduler</h1>
      <p>Special Metropolitan Public Witnessing<br>Angeles City, Pampanga</p>
    </div>
    <div class="auth-side">
      ${params.consent === 'no' ? declinedNotice() : ''}
      ${store.demo ? demoPanel() : store.signedIn() ? notAddedPanel() : signInPanel()}
      ${privacyLink()}
    </div>
  </div>`);

  if (!store.demo && store.signedIn()) {
    root.querySelector('#other-email').addEventListener('click', async () => {
      await store.logout();
      navigate('login');
    });
    return;
  }
  if (!store.demo) return bindSignIn(root);
  root.querySelector('#leave-review')?.addEventListener('click', () => store.endReviewDemo());
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-login]');
    if (!b) return;
    await store.login(b.dataset.login);
    toast(`Signed in as ${store.current().name}`, 'success');
    navigate('dashboard');
  });
}
