// Volunteer forms.
// Sign-up ('apply') asks only for name, contact, congregation and data privacy consent.
// The S-73-E page 1 details (availability, serving as, etc.) live in the volunteer's profile.
// Date of birth, date of baptism and the service committee's evaluation (page 2) are deliberately
// not collected: they stay on the paper form handled by the elders and circuit overseer.
import { html } from '../utils.js';
import { store } from '../store.js';
import { LOCATIONS } from '../seed.js';

export const SERVING = ['Publisher', 'Regular pioneer', 'Special pioneer', 'Field missionary', 'Bethel family member', 'Elder', 'Ministerial servant'];
export const AVAIL_CODES = { M: 'Morning', A: 'Afternoon', E: 'Evening', H: 'Half day', F: 'Full day', NA: 'Not available' };
export const WEEKDAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday']];
const MARITAL = ['Single', 'Married', 'Divorced', 'Separated', 'Widowed'];
export const STATUS_LABEL = { approved: 'Approved', pending: 'Pending', inactive: 'Inactive', declined: 'Declined' };
export const S73_STATUS = {
  approved: 'My S-73 application has been approved',
  submitted: 'I have submitted my S-73 to the elders',
  'not-yet': 'I have not submitted an S-73 yet',
};

const sel = (cond) => (cond ? 'selected' : '');
const chk = (cond) => (cond ? 'checked' : '');

// Philippine mobile numbers: 09XX XXX XXXX, also accepts +63 9XX… / 63 9XX… and spaces or dashes.
export function normalizePHMobile(input) {
  const digits = String(input || '').replace(/[\s\-().]/g, '');
  const m = digits.match(/^(?:\+?63|0)(9\d{9})$/);
  if (!m) return null;
  const n = `0${m[1]}`;
  return `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Users created before middle initials stored a middle name.
export const middleInitialOf = (u) => (u.middleInitial || u.middleName || '').trim().charAt(0).toUpperCase();

function congregationSelect(value) {
  const known = LOCATIONS.some((l) => l.congregations.includes(value));
  return html`
    <select name="congregation" required>
      <option value="">Select congregation…</option>
      ${LOCATIONS.filter((l) => l.congregations.length).map((l) => html`
        <optgroup label="${l.name}">
          ${l.congregations.map((c) => html`<option ${sel(c === value)}>${c}</option>`)}
        </optgroup>`)}
      <optgroup label="Other (TL3 / TL4 / TL5)">
        ${value && !known ? html`<option selected>${value}</option>` : ''}
        <option value="__other">Other congregation…</option>
      </optgroup>
    </select>`;
}

function basicsFields(u, mode) {
  const req = mode === 'apply' ? ' *' : '';
  return html`
    <fieldset>
      <legend>Name</legend>
      <div class="grid-name">
        <label>First name *<input name="firstName" required autocomplete="given-name" value="${u.firstName || ''}"></label>
        <label>M.I.<input name="middleInitial" maxlength="2" autocomplete="additional-name" class="mi" aria-label="Middle initial" value="${middleInitialOf(u)}"></label>
        <label>Last name *<input name="lastName" required autocomplete="family-name" value="${u.lastName || ''}"></label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Contact</legend>
      <div class="grid-2">
        <label>Mobile number${req}
          <input name="mobile" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="0917 123 4567" value="${u.mobile || ''}">
          <small class="muted">Philippine mobile, e.g. 0917 123 4567 or +63 917 123 4567</small>
        </label>
        <label>E-mail address${req}
          <input name="email" type="email" autocomplete="email" placeholder="name@example.com" value="${u.email || ''}">
        </label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Congregation</legend>
      <div class="grid-2">
        <label>Congregation *${congregationSelect(u.congregation)}</label>
        <label class="other-cong" hidden>Congregation name *<input name="otherCongregation"></label>
      </div>
      <p class="hint">Your congregation determines your home SMPW location. New Clark City is open to all congregations in TL3, TL4 &amp; TL5.</p>
    </fieldset>`;
}

function privacyConsentFields() {
  return html`
    <fieldset class="privacy">
      <legend>Data privacy consent</legend>
      <p class="small">In line with the <strong>Data Privacy Act of 2012 (Republic Act No. 10173)</strong>:</p>
      <ul class="small privacy-list">
        <li><strong>What we collect:</strong> your name, mobile number, e-mail address and congregation, plus the S-73 details and availability you choose to add to your profile later.</li>
        <li><strong>Why:</strong> only to schedule you for special metropolitan public witnessing and to contact you about your shifts.</li>
        <li><strong>Who can see it:</strong> the SMPW coordinators and the key persons for your location. Your first name is shown to other volunteers on the shifts you share.</li>
        <li><strong>How long:</strong> while you serve in SMPW. Your details are removed when you ask to stop or are no longer serving.</li>
        <li><strong>Your rights:</strong> you may view, correct or ask for deletion of your information at any time, through My Profile or your key person.</li>
      </ul>
      <label class="inline consent"><input type="checkbox" name="privacyConsent" required>
        I have read the above and consent to the collection and processing of my personal information for SMPW scheduling.</label>
    </fieldset>`;
}

function s73Fields(u) {
  const a = u.availability || {};
  const serving = u.servingAs || [];
  return html`
    <h2 class="form-section-title">S-73 application details</h2>
    <p class="hint">These follow page 1 of the <strong>S-73-E Application for Special Metropolitan Public Witnessing</strong>.
      Your key person uses your availability to suggest shifts for you.</p>

    <fieldset>
      <legend>S-73 status</legend>
      <div class="radio-col">
        ${Object.entries(S73_STATUS).map(([k, v]) => html`<label class="inline"><input type="radio" name="s73Status" value="${k}" ${chk(u.s73Status === k)}> ${v}</label>`)}
      </div>
    </fieldset>

    <fieldset>
      <legend>Address &amp; other contact</legend>
      <div class="grid-2">
        <label>City / municipality<input name="city" autocomplete="address-level2" value="${u.city || ''}"></label>
        <label>Home phone<input name="homePhone" type="tel" value="${u.homePhone || ''}"></label>
      </div>
      <label>Languages spoken fluently<input name="languages" placeholder="Tagalog, English, Kapampangan" value="${u.languages || ''}"></label>
    </fieldset>

    <fieldset>
      <legend>Personal</legend>
      <div class="grid-3">
        <div class="field">
          <span class="field-label">Gender</span>
          <div class="radio-row">
            <label class="inline"><input type="radio" name="gender" value="M" ${chk(u.gender === 'M')}> Male</label>
            <label class="inline"><input type="radio" name="gender" value="F" ${chk(u.gender === 'F')}> Female</label>
          </div>
        </div>
        <label>Marital status
          <select name="maritalStatus">
            <option value="">—</option>
            ${MARITAL.map((m) => html`<option ${sel(u.maritalStatus === m)}>${m}</option>`)}
          </select>
        </label>
        <label>If married, name of mate<input name="mateName" value="${u.mateName || ''}"></label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Currently serving as</legend>
      <div class="check-grid">
        ${SERVING.map((s) => html`<label class="inline"><input type="checkbox" name="servingAs" value="${s}" ${chk(serving.includes(s))}> ${s}</label>`)}
      </div>
      <label>Other<input name="servingOther" value="${u.servingOther || ''}"></label>
    </fieldset>

    <fieldset>
      <legend>Public witnessing</legend>
      <div class="grid-2">
        <label>Willing and able to follow theocratic direction on public witnessing?
          <select name="willingDirection">
            <option ${sel(u.willingDirection !== 'No')}>Yes</option>
            <option ${sel(u.willingDirection === 'No')}>No</option>
          </select>
        </label>
        <label>Participated in SMPW before?
          <select name="pastSMPW">
            <option ${sel(u.pastSMPW !== 'Yes')}>No</option>
            <option ${sel(u.pastSMPW === 'Yes')}>Yes</option>
          </select>
        </label>
      </div>
      <label>If so, in what location?<input name="pastLocation" value="${u.pastLocation || ''}"></label>
    </fieldset>

    <fieldset>
      <legend>Weekday availability</legend>
      <p class="hint">M = Morning · A = Afternoon · E = Evening · H = Half day · F = Full day · NA = Not available</p>
      <div class="avail-grid">
        ${WEEKDAYS.map(([k, label]) => html`
          <label>${label}
            <select name="avail_${k}">
              ${Object.entries(AVAIL_CODES).map(([code, txt]) => html`<option value="${code}" ${sel((a[k] || 'NA') === code)}>${code} – ${txt}</option>`)}
            </select>
          </label>`)}
      </div>
      <div class="grid-2">
        <label>Saturdays available each month<input name="weekendSat" type="number" min="0" max="5" value="${u.weekendSat ?? 0}"></label>
        <label>Sundays available each month<input name="weekendSun" type="number" min="0" max="5" value="${u.weekendSun ?? 0}"></label>
      </div>
    </fieldset>`;
}

function approvalFields(u, me) {
  return html`
    <fieldset>
      <legend>Approval (key person / coordinator)</legend>
      <div class="grid-2">
        <label>Status
          <select name="status">
            ${Object.entries(STATUS_LABEL).map(([k, v]) => html`<option value="${k}" ${sel((u.status || 'approved') === k)}>${v}</option>`)}
          </select>
        </label>
        <label>S-73 approved on<input name="s73ApprovedDate" type="date" value="${u.s73ApprovedDate || ''}"></label>
      </div>
      ${u.privacyConsentAt ? html`<p class="hint">Data privacy consent given ${new Date(u.privacyConsentAt).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}.</p>` : ''}
      ${me?.role === 'admin' ? html`
      <div class="grid-2">
        <label>App role
          <select name="role">
            <option value="volunteer" ${sel((u.role || 'volunteer') === 'volunteer')}>Volunteer</option>
            <option value="keyman" ${sel(u.role === 'keyman')}>Key person</option>
            <option value="admin" ${sel(u.role === 'admin')}>Coordinator (admin)</option>
          </select>
        </label>
        <div class="field">
          <span class="field-label">Key person for</span>
          <div class="check-grid">
            ${store.locations({ includeInactive: true }).map((l) => html`<label class="inline"><input type="checkbox" name="locationIds" value="${l.id}" ${chk((u.locationIds || []).includes(l.id))}> ${l.name}</label>`)}
          </div>
        </div>
      </div>` : ''}
      <label>Notes (visible to key persons only)<textarea name="notes" rows="2">${u.notes || ''}</textarea></label>
    </fieldset>`;
}

/**
 * mode: 'apply'   – public sign-up: name, contact, congregation, privacy consent
 *       'profile' – signed-in user: basics plus S-73 details
 *       'manage'  – key person / coordinator: basics, S-73 details and approval
 */
export function volunteerForm(u = {}, mode = 'manage', me = null) {
  return html`
  <form id="vol-form" class="form" novalidate>
    <input type="hidden" name="id" value="${u.id || ''}">
    ${basicsFields(u, mode)}
    ${mode === 'apply' ? privacyConsentFields() : s73Fields(u)}
    ${mode === 'manage' ? approvalFields(u, me) : ''}
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}

export function bindVolunteerForm(form) {
  const congSel = form.querySelector('select[name=congregation]');
  const other = form.querySelector('.other-cong');
  const sync = () => {
    other.hidden = congSel.value !== '__other';
  };
  congSel.addEventListener('change', sync);
  sync();
  const mobile = form.querySelector('input[name=mobile]');
  mobile.addEventListener('blur', () => {
    const n = normalizePHMobile(mobile.value);
    if (n) mobile.value = n;
  });
  const mi = form.querySelector('input[name=middleInitial]');
  mi.addEventListener('input', () => {
    mi.value = mi.value.replace(/[^A-Za-zÑñ]/g, '').slice(0, 1).toUpperCase();
  });
}

export function readVolunteerForm(form, mode, existing = null) {
  const fd = new FormData(form);
  const get = (k) => String(fd.get(k) ?? '').trim();
  let congregation = get('congregation');
  if (congregation === '__other') congregation = get('otherCongregation');
  const rawMobile = get('mobile');
  const mobile = normalizePHMobile(rawMobile);
  const data = {
    id: get('id') || undefined,
    firstName: get('firstName'),
    middleInitial: get('middleInitial').charAt(0).toUpperCase(),
    middleName: '',
    lastName: get('lastName'),
    mobile: mobile || rawMobile,
    email: get('email').toLowerCase(),
    congregation,
  };
  if (mode !== 'apply') {
    Object.assign(data, {
      s73Status: get('s73Status') || existing?.s73Status || '',
      city: get('city'),
      homePhone: get('homePhone'),
      languages: get('languages'),
      gender: get('gender'),
      maritalStatus: get('maritalStatus'),
      mateName: get('mateName'),
      servingAs: fd.getAll('servingAs'),
      servingOther: get('servingOther'),
      willingDirection: get('willingDirection'),
      pastSMPW: get('pastSMPW'),
      pastLocation: get('pastLocation'),
      availability: Object.fromEntries(WEEKDAYS.map(([k]) => [k, get(`avail_${k}`) || 'NA'])),
      weekendSat: Number(get('weekendSat')) || 0,
      weekendSun: Number(get('weekendSun')) || 0,
    });
  }
  if (mode === 'manage') {
    data.status = get('status') || 'approved';
    data.s73ApprovedDate = get('s73ApprovedDate');
    data.notes = get('notes');
    if (form.querySelector('select[name=role]')) {
      data.role = get('role');
      data.locationIds = fd.getAll('locationIds');
    }
  }
  if (mode === 'apply') {
    data.privacyConsent = !!fd.get('privacyConsent');
    data.privacyConsentAt = new Date().toISOString();
  }

  const errors = [];
  if (!data.firstName || !data.lastName) errors.push('Enter your first and last name.');
  if (mode === 'apply') {
    if (!rawMobile) errors.push('Enter your mobile number.');
    if (!data.email) errors.push('Enter your e-mail address.');
  } else if (!rawMobile && !data.email) {
    errors.push('Enter a mobile number or e-mail address.');
  }
  if (rawMobile && !mobile) errors.push('Mobile number must be a Philippine mobile number, e.g. 0917 123 4567.');
  if (data.email && !EMAIL_RE.test(data.email)) errors.push('E-mail address looks incorrect.');
  const isStaff = ['admin', 'keyman'].includes(data.role ?? existing?.role);
  if (!data.congregation && !isStaff) errors.push('Select your congregation.');
  if (mode === 'apply' && !data.privacyConsent) errors.push('Please tick the data privacy consent to continue.');
  return { data, errors };
}

export function showFormErrors(form, errors) {
  const box = form.querySelector('.form-error');
  box.hidden = !errors.length;
  box.textContent = errors.join(' ');
  if (errors.length) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// True when the volunteer has not yet filled in the S-73 part of their profile.
export const needsS73Details = (u) => u.role === 'volunteer' && !u.availability;

export const availabilitySummary = (u) => (u.availability
  ? WEEKDAYS.map(([k, label]) => `${label.slice(0, 2)} ${u.availability[k] || 'NA'}`).join(' · ') +
    ` · Sat ×${u.weekendSat ?? 0} · Sun ×${u.weekendSun ?? 0}`
  : 'Not provided yet');
