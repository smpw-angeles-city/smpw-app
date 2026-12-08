// The on-site training question: has the volunteer attended the SMPW orientation, and when? Asked in the
// profile, on the dashboard and in a prompt at app start until answered. The date is optional.
import { html, openModal, toast, busy, todayISO, fmtDate } from '../utils.js';
import { store } from '../store.js';

export const needsTrainingAnswer = (u) =>
  !!u && u.role === 'volunteer' && !['declined', 'inactive'].includes(u.status) && !u.trainingAttended;

export function trainingLabel(u) {
  if (u.trainingAttended === 'yes') return u.trainingDate ? `Yes · ${fmtDate(u.trainingDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Yes';
  if (u.trainingAttended === 'no') return 'Not yet';
  return '';
}

// Fields for the volunteer form (profile and Location Keyman edit).
export function trainingFields(u) {
  const a = u.trainingAttended || '';
  return html`
    <fieldset class="training-fields${a ? '' : ' needs-answer'}">
      <legend>On-site training</legend>
      <div class="field">
        <span class="field-label">Have you attended the SMPW on-site training (orientation)?</span>
        <div class="radio-row">
          <label class="inline"><input type="radio" name="trainingAttended" value="yes" ${a === 'yes' ? 'checked' : ''}> Yes</label>
          <label class="inline"><input type="radio" name="trainingAttended" value="no" ${a === 'no' ? 'checked' : ''}> Not yet</label>
        </div>
      </div>
      <label class="training-date" ${a === 'yes' ? '' : 'hidden'}>When? (leave empty if you don't remember)
        <input type="date" name="trainingDate" max="${todayISO()}" value="${u.trainingDate || ''}"></label>
    </fieldset>`;
}

export function bindTrainingFields(root) {
  const date = root.querySelector('.training-date');
  if (!date) return;
  root.querySelectorAll('[name=trainingAttended]').forEach((r) => r.addEventListener('change', () => {
    date.hidden = root.querySelector('[name=trainingAttended]:checked')?.value !== 'yes';
  }));
}

// The prompt after sign-in. Closing it without answering is allowed; it comes back at the next start.
export function openTrainingPrompt(onDone) {
  const me = store.current();
  const m = openModal('On-site training', html`
    <p>Hi ${me.firstName || me.name}! One quick question before you go on.</p>
    <form id="training-form" class="form">${trainingFields(me)}</form>
    <p class="hint">If not yet, your Location Keyman will schedule you for one.</p>
    <div class="actions">
      <button class="btn" data-close>Later</button>
      <button class="btn btn-primary" data-save>Save answer</button>
    </div>`);
  bindTrainingFields(m.el);
  m.el.querySelector('[data-save]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const fd = new FormData(m.el.querySelector('#training-form'));
    const attended = fd.get('trainingAttended');
    if (!attended) return toast('Please choose Yes or Not yet.', 'error');
    const r = await store.saveTraining(attended, attended === 'yes' ? String(fd.get('trainingDate') || '') : '');
    if (!r.ok) return toast(r.error, 'error');
    m.close();
    toast(attended === 'yes' ? 'Thank you!' : 'Thank you. Your Location Keyman will schedule you for the training.', 'success');
    onDone?.();
  }));
}
