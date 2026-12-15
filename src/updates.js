/* updates.js: keeping the desktop app current, the way quiet.md does it.

   - 10 s after launch, then every 6 hours (and when the window comes back
     after that long), ask the native side for a newer release. A newer one
     downloads and is verified in the background, with no dialog.
   - Only once it is verified does anything appear: a green button at the
     right of the header, and once per version a notice with Restart now and
     Later. One click installs it and restarts glance.
   - Settings > About has the switch and Check now. With the switch off,
     glance makes no network requests unless Check now is pressed.

   The browser build has nothing to update, so this does nothing there. */

import { isTauri } from './platform.js';

const AUTO_KEY = 'glance.autoUpdate';
const SEEN_KEY = 'glance.updateSeen';
const FIRST_CHECK = 10_000;
const EVERY = 6 * 60 * 60_000;
const RETRY = 30 * 60_000;

const read = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage off: keep it for this session */ }
};

const state = {
  available: false, // true in the desktop app
  auto: read(AUTO_KEY, true),
  status: 'idle',   // idle | checking | current | ready | installing | error | unsupported
  version: null,    // the version that is ready
  error: '',
  lastCheck: 0,
};
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn({ ...state }); };

let timer = null;
let options = { hasUnsaved: () => false, flash: () => {} };
let button = null;
let notice = null;

function schedule(delay) {
  clearTimeout(timer);
  timer = state.auto ? setTimeout(() => check(), delay) : null;
}

async function check({ manual = false } = {}) {
  if (!state.available || ['checking', 'installing', 'unsupported'].includes(state.status)) return;
  if (state.status === 'ready') { if (manual) emit(); return; }
  state.status = 'checking';
  state.error = '';
  emit();
  try {
    const ready = await window.__TAURI__.core.invoke('update_check');
    state.lastCheck = Date.now();
    if (ready?.version) {
      state.status = 'ready';
      state.version = ready.version;
      showReady();
    } else {
      state.status = 'current';
      schedule(EVERY);
    }
  } catch (e) {
    // Offline or GitHub unreachable: stay quiet and try again later.
    state.status = 'error';
    state.error = String(e?.message || e || 'Unknown error');
    console.warn('[glance] update check failed:', e);
    schedule(RETRY);
  }
  emit();
}

async function install() {
  if (state.status !== 'ready') return;
  if (options.hasUnsaved() && !window.confirm('Restart to update? Unsaved changes will be lost.')) return;
  state.status = 'installing';
  hideNotice();
  emit();
  try {
    // Windows hands over to the installer and closes glance; macOS and Linux
    // restart into the new version. Either way this call doesn't come back.
    await window.__TAURI__.core.invoke('update_install');
  } catch (e) {
    state.status = 'ready';
    emit();
    options.flash(`Couldn't install the update: ${e?.message || e}`);
  }
}

function setAuto(on) {
  if (state.status === 'unsupported') return;
  state.auto = !!on;
  write(AUTO_KEY, state.auto);
  if (state.auto && state.status !== 'ready') schedule(state.lastCheck ? Math.max(0, state.lastCheck + EVERY - Date.now()) : FIRST_CHECK);
  else if (!state.auto) { clearTimeout(timer); timer = null; }
  emit();
}

/* ---- what the reader sees ---- */

function showReady() {
  if (button) {
    button.hidden = false;
    button.title = `Restart to update to glance ${state.version}`;
    button.setAttribute('aria-label', button.title);
  }
  if (read(SEEN_KEY, null) === state.version || !notice) return;
  write(SEEN_KEY, state.version);
  notice.querySelector('.update-notice-text').textContent = `glance ${state.version} is ready. Restart to update.`;
  notice.hidden = false;
}

function hideNotice() { if (notice) notice.hidden = true; }

function buildButton() {
  const toolbar = document.getElementById('toolbar');
  if (!toolbar) return null;
  const el = document.createElement('button');
  el.id = 'btn-update';
  el.type = 'button';
  el.hidden = true;
  el.innerHTML = '<span class="update-dot" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></span>';
  el.addEventListener('click', install);
  toolbar.prepend(el);
  return el;
}

function buildNotice() {
  const el = document.createElement('div');
  el.id = 'update-notice';
  el.setAttribute('role', 'status');
  el.hidden = true;
  el.innerHTML = '<span class="update-notice-text"></span><span class="update-notice-actions"><button type="button" class="update-later">Later</button><button type="button" class="update-now">Restart now</button></span>';
  el.querySelector('.update-later').addEventListener('click', hideNotice);
  el.querySelector('.update-now').addEventListener('click', install);
  document.body.append(el);
  return el;
}

/** Start checking (desktop only). `hasUnsaved` guards the restart; `flash`
 * reports an install that failed. */
export async function initUpdates(opts = {}) {
  options = { ...options, ...opts };
  if (!isTauri()) return;
  state.available = true;
  // The portable zip (and an MSI install) can't replace itself: say so, never check.
  let supported = true;
  try { supported = await window.__TAURI__.core.invoke('update_supported'); } catch { /* older shell: assume yes */ }
  if (!supported) { state.status = 'unsupported'; emit(); return; }
  button = buildButton();
  notice = buildNotice();
  schedule(FIRST_CHECK);
  addEventListener('focus', () => {
    if (state.auto && state.status !== 'ready' && state.lastCheck && Date.now() - state.lastCheck > EVERY) schedule(0);
  });
  emit();
}

/** For Settings > About. */
export const updates = {
  get: () => ({ ...state }),
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  check: () => check({ manual: true }),
  install,
  setAuto,
};
