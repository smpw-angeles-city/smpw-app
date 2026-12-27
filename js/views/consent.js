// The consent screen: shown after sign-in, before any other screen or prompt, to everyone who has not agreed
// to the current privacy notice. The server records who agreed, when, and to which version.
import { html, busy, privacyLink } from '../utils.js';
import { store } from '../store.js';
import { navigate } from '../router.js';

const MAIL = 'smpw@zealient.dev';
const mailLink = () => html`<a href="mailto:${MAIL}">${MAIL}</a>`;
const day = (at) => new Date(at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });

// "Agreed on December 28, 2026" or "Not agreed yet", for the person's details.
export const consentLabel = (u) => (store.hasAgreed(u) ? `Agreed on ${day(u.consentAt)}` : 'Not agreed yet');

// On the sign-in page, after "Not now".
export const declinedNotice = () => html`<div class="notice" role="status"><strong>You are signed out.</strong> The app cannot be used without agreeing to
  the privacy notice. Nothing was deleted, and you can sign in again at any time to agree. If you have questions, please talk to your Location Keyman.</div>`;

// At the end of My Profile.
export const consentSummary = (me) => html`
  <section class="card">
    <h2>Data privacy</h2>
    <p>${store.hasAgreed(me) ? `You agreed to the privacy notice on ${day(me.consentAt)}.` : 'You have not agreed to the privacy notice yet.'}</p>
    <p class="muted">To withdraw your consent, write to ${mailLink()} or tell your Location Keyman. You can then no longer use the app,
      and a coordinator deletes your details.</p>
    ${privacyLink()}
  </section>`;

export function consentView(root, onDone) {
  root.innerHTML = String(html`
    <div class="consent-page">
      <div class="card consent-card">
        <img src="assets/logo.jpeg" alt="">
        <h1>Your data privacy</h1>
        <p>SMPW Angeles City uses this app to schedule volunteers for cart witnessing and to contact you about your shifts. For this we keep
          your name, contact details, congregation, service role in the congregation, availability, shifts and reports. Coordinators and your
          Location Keymen can see these. You can ask us to correct or delete them, or withdraw your consent, at any time: ${mailLink()}.</p>
        ${privacyLink()}
        <form id="consent-form">
          <label class="inline consent-tick"><input type="checkbox" name="agree" autocomplete="off">
            <span>I have read the privacy notice, and I agree to the use of my information, including my congregation and service role.</span></label>
          <p class="form-error" role="alert" hidden></p>
          <div class="actions">
            <button type="button" class="btn" id="not-now">Not now</button>
            <button class="btn btn-primary" id="agree-btn" disabled>I agree</button>
          </div>
        </form>
      </div>
    </div>`);
  const form = root.querySelector('#consent-form');
  const agree = root.querySelector('#agree-btn');
  const tick = form.elements.agree;
  tick.addEventListener('change', () => { agree.disabled = !tick.checked; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!tick.checked) return;
    busy(agree, async () => {
      const r = await store.giveConsent();
      if (r.ok || r.signedOut) return onDone();
      const error = root.querySelector('.form-error');
      error.hidden = false;
      error.textContent = r.error;
    });
  });
  root.querySelector('#not-now').addEventListener('click', async () => {
    await store.logout();
    navigate('login', { consent: 'no' });
  });
}
