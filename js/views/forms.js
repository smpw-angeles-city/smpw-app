// Volunteer forms: a Location Keyman or coordinator adds people ('manage'); people edit their own
// details, how they serve and their availability ('profile'). Nobody signs themselves up.
// Nothing else from the S-73 application is collected: it stays on the paper form handled by the elders
// and circuit overseer, and the app only records that the application was approved and when.
import { html, todayISO, ageOn, confirmDialog, foldSections, unfoldSections } from '../utils.js';
import { store } from '../store.js';
import { photoField, bindPhotoField } from './photo.js';
import { SERVING, ROLE_CHOICES, validTitle } from '../shared/rules.js';
import { trainingFields, bindTrainingFields, readTrainingFields } from './training.js';

// Volunteers must be 18 or over. Anyone may be added; only Location Keymen and coordinators see this
// flag, on the volunteers list, the dashboard and when approving.
export const MIN_AGE = 18;
export function minorAge(u) {
  const age = ageOn(u.birthdate, todayISO());
  return age !== null && age < MIN_AGE ? age : null;
}
export const minorTag = (u) => (minorAge(u) !== null ? html` <span class="tag tag-minor">Under ${MIN_AGE}</span>` : '');
export async function approveAllowed(u) {
  const age = minorAge(u);
  if (age === null) return true;
  return confirmDialog(`${u.name} is ${age}, under ${MIN_AGE}. Approve anyway?`, { okLabel: 'Approve' });
}
// Which app someone last used, from what the app reports at start-up.
export function clientLabel(u) {
  const c = u.lastClient;
  if (!c) return '';
  return `${({ android: 'Android', ios: 'iPhone', web: 'Website' })[c.platform] || c.platform} ${c.version}`.trim();
}

export const AVAIL_CODES = { M: 'Morning', A: 'Afternoon', E: 'Evening', H: 'Half day', F: 'Full day', NA: 'Not available' };
export const WEEKDAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday']];
export const STATUS_LABEL = { approved: 'Approved', pending: 'Pending', inactive: 'Inactive', declined: 'Declined' };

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

// The congregations shown in the list, grouped by circuit section, plus the person's own if it was since hidden.
const congregationChoices = (value) =>
  store.congregations().concat(value && store.congregation(value)?.active === false ? [store.congregation(value)] : []);

function congregationOptions(list, value, first = 'Select congregation…') {
  const sections = [...new Set(list.map((c) => c.section))];
  return html`
      <option value="">${first}</option>
      ${value && !store.congregation(value) ? html`<option value="" selected disabled>${value} (not on the list: please choose again)</option>` : ''}
      ${sections.map((s) => html`
        <optgroup label="${s || 'Other'}">
          ${list.filter((c) => c.section === s).map((c) => html`<option value="${c.name}" ${sel(c.name === value)}>${store.congregationLabel(c.name)}</option>`)}
        </optgroup>`)}`;
}

// A search box above the list: the list is long, and hard to scroll on a phone.
function congregationSelect(value) {
  return html`
    <input type="search" data-cong-search placeholder="Search congregations…" aria-label="Search congregations" autocomplete="off" enterkeyhint="search">
    <select name="congregation" required>${congregationOptions(congregationChoices(value), value)}</select>`;
}

// Typing in the search box leaves only the congregations whose name, city or section contains every
// word typed (the list is rebuilt, because phones ignore hidden options). The one chosen stays listed.
function bindCongregationSearch(form) {
  const search = form.querySelector('[data-cong-search]');
  const select = form.querySelector('select[name=congregation]');
  if (!search || !select) return;
  search.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const chosen = select.value;
    const hits = congregationChoices(chosen)
      .filter((c) => words.every((w) => `${store.congregationLabel(c.name)} ${c.name} ${c.section}`.toLowerCase().includes(w)));
    const shown = congregationChoices(chosen).filter((c) => c.name === chosen || hits.includes(c));
    const first = !words.length ? undefined : hits.length ? `${hits.length} found: select…` : 'No congregation matches';
    select.innerHTML = String(congregationOptions(shown, chosen, first));
    // A single match is what they were looking for.
    if (words.length && hits.length === 1) select.value = hits[0].name;
  });
  // Enter in the search box must not submit or close anything.
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
}

function basicsFields(u, mode) {
  // The e-mail address is the sign-in identity: people cannot change their own, a Location Keyman can.
  const lockEmail = mode === 'profile' || !!u.locked;
  return html`
    <fieldset>
      <legend>Name</legend>
      <div class="grid-name">
        <label>First name *<input name="firstName" required autocomplete="given-name" value="${u.firstName || ''}"></label>
        <label>M.I.<input name="middleInitial" maxlength="2" autocomplete="additional-name" class="mi" aria-label="Middle initial" value="${middleInitialOf(u)}"></label>
        <label>Last name *<input name="lastName" required autocomplete="family-name" value="${u.lastName || ''}"></label>
      </div>
    </fieldset>

    <fieldset ${u.mobile || u.email ? '' : 'data-open'}>
      <legend>Contact</legend>
      <div class="grid-2">
        <label>Mobile number
          <input name="mobile" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="0917 123 4567" value="${u.mobile || ''}">
          <small class="muted">Philippine mobile, e.g. 0917 123 4567 or +63 917 123 4567</small>
        </label>
        <label>E-mail address
          <input name="email" type="email" autocomplete="email" placeholder="name@example.com" value="${u.email || ''}" ${lockEmail ? 'readonly' : ''}>
          <small class="muted">${mode === 'profile' ? 'Used to sign in. Ask your Location Keyman if it needs to change.' : u.locked ? 'Only the app owners can change it.' : 'The volunteer signs in with this address.'}</small>
        </label>
      </div>
    </fieldset>

    <fieldset>
      <legend>Congregation</legend>
      <div class="grid-2">
        <label>Congregation *${congregationSelect(u.congregation)}</label>
      </div>
      <p class="hint">The congregation determines the SMPW locations: every location it is assigned to. New Clark City is open to all congregations in TL3, TL4 &amp; TL5.</p>
    </fieldset>`;
}

function detailFields(u, mode) {
  const a = u.availability || {};
  const serving = u.servingAs || [];
  return html`
    <fieldset>
      <legend>Serving as</legend>
      <div class="grid-2">
        <div class="field">
          <div class="check-grid">
            ${SERVING.map((s) => html`<label class="inline"><input type="checkbox" name="servingAs" value="${s}" ${chk(serving.includes(s))}> ${s}</label>`)}
          </div>
        </div>
        <div class="field">
          <span class="field-label">Gender</span>
          <div class="radio-row">
            <label class="inline"><input type="radio" name="gender" value="M" ${chk(u.gender === 'M')}> Male</label>
            <label class="inline"><input type="radio" name="gender" value="F" ${chk(u.gender === 'F')}> Female</label>
          </div>
        </div>
      </div>
      <div class="grid-2">
        <label>Birthdate<input name="birthdate" type="date" max="${todayISO()}" value="${u.birthdate || ''}"></label>
      </div>
      <p class="hint">Seen only by you, your Location Keyman and the coordinators.</p>
    </fieldset>
    ${trainingFields(u)}
${mode === 'profile' ? html`
    <fieldset>
      <legend>Notifications</legend>
      <label class="inline"><input type="checkbox" name="emailNotifications" ${chk(u.emailNotifications !== false)}> E-mail me notifications</label>
      <p class="hint">Shift reminders, new shifts, removals, cancellations and account approval are also sent to your e-mail address.</p>
    </fieldset>` : ''}

    <fieldset>
      <legend>Weekday availability</legend>
      <p class="hint">Your Location Keyman uses this to schedule you.
        M = Morning · A = Afternoon · E = Evening · H = Half day · F = Full day · NA = Not available</p>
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
      <legend>Approval (Location Keyman / coordinator)</legend>
      <div class="grid-2">
        ${u.locked ? html`<div class="field">
          <span class="field-label">Status</span>
          <p>${STATUS_LABEL[u.status] || u.status}</p>
          <input type="hidden" name="status" value="${u.status}">
        </div>` : html`<label>Status
          <select name="status">
            ${Object.entries(STATUS_LABEL).map(([k, v]) => html`<option value="${k}" ${sel((u.status || 'approved') === k)}>${v}</option>`)}
          </select>
        </label>`}
        <label>S-73 approved on<input name="s73ApprovedDate" type="date" value="${u.s73ApprovedDate || ''}"></label>
      </div>
      ${u.privacyConsentAt ? html`<p class="hint">Data privacy consent given ${new Date(u.privacyConsentAt).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}.</p>` : ''}
      ${u.locked ? html`<p class="hint">Only the app owners can change this person's role, status or e-mail, or delete them.</p>` : ''}
      ${me?.role === 'admin' && !u.locked ? html`
      <div class="grid-2">
        <label>App role
          <select name="role">
            ${ROLE_CHOICES.map(([role, title, label]) => html`<option value="${role}:${title}" ${sel((u.role || 'volunteer') === role && validTitle(role, u.title || '') === title)}>${label}</option>`)}
          </select>
          <small class="muted">Assistants and the Circuit Overseer have the same access as the role they assist.</small>
        </label>
        <div class="field">
          <span class="field-label">Location Keyman for</span>
          <div class="check-grid">
            ${store.locations({ includeInactive: true }).map((l) => html`<label class="inline"><input type="checkbox" name="locationIds" value="${l.id}" ${chk((u.locationIds || []).includes(l.id))}> ${l.name}</label>`)}
          </div>
        </div>
      </div>` : ''}
      ${(u.role || 'volunteer') === 'volunteer' ? html`
      <div class="field">
        <span class="field-label">Also serves at</span>
        <div class="check-grid">
          ${store.locations({ includeInactive: true }).filter((l) => !l.openToAll && !store.congregationLocations(u).includes(l)).map((l) => html`<label class="inline"><input type="checkbox" name="extraLocationIds" value="${l.id}" ${chk((u.extraLocationIds || []).includes(l.id))}> ${l.name}</label>`)}
        </div>
        <small class="muted">For a volunteer qualified for a location their congregation is not assigned to. Its Location Keyman can then schedule them; the congregation's own locations stay as they are.</small>
      </div>` : ''}
      <label>Notes (visible to Location Keymen only)<textarea name="notes" rows="2">${u.notes || ''}</textarea></label>
    </fieldset>`;
}

/**
 * mode: 'profile' – signed-in user: basics, serving as and availability
 *       'manage'  – Location Keyman / coordinator: the same plus approval
 */
export function volunteerForm(u = {}, mode = 'manage', me = null) {
  return html`
  <form id="vol-form" class="form" data-mode="${mode}" novalidate>
    <input type="hidden" name="id" value="${u.id || ''}">
    ${u.id ? photoField(u) : ''}
    ${basicsFields(u, mode)}
    ${detailFields(u, mode)}
    ${mode === 'manage' ? approvalFields(u, me) : ''}
    <p class="form-error" role="alert" hidden></p>
  </form>`;
}

export function bindVolunteerForm(form) {
  bindTrainingFields(form);
  bindCongregationSearch(form);
  // A photo is added once the person exists: it is saved on its own, not with the form.
  const id = form.querySelector('input[name=id]').value;
  if (id) bindPhotoField(form, store.user(id) || { id });
  foldSections(form);
  const mobile = form.querySelector('input[name=mobile]');
  mobile.addEventListener('blur', () => {
    const n = normalizePHMobile(mobile.value);
    if (n) mobile.value = n;
  });
  const mi = form.querySelector('input[name=middleInitial]');
  mi?.addEventListener('input', () => {
    mi.value = mi.value.replace(/[^A-Za-zÑñ]/g, '').slice(0, 1).toUpperCase();
  });
}

export function readVolunteerForm(form, mode, existing = null) {
  const fd = new FormData(form);
  const get = (k) => String(fd.get(k) ?? '').trim();
  const congregation = get('congregation');
  const rawMobile = get('mobile');
  const mobile = normalizePHMobile(rawMobile);
  const data = {
    id: get('id') || undefined,
    firstName: get('firstName'),
    lastName: get('lastName'),
    mobile: mobile || rawMobile,
    email: get('email').toLowerCase(),
    congregation,
    birthdate: get('birthdate'),
    middleInitial: get('middleInitial').charAt(0).toUpperCase(),
    gender: get('gender'),
    servingAs: fd.getAll('servingAs'),
    availability: Object.fromEntries(WEEKDAYS.map(([k]) => [k, get(`avail_${k}`) || 'NA'])),
    weekendSat: Number(get('weekendSat')) || 0,
    weekendSun: Number(get('weekendSun')) || 0,
  };
  if (mode === 'profile') data.emailNotifications = !!fd.get('emailNotifications');
  const prep = readTrainingFields(fd);
  for (const [key, a] of Object.entries(prep)) Object.assign(data, { [`${key}Attended`]: a.attended, [`${key}Date`]: a.date });
  if (mode === 'manage') {
    data.status = get('status') || 'approved';
    data.s73ApprovedDate = get('s73ApprovedDate');
    data.notes = get('notes');
    data.extraLocationIds = fd.getAll('extraLocationIds');
    if (form.querySelector('select[name=role]')) {
      [data.role, data.title = ''] = get('role').split(':');
      data.locationIds = fd.getAll('locationIds');
    }
  }

  const errors = [];
  if (!data.firstName || !data.lastName) errors.push('Enter your first and last name.');
  if (!rawMobile && !data.email) errors.push('Enter a mobile number or e-mail address.');
  if (rawMobile && !mobile) errors.push('Mobile number must be a Philippine mobile number, e.g. 0917 123 4567.');
  if (data.email && !EMAIL_RE.test(data.email)) errors.push('E-mail address looks incorrect.');
  const isStaff = ['admin', 'keyman'].includes(data.role ?? existing?.role);
  if (!data.congregation && !isStaff) errors.push('Select your congregation.');
  return { data, errors };
}

export function showFormErrors(form, errors) {
  const box = form.querySelector('.form-error');
  box.hidden = !errors.length;
  box.textContent = errors.join(' ');
  if (errors.length) unfoldSections(form);
  if (errors.length) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// True when the volunteer has not yet filled in their availability.
export const needsAvailability = (u) => u.role === 'volunteer' && !u.availability;

export const availabilitySummary = (u) => (u.availability
  ? WEEKDAYS.map(([k, label]) => `${label.slice(0, 2)} ${u.availability[k] || 'NA'}`).join(' · ') +
    ` · Sat ×${u.weekendSat ?? 0} · Sun ×${u.weekendSun ?? 0}`
  : 'Not provided yet');
