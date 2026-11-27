// Volunteer details form, modelled on page 1 of the S-73-E application.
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

const sel = (cond) => (cond ? 'selected' : '');
const chk = (cond) => (cond ? 'checked' : '');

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

/**
 * mode: 'apply'   – public self sign-up
 *       'profile' – signed-in user editing their own details
 *       'manage'  – key person / admin adding or editing a volunteer
 */
export function volunteerForm(u = {}, mode = 'manage', me = null) {
  const a = u.availability || {};
  const serving = u.servingAs || [];
  const isAdmin = me?.role === 'admin';
  return html`
  <form id="vol-form" class="form" novalidate>
    <input type="hidden" name="id" value="${u.id || ''}">
    <fieldset>
      <legend>Legal name</legend>
      <div class="grid-3">
        <label>Last name *<input name="lastName" required autocomplete="family-name" value="${u.lastName || ''}"></label>
        <label>First name *<input name="firstName" required autocomplete="given-name" value="${u.firstName || ''}"></label>
        <label>Middle name<input name="middleName" autocomplete="additional-name" value="${u.middleName || ''}"></label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Contact</legend>
      <div class="grid-2">
        <label>Mobile phone *<input name="mobile" type="tel" autocomplete="tel" placeholder="0917 123 4567" value="${u.mobile || ''}"></label>
        <label>E-mail address<input name="email" type="email" autocomplete="email" value="${u.email || ''}"></label>
        <label>Home phone<input name="homePhone" type="tel" value="${u.homePhone || ''}"></label>
        <label>City / municipality<input name="city" autocomplete="address-level2" value="${u.city || ''}"></label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Congregation &amp; languages</legend>
      <div class="grid-2">
        <label>Congregation *${congregationSelect(u.congregation)}</label>
        <label class="other-cong" hidden>Congregation name *<input name="otherCongregation"></label>
        <label>Languages spoken fluently<input name="languages" placeholder="Tagalog, English, Kapampangan" value="${u.languages || ''}"></label>
      </div>
      <p class="hint">Your congregation determines your home SMPW location. New Clark City is open to all congregations in TL3, TL4 &amp; TL5.</p>
    </fieldset>

    <fieldset>
      <legend>Personal</legend>
      <div class="grid-3">
        <div class="field">
          <span class="field-label">Gender *</span>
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
    </fieldset>

    ${mode === 'manage' ? html`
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
      ${isAdmin ? html`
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
    </fieldset>` : ''}

    ${mode === 'apply' ? html`
    <fieldset>
      <legend>S-73 application</legend>
      <p class="hint">Before you can be scheduled, your <strong>S-73 Application for Special Metropolitan Public Witnessing</strong> must be approved by your congregation service committee and circuit overseer.</p>
      <div class="radio-col">
        <label class="inline"><input type="radio" name="s73Status" value="approved" ${chk(u.s73Status === 'approved')}> My S-73 application has been approved</label>
        <label class="inline"><input type="radio" name="s73Status" value="submitted" ${chk(u.s73Status === 'submitted')}> I have submitted my S-73 to the elders</label>
        <label class="inline"><input type="radio" name="s73Status" value="not-yet" ${chk(u.s73Status === 'not-yet')}> I have not submitted an S-73 yet</label>
      </div>
      <label class="inline consent"><input type="checkbox" name="consent" required>
        I consent to the SMPW key persons and coordinators of my area using these details to schedule and contact me for public witnessing.</label>
      <label>Type your full name to sign *<input name="signature" required></label>
    </fieldset>` : ''}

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
}

export function readVolunteerForm(form, mode, existing = null) {
  const fd = new FormData(form);
  const get = (k) => String(fd.get(k) ?? '').trim();
  let congregation = get('congregation');
  if (congregation === '__other') congregation = get('otherCongregation');
  const data = {
    id: get('id') || undefined,
    lastName: get('lastName'),
    firstName: get('firstName'),
    middleName: get('middleName'),
    mobile: get('mobile'),
    email: get('email'),
    homePhone: get('homePhone'),
    city: get('city'),
    congregation,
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
  };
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
    data.s73Status = get('s73Status');
    data.signature = get('signature');
    data.signedAt = new Date().toISOString();
  }

  const errors = [];
  if (!data.lastName || !data.firstName) errors.push('Enter first and last name.');
  if (!data.mobile && !data.email) errors.push('Enter a mobile number or e-mail address.');
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.push('E-mail address looks incorrect.');
  const isStaff = ['admin', 'keyman'].includes(data.role ?? existing?.role);
  if (!data.congregation && !isStaff) errors.push('Select your congregation.');
  if (!data.gender && !isStaff) errors.push('Select gender.');
  if (mode === 'apply') {
    if (!data.s73Status) errors.push('Tell us the status of your S-73 application.');
    if (!fd.get('consent')) errors.push('Please give consent so we can schedule you.');
    if (!data.signature) errors.push('Type your name to sign.');
  }
  return { data, errors };
}

export function showFormErrors(form, errors) {
  const box = form.querySelector('.form-error');
  box.hidden = !errors.length;
  box.textContent = errors.join(' ');
  if (errors.length) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export const availabilitySummary = (u) =>
  WEEKDAYS.map(([k, label]) => `${label.slice(0, 2)} ${u.availability?.[k] || 'NA'}`).join(' · ') +
  ` · Sat ×${u.weekendSat ?? 0} · Sun ×${u.weekendSun ?? 0}`;
