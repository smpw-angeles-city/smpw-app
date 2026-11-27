// Shared helpers: safe HTML templating, dates, UI primitives (toast, modal), file export.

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

export const uid = (p = 'id') =>
  `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ---------- Dates (all local time, ISO yyyy-mm-dd strings) ----------
export const pad = (n) => String(n).padStart(2, '0');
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
export const todayISO = () => toISO(new Date());

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const fmtDate = (iso, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  fromISO(iso).toLocaleDateString('en-PH', opts);
export const fmtLongDate = (iso) =>
  fmtDate(iso, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
export const fmtTime = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const slotParts = (slot) => slot.split('-');
export const slotLabel = (slot) => {
  const [a, b] = slotParts(slot);
  return `${fmtTime(a)} – ${fmtTime(b)}`;
};
export const slotHours = (slot) => {
  const [a, b] = slotParts(slot);
  return (toMinutes(b) - toMinutes(a)) / 60;
};
export const slotStart = (date, slot) => {
  const d = fromISO(date);
  const [h, m] = slotParts(slot)[0].split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
};
export const slotsOverlap = (a, b) => {
  const [a1, a2] = slotParts(a).map(toMinutes);
  const [b1, b2] = slotParts(b).map(toMinutes);
  return a1 < b2 && b1 < a2;
};
// Maps a slot to the S-73 availability symbol: M = morning, A = afternoon, E = evening.
export const slotPeriod = (slot) => {
  const h = toMinutes(slotParts(slot)[0]) / 60;
  return h < 12 ? 'M' : h < 17 ? 'A' : 'E';
};
export const isValidSlot = (s) => /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(s) &&
  toMinutes(slotParts(s)[1]) > toMinutes(slotParts(s)[0]);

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

const icsStamp = (d) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const icsText = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

// Calendar file for one or more shifts; times are Asia/Manila local.
export function buildICS(events) {
  const now = new Date();
  const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SMPW Angeles City//Scheduler//EN', 'CALSCALE:GREGORIAN'];
  for (const ev of events) {
    const start = slotStart(ev.date, ev.slot);
    const end = slotStart(ev.date, `${slotParts(ev.slot)[1]}-23:59`);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.id}@smpw-angeles-city`,
      `DTSTAMP:${utc}`,
      `DTSTART;TZID=Asia/Manila:${icsStamp(start)}`,
      `DTEND;TZID=Asia/Manila:${icsStamp(end)}`,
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

export const whatsappLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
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
