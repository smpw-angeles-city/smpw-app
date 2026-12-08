// The preparation questions: has the volunteer attended the On-site Training and the SMPW Orientation,
// and when? Each is Yes or No with an optional date. Asked at sign-up, in the profile, and, until answered,
// on the dashboard and in a prompt at app start.
import { html, openModal, toast, busy, todayISO, fmtDate } from '../utils.js';
import { store } from '../store.js';
import { PREPARATION, unansweredPreparation } from '../shared/rules.js';

export const needsTrainingAnswer = (u) => unansweredPreparation(u).length > 0;

const fmt = (d) => fmtDate(d, { month: 'short', day: 'numeric', year: 'numeric' });
// "Yes · 14 Mar 2026", "Yes", "No" or '' for one question.
export function answerLabel(u, key) {
  const a = u[`${key}Attended`];
  if (a === 'yes') return u[`${key}Date`] ? `Yes · ${fmt(u[`${key}Date`])}` : 'Yes';
  return a === 'no' ? 'No' : '';
}

// Fields for the sign-up and volunteer forms. `required` marks them for sign-up.
export function trainingFields(u, { required = false } = {}) {
  return html`${PREPARATION.map(({ key, label }) => {
    const a = u[`${key}Attended`] || '';
    return html`
    <fieldset class="training-fields${a || required ? '' : ' needs-answer'}" data-prep="${key}">
      <legend>${label}</legend>
      <div class="field">
        <span class="field-label">Have you attended the ${label}?${required ? ' *' : ''}</span>
        <div class="radio-row">
          <label class="inline"><input type="radio" name="${key}Attended" value="yes" ${a === 'yes' ? 'checked' : ''}> Yes</label>
          <label class="inline"><input type="radio" name="${key}Attended" value="no" ${a === 'no' ? 'checked' : ''}> No</label>
        </div>
      </div>
      <label class="training-date" ${a === 'yes' ? '' : 'hidden'}>When? (optional, leave empty if you don't remember)
        <input type="date" name="${key}Date" max="${todayISO()}" value="${u[`${key}Date`] || ''}"></label>
    </fieldset>`;
  })}`;
}

export function bindTrainingFields(root) {
  for (const set of root.querySelectorAll('[data-prep]')) {
    const date = set.querySelector('.training-date');
    set.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => {
      date.hidden = set.querySelector('input[type=radio]:checked')?.value !== 'yes';
    }));
  }
}

// { training: { attended, date }, orientation: {...} } from a form; unanswered questions are left out.
export function readTrainingFields(fd) {
  const out = {};
  for (const { key } of PREPARATION) {
    const attended = String(fd.get(`${key}Attended`) || '');
    if (attended) out[key] = { attended, date: attended === 'yes' ? String(fd.get(`${key}Date`) || '') : '' };
  }
  return out;
}

// The prompt after sign-in, for the questions not yet answered. "Later" brings it back at the next start.
export function openTrainingPrompt(onDone) {
  const me = store.current();
  const open = unansweredPreparation(me);
  const m = openModal('Your SMPW preparation', html`
    <p>Hi ${me.firstName || me.name}! ${open.length > 1 ? 'Two quick questions' : 'One quick question'} before you go on.</p>
    <form id="training-form" class="form">${trainingFields(me)}</form>
    <p class="hint">If not yet, your Location Keyman will schedule you.</p>
    <div class="actions">
      <button class="btn" data-close>Later</button>
      <button class="btn btn-primary" data-save>Save answers</button>
    </div>`);
  // Questions already answered are not asked again here.
  for (const { key } of PREPARATION) if (!open.some((p) => p.key === key)) m.el.querySelector(`[data-prep="${key}"]`)?.remove();
  bindTrainingFields(m.el);
  m.el.querySelector('[data-save]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const answers = readTrainingFields(new FormData(m.el.querySelector('#training-form')));
    if (open.some((p) => !answers[p.key])) return toast('Please answer Yes or No for each question.', 'error');
    const r = await store.saveTraining(answers);
    if (!r.ok) return toast(r.error, 'error');
    m.close();
    const no = Object.values(answers).some((a) => a.attended === 'no');
    toast(no ? 'Thank you. Your Location Keyman will schedule you.' : 'Thank you!', 'success');
    onDone?.();
  }));
}
