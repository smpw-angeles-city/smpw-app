// A person's photo: uploaded by the person on their profile, and only shown on the form their Location
// Keyman or a coordinator edits. The picture is shrunk here, in the app, before it is sent, and saved at once (it
// does not wait for the form's Save button).
import { html, toast, busy, confirmDialog } from '../utils.js';
import { store } from '../store.js';

const MAX_SIDE = 480; // pixels on the longer side: enough to recognise a face, small to store and load
const MAX_CHARS = 150_000;

// The chosen picture file as a small JPEG data URL, or '' when it cannot be made small enough.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // a see-through picture gets a white background
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.55]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_CHARS) return data;
    }
    return '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Puts a photo (a data URL, or '' for none) into a frame element.
export function showPhoto(frame, data) {
  if (!data) {
    frame.innerHTML = '<span class="muted small">No photo</span>';
    return;
  }
  const img = document.createElement('img');
  img.alt = 'Photo';
  img.src = data;
  frame.replaceChildren(img);
}

// Only the person can add, change or remove their photo (the server refuses anyone else).
const isOwn = (u) => u.id === store.current()?.id;

export function photoField(u) {
  return html`
    <fieldset class="photo-field" data-open>
      <legend>Photo</legend>
      <div class="photo-row">
        <div class="photo-frame" data-photo-frame><span class="muted small">${u.photoAt ? 'Loading…' : 'No photo'}</span></div>
        <div class="grow">
          ${isOwn(u) ? html`<p class="hint">Please upload a passport-size photo or ID photo.</p>
          <div class="actions left wrap">
            <label class="btn file-btn"><span data-photo-label>${u.photoAt ? 'Change photo' : 'Upload photo'}</span><input type="file" accept="image/*" data-photo-file hidden></label>
            <button type="button" class="btn btn-ghost-danger" data-photo-remove ${u.photoAt ? '' : 'hidden'}>Remove</button>
          </div>` : html`<p class="hint">Only the volunteer can add or change this photo, in My Profile.</p>`}
        </div>
      </div>
    </fieldset>`;
}

export function bindPhotoField(root, u) {
  const box = root.querySelector('.photo-field');
  if (!box) return;
  const frame = box.querySelector('[data-photo-frame]');
  const file = box.querySelector('[data-photo-file]');
  const remove = box.querySelector('[data-photo-remove]');
  if (!isOwn(u)) {
    store.photo(store.user(u.id) || u).then((data) => showPhoto(frame, data));
    return;
  }
  const show = (data) => {
    showPhoto(frame, data);
    remove.hidden = !data;
    box.querySelector('[data-photo-label]').textContent = data ? 'Change photo' : 'Upload photo';
  };
  // The record as it is now: its photo version changes with every upload.
  const person = () => store.user(u.id) || u;
  store.photo(person()).then(show);

  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen) return;
    const data = await shrink(chosen).catch(() => '');
    if (!data) return toast('That picture could not be used. Please choose another.', 'error');
    await busy(file.closest('.btn'), async () => {
      const r = await store.savePhoto(u.id, data);
      if (!r.ok) return toast(r.error, 'error');
      show(data);
      toast('Photo saved.', 'success');
    });
  });
  remove.addEventListener('click', async () => {
    if (!await confirmDialog('Remove this photo?', { okLabel: 'Remove', danger: true })) return;
    await busy(remove, async () => {
      const r = await store.savePhoto(u.id, '');
      if (!r.ok) return toast(r.error, 'error');
      show('');
      toast('Photo removed.', 'success');
    });
  });
}
