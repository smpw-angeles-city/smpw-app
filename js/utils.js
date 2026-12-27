// Shared helpers: safe HTML templating, dates, UI primitives (toast, modal), file export.
import { fmtDate, pad, slotParts, slotStartMs, todayManila } from './shared/dates.js';

export { pad, ageOn, fmtDate, fmtTime, slotParts, slotLabel, slotHours, slotsOverlap, isValidSlot } from './shared/dates.js';

class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s ?? ''));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function fmt(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(fmt).join('');
  return esc(v);
}

// Tagged template: interpolated values are escaped unless wrapped in raw() or produced by html``.
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) out += fmt(vals[i]);
  });
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// The privacy notice (links/privacy.html). Always the live address, in a new tab: the phone apps hand it to
// the phone's browser, so the app stays where it was.
export const privacyLink = () => html`<p class="privacy-link"><a href="https://smpw.zealient.dev/privacy" target="_blank" rel="noopener">Privacy notice</a></p>`;

// ---------- Dates ----------
// Shift times and "today" are Asia/Manila whatever the device is set to (shared/dates.js).
// The Date-based helpers below only do calendar arithmetic for laying out weeks and months.
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const startOfWeek = (d) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(x, -((x.getDay() + 6) % 7)); // Monday
};
export const todayISO = () => todayManila();

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const fmtLongDate = (iso) =>
  fmtDate(iso, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

export const slotStart = (date, slot) => new Date(slotStartMs(date, slot));
// Maps a slot to the S-73 availability symbol: M = morning, A = afternoon, E = evening.
export const slotPeriod = (slot) => {
  const h = Number(slotParts(slot)[0].split(':')[0]);
  return h < 12 ? 'M' : h < 17 ? 'A' : 'E';
};

export const timeAgo = (isoTs) => {
  const s = (Date.now() - new Date(isoTs).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(isoTs).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
};

export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');

// ---------- UI primitives ----------
export function toast(msg, type = 'info') {
  let host = $('#toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

// Phone-sized screen: the layout switches to the app style (bottom tabs, bottom sheets, folded forms).
export const isPhone = () => window.matchMedia('(max-width: 640px)').matches;

// On phones, each section (fieldset) of a long form folds into one line: its title and a summary of the
// answers. Sections that still need an answer (or are marked data-open) start open; tapping the line opens
// or closes a section.
export function foldSections(form) {
  if (!isPhone()) return;
  for (const set of form.querySelectorAll(':scope > fieldset')) {
    const legend = set.querySelector(':scope > legend');
    if (!legend) continue;
    const title = legend.textContent.trim();
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'fold-head';
    head.innerHTML = '<span class="fold-title"></span><span class="fold-sum"></span><span class="fold-chev" aria-hidden="true"></span>';
    head.querySelector('.fold-title').textContent = title;
    legend.replaceChildren(head);
    set.classList.add('fold');
    const update = () => { head.querySelector('.fold-sum').textContent = foldSummary(set); };
    const setOpen = (open) => {
      set.classList.toggle('collapsed', !open);
      head.setAttribute('aria-expanded', String(open));
      update();
    };
    head.addEventListener('click', () => setOpen(set.classList.contains('collapsed')));
    set.addEventListener('change', update);
    const empty = [...set.querySelectorAll('[required]')].some((el) => (el.type === 'checkbox' ? !el.checked : !el.value));
    setOpen(set.classList.contains('needs-answer') || 'open' in set.dataset || empty);
  }
}

// Opens every folded section, e.g. so a form's errors can be seen.
export const unfoldSections = (form) => form.querySelectorAll('.fold.collapsed .fold-head').forEach((h) => h.click());

function foldSummary(set) {
  const parts = [];
  for (const el of set.querySelectorAll('input, select, textarea')) {
    if (el.type === 'hidden' || el.closest('[hidden]')) continue;
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (el.checked) parts.push(el.closest('label')?.textContent.trim() || 'Yes');
    } else if (el.tagName === 'SELECT') {
      if (el.value) parts.push(el.selectedOptions[0]?.textContent.trim());
    } else if (el.value.trim()) {
      parts.push(el.type === 'date' ? fmtDate(el.value, { month: 'short', day: 'numeric', year: 'numeric' }) : el.value.trim());
    }
  }
  return parts.filter(Boolean).join(' · ') || 'Not filled in';
}

export function openModal(title, body, { wide = false, onMount } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal${wide ? ' modal-wide' : ''}`;
  dlg.innerHTML = String(html`
    <div class="modal-head">
      <h2>${title}</h2>
      <button class="icon-btn" data-close aria-label="Close">✕</button>
    </div>
    <div class="modal-body">${body}</div>`);
  document.body.appendChild(dlg);
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) close();
  });
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dlg.showModal();
  const api = { el: dlg, close };
  onMount?.(api);
  return api;
}

// Runs an async action with its button disabled, so a slow connection cannot submit twice.
export async function busy(btn, fn) {
  if (btn.disabled) return undefined;
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
  }
}

export function confirmDialog(message, { okLabel = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal('Please confirm', html`
      <p>${message}</p>
      <div class="actions">
        <button class="btn" data-close>Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${okLabel}</button>
      </div>`);
    m.el.querySelector('[data-ok]').addEventListener('click', () => {
      done = true;
      m.close();
      resolve(true);
    });
    m.el.addEventListener('close', () => !done && resolve(false));
  });
}

export function download(filename, content, mime = 'text/plain') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 100);
}

export const toCSV = (rows) =>
  rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');

const icsStamp = (date, time) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const icsText = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

// Calendar file for one or more shifts; times are Asia/Manila local.
export function buildICS(events) {
  const now = new Date();
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SMPW Angeles City//Scheduler//EN', 'CALSCALE:GREGORIAN'];
  for (const ev of events) {
    const [start, end] = slotParts(ev.slot);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.id.replace(/[^\w-]/g, '-')}@smpw-angeles-city`,
      `DTSTAMP:${utc}`,
      `DTSTART;TZID=Asia/Manila:${icsStamp(ev.date, start)}`,
      `DTEND;TZID=Asia/Manila:${icsStamp(ev.date, end)}`,
      `SUMMARY:${icsText(`SMPW – ${ev.location}`)}`,
      `LOCATION:${icsText(ev.location)}`,
      `DESCRIPTION:${icsText(ev.description || '')}`,
      'BEGIN:VALARM', 'TRIGGER:-PT12H', 'ACTION:DISPLAY', 'DESCRIPTION:SMPW shift reminder', 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export const smsLink = (text) => `sms:?&body=${encodeURIComponent(text)}`;
export const mailLink = (to, subject, body) =>
  `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard', 'success');
  } catch {
    toast('Could not copy – please copy manually', 'error');
  }
}

// Opens the phone's share menu (Messenger, Viber, SMS...) with the text. In the app this is Capacitor's
// Share plugin, because Android's web view has no navigator.share; in a browser it is navigator.share.
// Where neither exists (most computers), the text is copied so it can be pasted into a chat.
export async function shareText(text, title = 'SMPW shift') {
  const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.Share : null;
  try {
    if (native) return void (await native.share({ title, text, dialogTitle: 'Share with your team' }));
    if (navigator.share) return void (await navigator.share({ title, text }));
  } catch (e) {
    if (e?.name === 'AbortError' || /cancel/i.test(e?.message || '')) return; // closed the menu
  }
  await copyText(text);
}
