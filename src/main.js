/* main.js — glance orchestrator: state, rendering, edit mode, files, PWA glue. */

import { matchFilename } from './filter.js';
import { resizePanel, resizeSplit } from './panels.js';
import { createMenu } from './menu.js';
import { createRenderer } from './pipeline.js';
import { applyTheme } from './theme.js';
import { createSettings } from './settings.js';
import { pickFile, saveFile, fromDrop, fromHandle } from './files.js';
import { ICONS } from './icons.js';
import { isTauri, initNativeLaunch, watchFile, pickNativeDocument, saveNativeDocument, openNativePath } from './platform.js';
import * as find from './find.js';
import * as folder from './folder.js';
import * as outline from './outline.js';
import { renderDiagrams, hasDiagrams } from './diagrams.js';
import { initDiagramViewer } from './viewer.js';
import { decodeText, encodeText, readFileText } from './text.js';
import { diffBlocks } from './changes.js';
import { searchText } from './search.js';
import { initUpdates, updates } from './updates.js';
import { isRelativeLink } from './wikilinks.js';

const els = {
  content: document.getElementById('content'),
  editor: document.getElementById('editor'),
  workspace: document.getElementById('workspace'),
  empty: document.getElementById('empty'),
  recent: document.getElementById('recent'),
  toast: document.getElementById('toast'),
  btnOpen: document.getElementById('btn-open'),
  btnOpen2: document.getElementById('btn-open-2'),
  btnNew: document.getElementById('btn-new'),
  btnNew2: document.getElementById('btn-new-2'),
  btnSave: document.getElementById('btn-save'),
  btnEdit: document.getElementById('btn-edit'),
  btnSettings: document.getElementById('btn-settings'),
  btnImages: document.getElementById('btn-images'),
  btnWidth: document.getElementById('btn-width'),
  btnOutline: document.getElementById('btn-outline'),
  outline: document.getElementById('outline'),
  findbar: document.getElementById('findbar'),
  findInput: document.getElementById('find-input'),
  findCount: document.getElementById('find-count'),
  findPrev: document.getElementById('find-prev'),
  findNext: document.getElementById('find-next'),
  findClose: document.getElementById('find-close'),
  btnFolder: document.getElementById('btn-folder'),
  btnFolder2: document.getElementById('btn-folder-2'),
  btnSidebar: document.getElementById('btn-sidebar'),
  sidebar: document.getElementById('sidebar'),
  folderName: document.getElementById('folder-name'),
  fileTree: document.getElementById('file-tree'),
  fileFilter: document.getElementById('file-filter'),
  contentResults: document.getElementById('content-results'),
  btnFolderClose: document.getElementById('btn-folder-close'),
  documentBar: document.getElementById('document-bar'),
  tabs: document.getElementById('tabs'),
  documentStatus: document.getElementById('document-status'),
};

const state = {
  name: null,
  key: null,           // identity for scroll memory (path || name)
  text: '',
  savedText: '',
  handle: null,
  mode: 'read',        // 'read' | 'edit'
  imagesAllowed: false,
  dirty: false,
  theme: 'light',
  themeMode: 'system',
  readingWidth: false,
  root: null,          // folder-mode root directory handle
  docRoot: null,       // directory associated with this document
  relDir: null,        // current file's dir segments from root (null = not in folder)
  path: null,
  eol: '\n',           // the file's own line ending, restored on save
  bom: false,          // whether the file started with a UTF-8 BOM
};

const tabs = [];
let activeTab = null;
let nextTabId = 1;

function rememberActive() {
  if (!activeTab) return;
  for (const key of ['name', 'key', 'text', 'savedText', 'handle', 'mode', 'imagesAllowed', 'dirty', 'docRoot', 'relDir', 'path', 'eol', 'bom']) {
    activeTab[key] = state[key];
  }
  activeTab.scrollY = window.scrollY;
  activeTab.previewY = els.content.scrollTop;
  activeTab.editorY = els.editor.scrollTop;
}

function restoreActive(tab) {
  for (const key of ['name', 'key', 'text', 'savedText', 'handle', 'mode', 'imagesAllowed', 'dirty', 'docRoot', 'relDir', 'path', 'eol', 'bom']) {
    state[key] = tab[key];
  }
}

async function matchingTab(doc) {
  if (doc.path) return tabs.find((tab) => tab.path === doc.path);
  if (doc.handle) {
    for (const tab of tabs) {
      if (!tab.handle?.isSameEntry) continue;
      try { if (await tab.handle.isSameEntry(doc.handle)) return tab; } catch {}
    }
    return null;
  }
  return doc.key ? tabs.find((tab) => tab.key === doc.key) : null;
}

function renderTabs() {
  saveSession();
  els.documentBar.hidden = tabs.length === 0;
  document.body.classList.toggle('has-tabs', tabs.length > 0);
  els.tabs.replaceChildren();
  for (const tab of tabs) {
    const wrapper = document.createElement('div');
    wrapper.className = 'tab';
    wrapper._tab = tab;
    if (tab === activeTab) wrapper.classList.add('active');
    if (tab.preview) wrapper.classList.add('preview');
    wrapper.addEventListener('click', (event) => {
      if (!event.target.closest('.tab-close')) activateTab(tab);
    });
    wrapper.addEventListener('dblclick', (event) => {
      if (!event.target.closest('.tab-close')) keepTab(tab);
    });
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tab-select';
    button.setAttribute('role', 'tab');
    button.id = `tab-${tab.id}`;
    button.setAttribute('aria-controls', 'workspace');
    button.setAttribute('aria-selected', String(tab === activeTab));
    button.tabIndex = tab === activeTab ? 0 : -1;
    button.title = tab.path || tab.key || tab.name;
    button.textContent = tab.name;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.tabIndex = tab === activeTab ? 0 : -1;
    close.setAttribute('aria-label', tab.dirty ? `Close ${tab.name}, unsaved changes` : `Close ${tab.name}`);
    close.classList.toggle('dirty', tab.dirty);
    close.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span class="dirty-mark" aria-hidden="true"></span>';
    close.onclick = (event) => { event.stopPropagation(); closeTab(tab); };
    wrapper.append(button, close);
    els.tabs.append(wrapper);
  }
  const selected = els.tabs.querySelector('.active .tab-select');
  if (selected) els.workspace.setAttribute('aria-labelledby', selected.id);
  selected?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  els.documentStatus.textContent = activeTab ? (state.dirty ? 'Unsaved changes' : 'Saved') : '';
  els.btnSave.hidden = !activeTab?.dirty;
}

els.tabs.addEventListener('keydown', (event) => {
  if (event.target.getAttribute('role') !== 'tab') return;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Delete'].includes(event.key)) return;
  // Act on the tab that has focus, not whichever tab happens to be active.
  const focusedTab = event.target.closest('.tab')?._tab || activeTab;
  const current = tabs.indexOf(focusedTab);
  if (current < 0) return;
  event.preventDefault();
  if (event.key === 'Delete') { closeTab(focusedTab); return; }
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  activateTab(tabs[next]).then(() => els.tabs.querySelector('.active .tab-select')?.focus());
});

/* tiny localStorage JSON helpers */
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let renderer = null;
const rendererReady = createRenderer().then((r) => (renderer = r));

/* Theme mode: System / Light / Dark. `glance.themeMode` is the source of
 * truth; the old `glance.theme` key is only read once to migrate. */
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let settings = null;

function resolveTheme(mode = state.themeMode) {
  return mode === 'system' ? (darkQuery.matches ? 'dark' : 'light') : mode;
}

function redrawForTheme() {
  if (els.workspace.hidden || !hasDiagrams(els.content)) return;
  const y = window.scrollY;
  renderPreview().then(() => window.scrollTo({ top: y, left: 0, behavior: 'instant' }));
}

function syncSettings() {
  settings?.sync();
}

function applyThemeMode(mode, { persist = true } = {}) {
  const previous = state.theme;
  state.themeMode = mode;
  state.theme = resolveTheme(mode);
  applyTheme(state.theme, { persist: false });
  if (persist) store.set('glance.themeMode', mode);
  if (previous !== state.theme) redrawForTheme();
  syncSettings();
}

const legacyTheme = (() => {
  try { return localStorage.getItem('glance.theme'); } catch { return null; }
})();
state.themeMode = store.get('glance.themeMode',
  legacyTheme === 'light' || legacyTheme === 'dark' ? legacyTheme : 'system');
state.theme = resolveTheme();
applyTheme(state.theme, { persist: false });
darkQuery.addEventListener?.('change', () => {
  if (state.themeMode === 'system') applyThemeMode('system', { persist: false });
});

state.readingWidth = store.get('glance.readingWidth', true);
let remoteImagesDefault = store.get('glance.remoteImages', false);
state.showFrontmatter = store.get('glance.frontmatter', false);
state.imagesAllowed = remoteImagesDefault;

/* ---------------- rendering ---------------- */

let renderVersion = 0;
let renderTask = Promise.resolve();
let readerMoved = false;
for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
  addEventListener(event, () => { readerMoved = true; }, { passive: true });
}
function renderPreview() {
  renderTask = renderDocument();
  return renderTask;
}
async function printDocument() {
  if (els.content.getAttribute('aria-busy') === 'true') flash('Preparing document for print…');
  let pending;
  do { pending = renderTask; await pending; } while (pending !== renderTask);
  if (activeTab) window.print();
}
async function renderDocument() {
  const version = ++renderVersion;
  await rendererReady;
  if (version !== renderVersion) return;
  const tab = activeTab;
  if (!tab) return;
  revokeObjectUrls();
  const isCurrent = () => version === renderVersion && tab === activeTab;
  const large = state.text.length > 256 * 1024 && renderer.chunksAsync;
  const restoreY = tab.scrollY;
  readerMoved = false;
  outlineCount = 0;
  updateOutline();
  els.content.classList.toggle('large-document', !!large);
  els.content.replaceChildren();
  find.setContainer(els.content);
  let foundRemote = false;
  const options = { frontmatter: state.showFrontmatter };
  const chunks = large ? renderer.chunksAsync(state.text, options) : [renderer.render(state.text, options)];
  els.content.setAttribute('aria-busy', 'true');
  // A large document shows a quick render of its first screen while the full
  // parse runs; the first real chunk replaces it.
  let prefix = null;
  if (large) {
    prefix = document.createElement('div');
    prefix.className = 'render-chunk render-prefix';
    prefix.innerHTML = renderer.prefix(state.text, options);
    prefix.querySelectorAll('img').forEach((img) => { img.removeAttribute('srcset'); if (/^https?:/i.test(img.getAttribute('src') || '')) img.removeAttribute('src'); });
    addCopyButtons(prefix);
    els.content.append(prefix);
    window.scrollTo({ top: tab.scrollY, behavior: 'instant' });
  }
  let first = true;
  for await (const html of chunks) {
    if (!isCurrent()) return;
    prefix?.remove();
    prefix = null;
    const fragment = document.createElement('template');
    fragment.innerHTML = html;
    fragment.content.querySelectorAll('img').forEach((img) => {
      img.removeAttribute('srcset');
      const src = img.getAttribute('src') || '';
      if (/^https?:/i.test(src)) {
        img.dataset.remote = src;
        if (!state.imagesAllowed) img.removeAttribute('src');
        foundRemote = true;
      }
    });
    fragment.content.querySelectorAll('a[href^="http"]').forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    });
    addCopyButtons(fragment.content);
    if (large) {
      const section = document.createElement('div');
      section.className = 'render-chunk';
      section.append(fragment.content);
      els.content.append(section);
    } else els.content.append(fragment.content);
    els.btnImages.hidden = !foundRemote;
    if (first) {
      first = false;
      window.scrollTo({ top: tab.scrollY, behavior: 'instant' });
    }
    if (large) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (!isCurrent()) return;
  els.content.setAttribute('aria-busy', 'false');
  if (large && !readerMoved) window.scrollTo({ top: restoreY, behavior: 'instant' });
  outlineCount = outline.build(els.content);
  updateOutline();
  updateImagesButton();
  await resolveRelativeAssets(tab, version);
  if (!isCurrent()) return;
  await renderDiagrams(els.content, { theme: state.theme, isCurrent });
  if (isCurrent()) {
    outline.spy();
    if (!els.findbar.hidden && els.findInput.value) runFind();
  }
}

/* ---------------- folder mode: relative assets ---------------- */

let objectUrls = [];
function revokeObjectUrls() {
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
}

/* Normalize a relative path against the current file's dir → segments from root,
 * or null if it escapes the root or is empty. */
function resolveRel(relPath, baseDir = state.relDir) {
  const base = (baseDir || []).slice();
  for (const p of relPath.split('/')) {
    if (p === '' || p === '.') continue;
    if (p === '..') { if (!base.length) return null; base.pop(); }
    else base.push(p);
  }
  return base.length ? base : null;
}

function decodePath(value) {
  try { return decodeURIComponent(value); } catch { return null; }
}

/* In folder mode, swap relative <img> srcs for blob URLs read from disk. */
async function resolveRelativeAssets(tab, version) {
  if (!tab.docRoot || tab.relDir == null) return;
  for (const img of els.content.querySelectorAll('img[src]')) {
    const raw = img.getAttribute('src') || '';
    if (!raw || /^(https?:|data:|blob:)/i.test(raw)) continue;
    const decoded = decodePath(raw.split('#')[0].split('?')[0]);
    const segs = decoded && resolveRel(decoded, tab.relDir);
    if (!segs) continue;
    let res = await folder.resolveSegments(tab.docRoot, segs);
    // ![[picture.png]] names a file anywhere in the folder, as in Obsidian.
    if (!res && img.classList.contains('wikilink-image')) res = await findByName(tab.docRoot, segs[segs.length - 1]);
    if (version !== renderVersion) return;
    if (res) {
      try {
        const url = URL.createObjectURL(await res.fileHandle.getFile());
        if (version !== renderVersion) { URL.revokeObjectURL(url); return; }
        objectUrls.push(url);
        img.src = url;
      } catch { /* unreadable — leave as-is */ }
    }
  }
}

/* hover "copy" button on each code block */
function addCopyButtons(container = els.content) {
  container.querySelectorAll('pre').forEach((pre) => {
    const code = pre.querySelector('code');
    if (!code) return;
    const btn = document.createElement('button');
    btn.className = 'copy-btn';
    btn.type = 'button';
    btn.title = 'Copy';
    btn.setAttribute('aria-label', 'Copy code');
    btn.innerHTML = ICONS.copy;
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code.textContent); }
      catch { return; }
      btn.innerHTML = ICONS.check;
      btn.classList.add('copied');
      setTimeout(() => { btn.innerHTML = ICONS.copy; btn.classList.remove('copied'); }, 1200);
    });
    pre.appendChild(btn);
  });
}

function updateImages() {
  els.content.querySelectorAll('img[data-remote]').forEach((img) => {
    if (state.imagesAllowed) img.src = img.dataset.remote;
    else img.removeAttribute('src');
  });
  updateImagesButton();
}

function updateImagesButton() {
  els.btnImages.innerHTML = state.imagesAllowed ? ICONS.imageOff : ICONS.image;
  const label = state.imagesAllowed ? 'Hide remote images' : 'Load remote images';
  els.btnImages.title = label;
  els.btnImages.setAttribute('aria-label', label);
}

/* The toolbar button decides for the current document only. The Settings
 * switch sets the default for documents opened later, and the current one. */
function setTabImages(allowed) {
  state.imagesAllowed = !!allowed;
  if (activeTab) activeTab.imagesAllowed = state.imagesAllowed;
  updateImages();
}

function setImagesDefault(allowed) {
  remoteImagesDefault = !!allowed;
  store.set('glance.remoteImages', remoteImagesDefault);
  setTabImages(remoteImagesDefault);
  syncSettings();
}

/* ---------------- document lifecycle ---------------- */

/* A preview tab (opened by flipping through the sidebar with the arrow keys)
 * is replaced by the next flip, so browsing a folder doesn't pile up tabs.
 * Editing it, opening it deliberately, or double-clicking its tab keeps it. */
function keepTab(tab) {
  if (!tab?.preview) return;
  tab.preview = false;
  renderTabs();
}

async function loadDoc(doc, { preview = false } = {}) {
  const existing = await matchingTab(doc);
  if (existing) {
    await activateTab(existing);
    if (!preview) keepTab(existing);
    rememberRecent(existing);
    return;
  }
  const { text, eol, bom } = decodeText(doc.text || '');
  const tab = {
    id: nextTabId++, name: doc.name || 'untitled.md',
    key: doc.path || doc.key || doc.name || null,
    path: doc.path || null, text, savedText: text, eol, bom, handle: doc.handle || null,
    mode: doc.mode || 'read',
    imagesAllowed: remoteImagesDefault, dirty: false,
    docRoot: doc.docRoot || null, relDir: doc.relDir ?? null,
    scrollY: doc.key ? scrollStore[doc.key] || 0 : 0, previewY: 0, editorY: 0,
    preview,
  };
  const replaced = preview ? tabs.find((t) => t.preview && !t.dirty) : null;
  if (replaced) {
    replaced.editor?.remove();
    tabs.splice(tabs.indexOf(replaced), 1, tab);
  }
  else tabs.push(tab);
  rememberRecent(tab);
  await activateTab(tab);
}

async function activateTab(tab) {
  if (tab === activeTab) return;
  contextMenu.close();
  rememberActive();
  clearTimeout(renderTimer);
  closeFind();
  activeTab = tab;
  restoreActive(tab);
  if (els.editor) {
    els.editor.hidden = true; els.editor.removeAttribute('id');
    if (!els.editor.classList.contains('document-editor')) els.editor.remove();
  }
  if (!tab.editor) {
    tab.editor = document.createElement('textarea');
    tab.editor.className = 'document-editor';
    tab.editor.spellcheck = false;
    tab.editor.placeholder = '# Write markdown…';
    tab.editor.setAttribute('aria-label', 'Markdown editor');
    tab.editor.value = state.text;
    els.workspace.prepend(tab.editor);
  }
  els.editor = tab.editor;
  els.editor.id = 'editor';
  els.editor.hidden = false;
  els.empty.hidden = true;
  els.workspace.hidden = false;
  els.btnEdit.hidden = false;
  els.btnWidth.hidden = false;
  document.body.classList.toggle('mode-edit', state.mode === 'edit');
  updateModeButton();
  updateTitle();
  renderTabs();
  await renderPreview();
  if (tab !== activeTab) return;
  if (!els.content.classList.contains('large-document')) {
    window.scrollTo({ top: tab.scrollY, left: 0, behavior: 'instant' });
  }
  els.content.scrollTop = tab.previewY;
  els.editor.scrollTop = tab.editorY;
  if (state.mode === 'edit') els.editor.focus({ preventScroll: true });
  startWatch(tab);
  syncTreeActive();
}

async function closeTab(tab) {
  if (tab === activeTab) rememberActive();
  if (tab.dirty && !window.confirm(`Discard unsaved changes to ${tab.name}?`)) return false;
  const index = tabs.indexOf(tab);
  if (index < 0) return;
  tabs.splice(index, 1);
  tab.editor?.remove();
  if (tab !== activeTab) { renderTabs(); return true; }
  activeTab = null;
  renderVersion++;
  stopWatch();
  revokeObjectUrls();
  if (tabs.length) {
    await activateTab(tabs[Math.min(index, tabs.length - 1)]);
    els.tabs.querySelector('.active .tab-select')?.focus();
  } else {
    els.workspace.hidden = true;
    els.empty.hidden = false;
    renderRecent();
    els.btnEdit.hidden = true;
    els.btnWidth.hidden = true;
    els.btnImages.hidden = true;
    document.body.classList.remove('mode-edit');
    updateOutline();
    state.name = null;
    state.key = null;
    updateTitle();
    renderTabs();
    syncTreeActive();
  }
  return true;
}

/* ---------------- live-reload (external edits) ---------------- */

let pollTimer = null;
let lastMod = 0;

function stopWatch() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

function startWatch(doc) {
  stopWatch();
  if (isTauri() && doc.path) {
    watchFile(doc.path).then((file) => {
      if (file && activeTab === doc) externalUpdate(file.text);
    });
    return;
  }
  if (doc.handle && doc.handle.getFile) {                        // web: poll the handle
    doc.handle.getFile().then(async (f) => {
      if (activeTab !== doc) return;
      lastMod = f.lastModified;
      externalUpdate(await readFileText(f));
    }).catch(() => {});
    pollTimer = setInterval(pollHandle, 1500);
  }
}

async function pollHandle() {
  if (document.hidden || !state.handle || !state.handle.getFile) return;
  try {
    const f = await state.handle.getFile();
    if (f.lastModified > lastMod) { lastMod = f.lastModified; externalUpdate(await readFileText(f)); }
  } catch { /* file moved/removed — ignore */ }
}

/* Apply an on-disk change to the current doc, preserving scroll. Never clobbers
 * unsaved edits. */
function externalUpdate(raw) {
  const { text, eol, bom } = decodeText(raw);
  if (text === state.text && eol === state.eol && bom === state.bom) return;
  if (state.dirty) { flash('File changed on disk — unsaved edits kept'); return; }
  const y = window.scrollY;
  const updatingTab = activeTab;
  const before = renderer?.lastBlocks ?? [];
  Object.assign(state, { text, savedText: text, eol, bom });
  if (activeTab) Object.assign(activeTab, { text, savedText: text, eol, bom });
  els.editor.value = text;
  const task = renderPreview();
  task.then(() => {
    if (activeTab !== updatingTab || task !== renderTask) return;
    if (!readerMoved) window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    if (state.mode !== 'edit') markChanges(before, renderer.lastBlocks);
  });
}

/* Mark the blocks an outside change touched, with a bar in the left gutter.
 * The marks last until the next render: the next change, or a tab switch. */
function markChanges(before, after) {
  if (!before.length) return;
  const { changed, removed } = diffBlocks(before, after);
  if (!changed.size && !removed.size) return;
  const blocks = new Map();
  for (const el of els.content.querySelectorAll('[data-block]')) {
    // Fences carry the attribute on <code>; mark the whole <pre>.
    blocks.set(Number(el.dataset.block), el.tagName === 'CODE' ? el.closest('pre') || el : el);
  }
  // A block that scrolls (code, wide tables, diagrams) clips its own gutter
  // mark, so it gets a plain wrapper to carry the mark instead.
  const mark = (el, kind) => {
    if (!el) return;
    if (el.parentElement?.classList.contains('block-mark')) el = el.parentElement;
    else if (getComputedStyle(el).overflowX !== 'visible') {
      const wrap = document.createElement('div');
      wrap.className = 'block-mark';
      el.replaceWith(wrap);
      wrap.append(el);
      el = wrap;
    }
    el.classList.add(kind);
  };
  for (const index of changed) mark(blocks.get(index), 'block-changed');
  for (const index of removed) {
    if (index < after.length) mark(blocks.get(index), 'block-removed-before');
    else mark(blocks.get(after.length - 1), 'block-removed-after');
  }
  const runs = [...changed, ...removed].sort((a, b) => a - b)
    .filter((index, i, all) => i === 0 || index > all[i - 1] + 1).length;
  flash(`Updated from disk: ${runs} ${runs === 1 ? 'change' : 'changes'} marked`);
}

/* ---------------- folder mode ---------------- */

async function openFolder() {
  if (!folder.supported()) { flash('Folder mode needs a Chromium browser'); return; }
  const dir = await folder.pickDirectory();
  if (dir) useFolder(dir);
}

async function useFolder(dir) {
  let tree;
  try { tree = await folder.buildTree(dir); }
  catch (e) { console.warn(e); flash('Could not read folder'); return; }

  state.root = dir;
  folder.saveHandle('lastDir', dir);
  els.folderName.textContent = dir.name;
  els.folderName.title = dir.name;
  dispatchEvent(new CustomEvent('glance:folder', { detail: { name: dir.name } }));
  renderTree(tree);
  document.body.classList.add('has-sidebar');
  els.sidebar.hidden = false;
  els.btnSidebar.hidden = false;
  updateOutline();

  syncTreeActive();
  const firstBtn = els.fileTree.querySelector('.tree-file');
  if (!activeTab && firstBtn) selectTreeFile(firstBtn._node);
}

function renderTree(root) {
  els.fileFilter.value = '';
  clearContentSearch();
  treeExpansion = null;
  els.fileTree.innerHTML = '';
  els.fileTree.appendChild(buildTreeDom(root));
}

function buildTreeDom(node) {
  const ul = document.createElement('ul');
  for (const child of node.children) {
    const li = document.createElement('li');
    if (child.kind === 'dir') {
      const btn = document.createElement('button');
      btn.className = 'tree-dir';
      btn.type = 'button';
      const chev = document.createElement('span');
      chev.className = 'chev';
      chev.innerHTML = ICONS.chevronRight;
      btn.append(chev);
      btn.insertAdjacentHTML('beforeend', ICONS.folder);
      const span = document.createElement('span');
      span.textContent = child.name;
      btn.append(span);
      const sub = buildTreeDom(child);
      btn.setAttribute('aria-expanded', 'true');
      btn.addEventListener('click', () => {
        if (els.fileFilter.value) return;
        const open = li.classList.toggle('open');
        sub.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
      });
      li.classList.add('open');
      li.append(btn, sub);
    } else {
      const btn = document.createElement('button');
      btn.className = 'tree-file';
      btn.type = 'button';
      btn.innerHTML = ICONS.fileText;
      const span = document.createElement('span');
      span.textContent = child.name;
      btn.append(span);
      btn._node = child;
      btn.addEventListener('click', () => selectTreeFile(child));
      li.append(btn);
    }
    ul.append(li);
  }
  return ul;
}

let treeExpansion = null;
function filterTree() {
  const query = els.fileFilter.value;
  if (query && !treeExpansion) {
    treeExpansion = [...els.fileTree.querySelectorAll('.tree-dir')].map((button) => [button, button.getAttribute('aria-expanded') === 'true']);
  }
  for (const button of els.fileTree.querySelectorAll('.tree-file')) {
    const name = button._node.name;
    const match = matchFilename(name, query);
    button.parentElement.hidden = !match;
    const label = button.querySelector('span');
    label.replaceChildren();
    if (query && match) {
      const strong = document.createElement('strong');
      strong.textContent = name.slice(match.start, match.end);
      label.append(name.slice(0, match.start), strong, name.slice(match.end));
    } else label.textContent = name;
  }
  for (const button of [...els.fileTree.querySelectorAll('.tree-dir')].reverse()) {
    const row = button.parentElement;
    const list = row.querySelector(':scope > ul');
    row.hidden = !!query && ![...list.children].some((child) => !child.hidden);
    if (query) {
      list.hidden = false; row.classList.add('open'); button.setAttribute('aria-expanded', 'true');
    }
  }
  if (!query && treeExpansion) {
    for (const [button, open] of treeExpansion) {
      button.setAttribute('aria-expanded', String(open));
      button.parentElement.classList.toggle('open', open);
      button.parentElement.querySelector(':scope > ul').hidden = !open;
    }
    treeExpansion = null;
  }
}
/* ---- search inside the folder's files (same box as the name filter) ----
 * Plain substring search over the markdown files already in the tree, read on
 * demand and cached by modification time. No index, nothing in the background:
 * each keystroke abandons the previous run, and a run stops at SEARCH_LIMIT. */

const SEARCH_LIMIT = 200;
const SEARCH_PER_FILE = 20;
const searchCache = new WeakMap();
let searchRun = 0;
let searchTimer = null;

function scheduleContentSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchContents, 120);
}

function clearContentSearch() {
  searchRun++;
  clearTimeout(searchTimer);
  els.contentResults.hidden = true;
  els.contentResults.querySelector('ul').replaceChildren();
}

async function fileText(node) {
  const file = await node.handle.getFile();
  const cached = searchCache.get(node);
  if (cached?.modified === file.lastModified) return cached.text;
  const text = await readFileText(file);
  searchCache.set(node, { modified: file.lastModified, text });
  return text;
}

function resultItem(node, result, query) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'content-result';
  button.title = [...node.parentPath, node.name].join('/');
  const where = document.createElement('span');
  where.className = 'result-file';
  if (node.parentPath.length) {
    const dir = document.createElement('span');
    dir.className = 'result-dir';
    dir.textContent = `${node.parentPath.join('/')}/`;
    where.append(dir);
  }
  where.append(node.name);
  const line = document.createElement('span');
  line.className = 'result-line';
  line.textContent = `:${result.line}`;
  where.append(line);
  const text = document.createElement('span');
  text.className = 'result-text';
  const mark = document.createElement('mark');
  mark.textContent = result.text.slice(result.start, result.end);
  text.append(result.text.slice(0, result.start), mark, result.text.slice(result.end));
  button.append(where, text);
  button.addEventListener('click', () => openResult(node, result, query));
  const li = document.createElement('li');
  li.append(button);
  return li;
}

async function searchContents() {
  const run = ++searchRun;
  const query = els.fileFilter.value.trim();
  const list = els.contentResults.querySelector('ul');
  const note = els.contentResults.querySelector('.results-note');
  list.replaceChildren();
  if (query.length < 2 || !state.root) { els.contentResults.hidden = true; return; }
  els.contentResults.hidden = false;
  note.textContent = 'Searching…';
  const nodes = [...els.fileTree.querySelectorAll('.tree-file')].map((button) => button._node);
  let total = 0;
  let lastYield = performance.now();
  for (const node of nodes) {
    let text;
    try { text = await fileText(node); } catch { continue; }
    if (run !== searchRun) return;
    const results = searchText(text, query, Math.min(SEARCH_PER_FILE, SEARCH_LIMIT - total));
    for (const result of results) list.append(resultItem(node, result, query));
    total += results.length;
    if (total >= SEARCH_LIMIT) break;
    if (performance.now() - lastYield > 24) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (run !== searchRun) return;
      lastYield = performance.now();
    }
  }
  note.textContent = total >= SEARCH_LIMIT ? `Showing the first ${SEARCH_LIMIT} matches. Type more to narrow it.`
    : total ? '' : 'No matches inside files.';
}

async function openResult(node, result, query) {
  await selectTreeFile(node);
  await renderTask;
  els.findInput.value = query;
  openFind();
  const { count, index } = find.goTo(result.occurrence);
  if (count) els.findCount.textContent = `${index}/${count}`;
}

function firstFilteredFile() {
  return [...els.fileTree.querySelectorAll('.tree-file')].find((button) => button.offsetParent !== null);
}
els.fileFilter.addEventListener('input', () => { filterTree(); scheduleContentSearch(); });
els.fileFilter.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') { event.preventDefault(); firstFilteredFile()?.focus(); }
  else if (event.key === 'Enter') { event.preventDefault(); firstFilteredFile()?.click(); }
  else if (event.key === 'Escape') {
    event.preventDefault(); els.fileFilter.value = ''; filterTree(); clearContentSearch();
    const active = els.fileTree.querySelector('.tree-file.active');
    (active?.offsetParent !== null && active ? active : firstFilteredFile())?.focus();
  }
});
els.fileTree.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && els.fileFilter.value) {
    event.preventDefault(); els.fileFilter.value = ''; filterTree(); clearContentSearch(); els.fileFilter.focus();
  }
});

async function selectTreeFile(node, { preview = false } = {}) {
  try {
    const file = await node.handle.getFile();
    await loadDoc({ name: file.name, text: await readFileText(file), handle: node.handle,
      docRoot: state.root, relDir: node.parentPath,
      key: `${state.root.name}/${[...node.parentPath, file.name].join('/')}` }, { preview });
    if (!preview && matchMedia('(max-width: 600px)').matches) document.body.classList.remove('has-sidebar');
  } catch (e) { console.warn(e); flash('Could not open file'); }
}

function syncTreeActive() {
  els.fileTree.querySelectorAll('.tree-file.active').forEach((b) => b.classList.remove('active'));
  if (!activeTab?.handle) return;
  for (const btn of els.fileTree.querySelectorAll('.tree-file')) {
    if (btn._node.handle === activeTab.handle) { btn.classList.add('active'); break; }
  }
}

/* Arrow keys walk the tree; landing on a file opens it as a preview tab.
 * Holding a key only renders the file it stops on. */
let flipTarget = null;
let flipping = false;
async function flipTo(node) {
  flipTarget = node;
  if (flipping) return;
  flipping = true;
  while (flipTarget) {
    const next = flipTarget;
    flipTarget = null;
    await selectTreeFile(next, { preview: true });
  }
  flipping = false;
}

els.fileTree.addEventListener('keydown', (e) => {
  const current = e.target.closest('button');
  if (!current) return;
  const items = [...els.fileTree.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
  const index = items.indexOf(current);
  const isDir = current.classList.contains('tree-dir');
  const expanded = current.getAttribute('aria-expanded') === 'true';
  let target = null;
  if (e.key === 'ArrowDown') target = items[index + 1];
  else if (e.key === 'ArrowUp') target = items[index - 1];
  else if (e.key === 'Home') target = items[0];
  else if (e.key === 'End') target = items[items.length - 1];
  else if (e.key === 'ArrowRight' && isDir && !expanded) { e.preventDefault(); current.click(); return; }
  else if (e.key === 'ArrowLeft' && isDir && expanded) { e.preventDefault(); current.click(); return; }
  else if (e.key === 'ArrowLeft') target = current.closest('ul')?.closest('li')?.querySelector(':scope > .tree-dir');
  else return;
  e.preventDefault();
  if (!target) return;
  target.focus();
  if (target._node) flipTo(target._node);
});

function toggleSidebar() { document.body.classList.toggle('has-sidebar'); updateOutline(); }

function closeFolder() {
  document.body.classList.remove('has-sidebar');
  els.sidebar.hidden = true;
  els.btnSidebar.hidden = true;
  state.root = null;
  els.fileFilter.value = '';
  clearContentSearch();
  folder.saveHandle('lastDir', null);
  dispatchEvent(new CustomEvent('glance:folder', { detail: { name: null } }));
  updateOutline();
}

function newDoc() {
  let number = 1;
  let name = 'untitled.md';
  while (tabs.some((tab) => tab.name === name && !tab.path)) {
    number++;
    name = `untitled-${number}.md`;
  }
  loadDoc({ name, text: '', handle: null, mode: 'edit' });
}

function updateTitle() {
  const flag = state.dirty ? '• ' : '';
  document.title = state.name ? `${flag}${state.name} — glance` : 'glance';
  dispatchEvent(new CustomEvent('glance:doc', { detail: { name: state.name, key: state.key } }));
  if (activeTab) {
    activeTab.dirty = state.dirty;
    activeTab.name = state.name;
    renderTabs();
  }
}

/* ---------------- edit mode ---------------- */

function setMode(mode) {
  state.mode = mode;
  if (activeTab) activeTab.mode = mode;
  document.body.classList.toggle('mode-edit', mode === 'edit');
  updateModeButton();
  updateOutline();
  if (mode === 'edit') { keepTab(activeTab); closeFind(); els.editor.focus(); }
}

function updateModeButton() {
  const mode = state.mode;
  els.btnEdit.innerHTML = mode === 'edit' ? ICONS.eye : ICONS.pencil;
  const label = mode === 'edit' ? 'Preview (Ctrl+E)' : 'Edit (Ctrl+E)';
  els.btnEdit.title = label;
  els.btnEdit.setAttribute('aria-label', label);
}

/* ---------------- reading width ---------------- */

function applyReadingWidth() {
  document.body.classList.toggle('reading-width', state.readingWidth);
  els.btnWidth.setAttribute('aria-pressed', String(state.readingWidth));
  syncSettings();
}

function setFrontmatter(on) {
  state.showFrontmatter = !!on;
  store.set('glance.frontmatter', state.showFrontmatter);
  syncSettings();
  if (els.workspace.hidden) return;
  const y = window.scrollY;
  renderPreview().then(() => window.scrollTo({ top: y, left: 0, behavior: 'instant' }));
}

function setReadingWidth(on) {
  state.readingWidth = !!on;
  store.set('glance.readingWidth', state.readingWidth);
  applyReadingWidth();
}

function toggleReadingWidth() {
  setReadingWidth(!state.readingWidth);
}

/* ---------------- outline ---------------- */

/* Docked beside the text when the text keeps room for a full reading column
 * (choice remembered); otherwise it slides over the text and closes once a
 * heading is picked. The desktop window opens at 1000px, which docks. */
const canDock = () => {
  const sidebar = document.body.classList.contains('has-sidebar') && matchMedia('(min-width: 601px)').matches
    ? els.sidebar.getBoundingClientRect().width : 0;
  const width = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--outline-w')) || 232;
  return window.innerWidth - sidebar - width >= 600;
};
let outlineDocked = null;
let outlineCount = 0;
let outlinePinned = store.get('glance.outline', true);
let outlineOverlay = false;

function updateOutline() {
  const docked = canDock();
  if (docked !== outlineDocked) { outlineDocked = docked; outlineOverlay = false; }
  const available = !els.workspace.hidden && state.mode === 'read' && outlineCount >= 2;
  const show = available && (docked ? outlinePinned : outlineOverlay);
  document.body.classList.toggle('outline-docked', docked);
  els.btnOutline.hidden = !available;
  els.btnOutline.setAttribute('aria-pressed', String(show));
  els.outline.hidden = !show;
  document.body.classList.toggle('has-outline', show);
  if (show) outline.spy();
  syncSettings();
}

function setOutlinePreference(on) {
  outlinePinned = !!on;
  store.set('glance.outline', outlinePinned);
  if (!outlineDocked) outlineOverlay = outlinePinned;
  updateOutline();
}

function toggleOutline() {
  if (els.btnOutline.hidden) return;
  setOutlinePreference(els.outline.hidden);
}

outline.init(els.outline, () => {
  if (!outlineDocked && outlineOverlay) { outlineOverlay = false; updateOutline(); }
});
let resizeFrame = 0;
addEventListener('resize', () => {
  if (!resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; updateOutline(); });
});

resizePanel({ panel: els.sidebar, side: 'right', min: 220, max: 440, initial: 280,
  property: '--sidebar-w', key: 'glance.sidebarWidth', onResize: updateOutline });
resizePanel({ panel: els.outline, side: 'left', min: 180, max: 380, initial: 236,
  property: '--outline-w', key: 'glance.outlineWidth', onResize: updateOutline });
resizeSplit({ container: els.workspace, before: els.editor, min: 25, max: 75, initial: 50,
  property: '--editor-split', key: 'glance.editorSplit', label: 'Resize editor and preview' });

/* ---------------- text size ---------------- */

const ZOOM_MIN = 0.7, ZOOM_MAX = 2;
let zoom = store.get('glance.zoom', 1);

function applyZoom() {
  document.documentElement.style.setProperty('--zoom', String(zoom));
  syncSettings();
}

function setZoom(next, { silent = false } = {}) {
  const clamped = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 10) / 10;
  if (clamped === zoom) return;
  // Keep the reader's place: pin the first block at the top of the view.
  const pin = state.mode === 'read'
    ? [...els.content.children].find((el) => el.getBoundingClientRect().bottom > 120) : null;
  const before = pin?.getBoundingClientRect().top;
  zoom = clamped;
  store.set('glance.zoom', zoom);
  applyZoom();
  if (pin) window.scrollBy({ top: pin.getBoundingClientRect().top - before, left: 0, behavior: 'instant' });
  if (!silent) flash(`Text size ${Math.round(zoom * 100)}%`);
}

/* ---------------- scroll memory ---------------- */

const scrollStore = store.get('glance.scroll', {});
let scrollTimer = null;

function restoreScroll() {
  const y = activeTab?.scrollY || scrollStore[state.key] || 0;
  window.scrollTo({ top: y, left: 0, behavior: 'instant' });
}

addEventListener('scroll', () => {
  if (state.mode !== 'read' || !state.key || els.workspace.hidden) return;
  const key = state.key;
  const y = window.scrollY;
  if (activeTab) activeTab.scrollY = y;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    scrollStore[key] = y;
    store.set('glance.scroll', scrollStore);
  }, 200);
}, { passive: true });

/* ---------------- find ---------------- */

function openFind() {
  if (els.workspace.hidden || state.mode !== 'read') return;
  els.findbar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) runFind();
}

function closeFind() {
  els.findbar.hidden = true;
  find.close();
}

function runFind() {
  const { count, index, supported } = find.search(els.findInput.value);
  if (supported === false) { els.findCount.textContent = 'n/a'; return; }
  els.findCount.textContent = `${index}/${count}`;
}

function stepFind(dir) {
  const { count, index } = find.step(dir);
  els.findCount.textContent = `${index}/${count}`;
}

function toggleMode() {
  if (els.workspace.hidden) return; // nothing loaded
  setMode(state.mode === 'edit' ? 'read' : 'edit');
}

let renderTimer = null;
els.workspace.addEventListener('input', (event) => {
  if (event.target !== els.editor) return;
  state.text = els.editor.value;
  if (activeTab) activeTab.text = state.text;
  const dirty = state.text !== state.savedText;
  if (dirty !== state.dirty) { state.dirty = dirty; updateTitle(); }
  if (dirty) keepTab(activeTab);
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderPreview, 120);
});

/* ---------------- saving ---------------- */

async function save() {
  if (els.workspace.hidden) return;
  try {
    const savingTab = activeTab;
    const text = state.text;
    const bytes = encodeText(text, { eol: savingTab.eol, bom: savingTab.bom });
    const result = isTauri()
      ? await saveNativeDocument({ path: state.path, text: bytes, name: state.name })
      : await saveFile({ handle: state.handle, text: bytes, name: state.name });
    if (isTauri() && !result) return;
    if (isTauri()) {
      savingTab.path = result.path;
      savingTab.key = result.path;
      savingTab.name = result.name;
    } else if (result.downloaded) {
      flash('Downloaded a copy; original unchanged');
      return;
    } else if (result.handle) {
      savingTab.handle = result.handle;
      if (result.handle.name) savingTab.name = result.handle.name;
    }
    savingTab.savedText = text;
    savingTab.dirty = savingTab.text !== text;
    if (savingTab === activeTab) {
      state.path = savingTab.path;
      state.key = savingTab.key;
      state.name = savingTab.name;
      state.handle = savingTab.handle;
      state.savedText = savingTab.savedText;
      state.dirty = savingTab.dirty;
      if (isTauri()) startWatch(savingTab);
      updateTitle();
    } else renderTabs();
    flash(savingTab.dirty ? 'Saved; newer edits remain' : `Saved ${savingTab.name}`);
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    console.error(e);
    flash('Save failed');
  }
}

/* ---------------- toast ---------------- */

let toastTimer = null;
function flash(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1600);
}

/* ---------------- open helper ---------------- */

async function openFile() {
  const doc = isTauri() ? await pickNativeDocument() : await pickFile();
  if (doc) await loadDoc(doc);
}

/* ---------------- context menus ---------------- */

const contextMenu = createMenu(() => flash('Action could not be completed'));
let clipboardAllowed = !!navigator.clipboard?.writeText;
try {
  navigator.permissions?.query({ name: 'clipboard-write' }).then((permission) => {
    const update = () => { clipboardAllowed = permission.state !== 'denied'; };
    update(); permission.onchange = update;
  }).catch(() => {});
} catch {}
const copyItem = (label, text) => ({ label, disabled: !clipboardAllowed, run: async () => {
  try { await navigator.clipboard.writeText(text); }
  catch (error) { clipboardAllowed = false; throw error; }
} });
els.content.tabIndex = 0;
contextMenu.bind(els.content, (target) => {
  const items = [];
  const selection = getSelection();
  if (selection?.toString() && els.content.contains(selection.anchorNode)) items.push(copyItem('Copy', selection.toString()));
  const link = target.closest('a[href]');
  if (link) {
    items.push(copyItem('Copy link', link.href));
    items.push({ label: 'Open link', run: () => link.click() });
  }
  const code = target.closest('pre')?.querySelector('code');
  if (code) items.push(copyItem('Copy code', code.textContent));
  const heading = target.closest('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]');
  if (heading) items.push(copyItem('Copy link to heading', `#${heading.id}`));
  items.push({ label: 'Select all', run: () => {
    const range = document.createRange(); range.selectNodeContents(els.content);
    const selected = getSelection(); selected.removeAllRanges(); selected.addRange(range);
  } }, null, { label: 'Find…', run: openFind },
  { label: 'Edit here', run: () => setMode('edit') }, { label: 'Print…', run: printDocument });
  return items;
});
async function closeTabs(list) {
  for (const tab of list) if (await closeTab(tab) === false) break;
}
contextMenu.bind(els.tabs, (target) => {
  const tab = target.closest('.tab')?._tab;
  if (!tab) return [];
  const right = tabs.slice(tabs.indexOf(tab) + 1);
  const items = [
    { label: 'Close', run: () => closeTab(tab) },
    { label: 'Close others', disabled: tabs.length < 2, run: () => closeTabs(tabs.filter((other) => other !== tab)) },
    { label: 'Close to the right', disabled: !right.length, run: () => closeTabs(right) },
  ];
  if (tab.path || tab.relDir) items.push(null, copyItem('Copy path', tab.path || tab.key));
  return items;
});
contextMenu.bind(els.fileTree, (target) => {
  const node = target.closest('.tree-file')?._node;
  if (!node) return [];
  return [
    { label: 'Open', run: () => selectTreeFile(node) },
    { label: 'Open in a new tab', run: () => selectTreeFile(node, { preview: false }) },
    null, copyItem('Copy path', `${state.root.name}/${[...node.parentPath, node.name].join('/')}`),
  ];
});

/* ---------------- wiring ---------------- */

els.btnOpen.onclick = openFile;
els.btnOpen2.onclick = openFile;
els.btnNew.onclick = newDoc;
els.btnNew2.onclick = newDoc;
els.btnSave.onclick = save;
els.btnEdit.onclick = toggleMode;
els.btnImages.onclick = () => setTabImages(!state.imagesAllowed);
els.btnWidth.onclick = toggleReadingWidth;
els.btnOutline.onclick = toggleOutline;
applyReadingWidth();
applyZoom();

/* diagrams open in a full view to zoom and pan (viewer.js) */
initDiagramViewer({ container: els.content, flash });

/* updates (desktop only; see updates.js). Before settings, which reads it. */
initUpdates({
  hasUnsaved: () => state.dirty || tabs.some((t) => t.dirty),
  flash,
});

/* settings: one surface, two shells (see settings.js) */
settings = createSettings({
  getState: () => ({
    themeMode: state.themeMode,
    zoom,
    readingWidth: state.readingWidth,
    imagesAllowed: remoteImagesDefault,
    frontmatter: state.showFrontmatter,
    outlineOn: !els.outline.hidden,
    outlineAvailable: !els.btnOutline.hidden,
  }),
  actions: {
    updates,
    setThemeMode: (mode) => applyThemeMode(mode),
    setZoom: (value) => setZoom(value, { silent: true }),
    setReadingWidth,
    setImagesAllowed: setImagesDefault,
    setFrontmatter,
    setOutline: setOutlinePreference,
    restoreDefaults: () => {
      applyThemeMode('system');
      zoom = 1;
      store.set('glance.zoom', 1);
      applyZoom();
      setReadingWidth(true);
      setImagesDefault(false);
      setFrontmatter(false);
      setOutlinePreference(true);
    },
  },
});
els.btnSettings.onclick = () => settings.toggle();

/* folder-mode controls */
els.btnFolder.onclick = openFolder;
els.btnFolder2.onclick = openFolder;
els.btnFolder.hidden = !folder.supported();
els.btnFolder2.hidden = !folder.supported();
els.btnSidebar.onclick = toggleSidebar;
els.btnFolderClose.onclick = closeFolder;

/* Relative .md links inside a folder-mode doc open in-app. The rest are
 * stopped with a message: followed as web links, they would reload glance and
 * close every tab. */
els.content.addEventListener('click', async (e) => {
  const a = e.target.closest('a');
  const href = a?.getAttribute('href') || '';
  if (!isRelativeLink(href)) return;
  e.preventDefault();
  if (!state.docRoot || state.relDir == null) { flash('Open the folder to follow links'); return; }
  const path = href.split('#')[0];
  if (!folder.MD_RE.test(path)) { flash('glance only opens markdown files'); return; }
  const decoded = decodePath(path);
  let segs = decoded && resolveRel(decoded);
  let res = segs && await folder.resolveSegments(state.docRoot, segs);
  // [[Note]] names a note anywhere in the folder, as in Obsidian.
  if (!res && a.classList.contains('wikilink') && decoded) {
    res = await findByName(state.docRoot, decoded.split('/').pop());
    if (res) segs = res.segs;
  }
  if (!res) { flash('Linked file not found'); return; }
  const heading = href.split('#')[1] || '';
  try {
    const file = await res.fileHandle.getFile();
    await loadDoc({ name: file.name, text: await readFileText(file), handle: res.fileHandle,
      docRoot: state.docRoot, relDir: segs.slice(0, -1),
      key: `${state.docRoot.name}/${segs.join('/')}` });
    // [[Note#Heading]]: jump to the heading once the note is shown.
    if (heading) {
      (document.getElementById(heading) || document.getElementById(decodePath(heading) || ''))?.scrollIntoView({ block: 'start' });
    }
  } catch { flash('Could not open linked file'); }
});

/* Name lookups walk the folder, so remember them for the folder that's open. */
const nameCache = new Map();
async function findByName(root, name) {
  const key = `${root.name}\n${name.toLowerCase()}`;
  if (nameCache.get('root') !== root) { nameCache.clear(); nameCache.set('root', root); }
  if (nameCache.has(key)) return nameCache.get(key);
  const found = await folder.findFile(root, name);
  if (found) nameCache.set(key, found); // a miss may be a file still to come
  return found;
}

/* find bar controls */
els.findInput.addEventListener('input', runFind);
els.findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
els.findNext.onclick = () => stepFind(1);
els.findPrev.onclick = () => stepFind(-1);
els.findClose.onclick = closeFind;

addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === ',') { e.preventDefault(); settings?.toggle(); return; }
  if (settings?.isOpen()) return;
  if (k === 'o' && e.shiftKey) { e.preventDefault(); toggleOutline(); }
  else if (k === 'o') { e.preventDefault(); openFile(); }
  else if (k === 's') { e.preventDefault(); save(); }
  else if (k === 'e') { e.preventDefault(); toggleMode(); }
  else if (k === 'f' && e.shiftKey && state.root) {
    e.preventDefault(); document.body.classList.add('has-sidebar'); updateOutline(); els.fileFilter.focus();
  }
  else if (k === 'f' && state.mode === 'read' && !els.workspace.hidden) { e.preventDefault(); openFind(); }
  else if (k === 'w' && activeTab) { e.preventDefault(); closeTab(activeTab); }
  else if (k === '=' || k === '+') { e.preventDefault(); setZoom(zoom + 0.1); }
  else if (k === '-' || k === '_') { e.preventDefault(); setZoom(zoom - 0.1); }
  else if (k === '0') { e.preventDefault(); setZoom(1); }
  else if (k === 'p' && !els.workspace.hidden) { e.preventDefault(); printDocument(); }
  else if (k === 'tab' && tabs.length > 1) {
    e.preventDefault();
    const index = tabs.indexOf(activeTab);
    activateTab(tabs[(index + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]);
  }
});

/* drag & drop */
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (e.relatedTarget === null) document.body.classList.remove('dragging'); });
addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const docs = await fromDrop(e.dataTransfer);
  for (const doc of docs) await loadDoc(doc);
});

/* print: the rendered document only, always on light paper */
addEventListener('beforeprint', () => {
  if (state.theme !== 'dark') return;
  applyTheme('light', { persist: false });
  document.body.classList.add('print-from-dark'); // diagrams were drawn for dark
});
addEventListener('afterprint', () => {
  if (state.theme !== 'dark') return;
  applyTheme('dark', { persist: false });
  document.body.classList.remove('print-from-dark');
});

/* warn on unsaved changes */
addEventListener('beforeunload', (e) => {
  if (tabs.some((tab) => tab.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

/* PWA file handler: launched by double-clicking a .md once installed */
if ('launchQueue' in window && 'setConsumer' in window.launchQueue) {
  window.launchQueue.setConsumer(async (params) => {
    if (!params.files || !params.files.length) return;
    try { for (const handle of params.files) await loadDoc(await fromHandle(handle)); }
    catch (err) { console.error(err); }
  });
}

/* ?demo (see demo.js): load a sample file into the demo sidebar */
addEventListener('glance:open-sample', (event) => {
  const path = event.detail?.path;
  if (!path) return;
  fetch(path)
    .then((response) => (response.ok ? response.text() : Promise.reject(new Error('fetch failed'))))
    .then((text) => loadDoc({ name: path.split('/').pop(), text, handle: null, key: path }))
    .catch(() => flash('Could not open sample'));
});

/* ?file=README.md deep-link (handy for the demo / a bookmarkable viewer) */
const qFile = new URLSearchParams(location.search).get('file');
if (qFile) {
  fetch(qFile)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('fetch failed'))))
    .then(readFileText)
    .then((text) => loadDoc({ name: qFile.split('/').pop(), text, handle: null, key: qFile }))
    .catch(() => {});
}

/* ---------------- recent files and the last session (desktop) ----------------
 * Paths only, kept in this machine's localStorage. The web build can't reopen
 * a file without a permission prompt, so both are desktop-only. */

const RECENT_MAX = 10;

function rememberRecent(tab) {
  if (!isTauri() || !tab.path) return;
  const recent = store.get('glance.recent', []).filter((item) => item.path !== tab.path);
  recent.unshift({ path: tab.path, name: tab.name });
  store.set('glance.recent', recent.slice(0, RECENT_MAX));
}

function forgetRecent(path) {
  store.set('glance.recent', store.get('glance.recent', []).filter((item) => item.path !== path));
}

function parentFolder(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : '';
}

function renderRecent() {
  const recent = isTauri() ? store.get('glance.recent', []) : [];
  els.recent.hidden = recent.length === 0;
  const list = els.recent.querySelector('ul');
  list.replaceChildren();
  for (const item of recent) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = item.path;
    const name = document.createElement('span');
    name.className = 'recent-name';
    name.textContent = item.name;
    const where = document.createElement('span');
    where.className = 'recent-folder';
    where.textContent = parentFolder(item.path);
    button.append(name, where);
    button.addEventListener('click', () => openRemembered(item.path, { announce: true }));
    const li = document.createElement('li');
    li.append(button);
    list.append(li);
  }
}

async function openRemembered(path, { announce = false } = {}) {
  try {
    await loadDoc(await openNativePath(path));
    return true;
  } catch (err) {
    forgetRecent(path);
    if (announce) flash(typeof err === 'string' ? err : 'File no longer exists');
    renderRecent();
    return false;
  }
}

/* Saved whenever the tab bar changes, so a crash doesn't lose it. Preview
 * tabs from flipping through a folder aren't part of the session. */
let restoringSession = false;

function saveSession() {
  if (!isTauri() || restoringSession) return;
  const paths = tabs.filter((tab) => tab.path && !tab.preview).map((tab) => tab.path);
  store.set('glance.session', { paths, active: activeTab?.path || null });
}

async function restoreSession() {
  const { paths = [], active = null } = store.get('glance.session', {});
  if (!paths.length) return;
  restoringSession = true;
  for (const path of paths) await openRemembered(path);
  restoringSession = false;
  const tab = tabs.find((t) => t.path === active);
  if (tab) await activateTab(tab);
  saveSession();
}

/* native (Tauri): load launched/associated files + apply live file changes.
 * With no files to open, bring back the last session. */
initNativeLaunch(
  (doc) => loadDoc(doc),
  (doc) => { if (doc.path && doc.path === state.key) externalUpdate(doc.text); }
).then((launched) => { if (isTauri() && !launched) restoreSession(); });
renderRecent();

/* web live-reload: also check the file when the window regains focus */
addEventListener('focus', () => { pollHandle(); });

/* restore last folder if permission is still granted (no prompt without gesture) */
if (folder.supported()) {
  folder.loadHandle('lastDir')
    .then(async (dir) => { if (dir && await folder.isGranted(dir)) useFolder(dir); })
    .catch(() => {});
}

/* service worker: offline + installability (browser PWA only, not under Tauri) */
if ('serviceWorker' in navigator && !isTauri()) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
