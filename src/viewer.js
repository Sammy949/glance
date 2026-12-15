/* viewer.js: a diagram in a full-window view, to zoom and pan.

   Agent plans often carry Mermaid diagrams wider than the reading column.
   Clicking a diagram (or its expand button) opens it over the window:
   wheel or pinch zooms toward the pointer, dragging pans, + and - zoom,
   0 fits, Esc closes. Save writes the diagram as an SVG file. */

import { isTauri } from './platform.js';

const MIN = 0.1;
const MAX = 8;
const svgIcon = (paths) => `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICON = {
  expand: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  save: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

let overlay = null;
let stage = null;
let figure = null;
let label = null;
let view = { x: 0, y: 0, scale: 1 };
let natural = { w: 0, h: 0 };
let source = null;
let returnFocus = null;
let flash = () => {};

function apply() {
  figure.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  label.textContent = `${Math.round(view.scale * 100)}%`;
}

function fit() {
  const pad = 48;
  const w = stage.clientWidth - pad * 2;
  const h = stage.clientHeight - pad * 2;
  view.scale = Math.min(MAX, Math.max(MIN, Math.min(w / natural.w, h / natural.h, 2)));
  view.x = (stage.clientWidth - natural.w * view.scale) / 2;
  view.y = (stage.clientHeight - natural.h * view.scale) / 2;
  apply();
}

/** Zoom by `factor`, keeping the point (px, py) of the stage still. */
function zoomAt(factor, px = stage.clientWidth / 2, py = stage.clientHeight / 2) {
  const next = Math.min(MAX, Math.max(MIN, view.scale * factor));
  const k = next / view.scale;
  view.x = px - (px - view.x) * k;
  view.y = py - (py - view.y) * k;
  view.scale = next;
  apply();
}

function svgText() {
  const svg = source.querySelector(':scope > svg').cloneNode(true);
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.removeAttribute('style'); // max-width from Mermaid
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

async function save() {
  const text = svgText();
  const name = `${(document.title.split(' · ')[0] || 'diagram').replace(/\.[^.]+$/, '')}-diagram.svg`;
  try {
    if (isTauri()) {
      const saved = await window.__TAURI__.core.invoke('save_native_file', { path: null, name, text });
      if (saved) flash(`Saved ${saved.name}`);
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    flash(`Couldn't save the diagram: ${e?.message || e}`);
  }
}

function build() {
  overlay = document.createElement('div');
  overlay.id = 'diagram-viewer';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Diagram');
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="dv-stage"><div class="dv-figure"></div></div>
    <div class="dv-bar" role="toolbar" aria-label="Diagram controls">
      <button type="button" data-act="out" title="Zoom out (-)" aria-label="Zoom out">${svgIcon(ICON.minus)}</button>
      <button type="button" data-act="fit" class="dv-zoom" title="Fit to window (0)" aria-label="Fit to window"></button>
      <button type="button" data-act="in" title="Zoom in (+)" aria-label="Zoom in">${svgIcon(ICON.plus)}</button>
      <span class="dv-sep" aria-hidden="true"></span>
      <button type="button" data-act="save" title="Save as SVG" aria-label="Save as SVG">${svgIcon(ICON.save)}</button>
      <button type="button" data-act="close" title="Close (Esc)" aria-label="Close">${svgIcon(ICON.close)}</button>
    </div>`;
  document.body.append(overlay);
  stage = overlay.querySelector('.dv-stage');
  figure = overlay.querySelector('.dv-figure');
  label = overlay.querySelector('.dv-zoom');

  overlay.querySelector('.dv-bar').addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'in') zoomAt(1.25);
    else if (act === 'out') zoomAt(0.8);
    else if (act === 'fit') fit();
    else if (act === 'save') save();
    else if (act === 'close') close();
  });

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    // Trackpad pinch arrives as ctrl+wheel with small deltas; a mouse wheel
    // step is ~100. Both zoom, as in quiet.md's viewer.
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX - view.x, y: e.clientY - view.y };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.x = e.clientX - drag.x;
    view.y = e.clientY - drag.y;
    apply();
  });
  const end = () => { drag = null; stage.classList.remove('dragging'); };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('dblclick', (e) => {
    const rect = stage.getBoundingClientRect();
    zoomAt(2, e.clientX - rect.left, e.clientY - rect.top);
  });

  // On the document, in capture: a drag leaves focus on the page behind, and
  // main.js shouldn't see these keys while the view is open.
  document.addEventListener('keydown', (e) => {
    if (overlay.hidden) return;
    if (e.ctrlKey || e.metaKey || e.altKey) { e.stopPropagation(); return; }
    const step = 40;
    const keys = {
      Escape: close, '+': () => zoomAt(1.25), '=': () => zoomAt(1.25), '-': () => zoomAt(0.8), 0: fit,
      ArrowLeft: () => { view.x += step; apply(); }, ArrowRight: () => { view.x -= step; apply(); },
      ArrowUp: () => { view.y += step; apply(); }, ArrowDown: () => { view.y -= step; apply(); },
    };
    if (!keys[e.key]) {
      // Keep Tab inside the dialog.
      if (e.key === 'Tab') {
        const items = [...overlay.querySelectorAll('button')];
        const i = items.indexOf(document.activeElement);
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
        items[next].focus();
        e.preventDefault();
      }
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    keys[e.key]();
  }, true);
  addEventListener('resize', () => { if (!overlay.hidden) fit(); });
}

export function open(diagram) {
  const svg = diagram.querySelector(':scope > svg');
  if (!svg) return;
  if (!overlay) build();
  source = diagram;
  returnFocus = document.activeElement;
  const copy = svg.cloneNode(true);
  // Mermaid sizes its SVG with max-width and a viewBox; give the copy its
  // natural size so zoom is relative to 100%.
  const box = svg.viewBox?.baseVal;
  natural = box && box.width ? { w: box.width, h: box.height } : { w: svg.clientWidth || 600, h: svg.clientHeight || 400 };
  copy.removeAttribute('style');
  copy.setAttribute('width', natural.w);
  copy.setAttribute('height', natural.h);
  // Mermaid scopes its CSS to the SVG's id; the copy keeps the id, which is
  // fine while the copy is the only one shown.
  figure.replaceChildren(copy);
  overlay.hidden = false;
  document.body.classList.add('diagram-open');
  fit();
  overlay.querySelector('[data-act="close"]').focus();
}

export function close() {
  if (!overlay || overlay.hidden) return;
  overlay.hidden = true;
  figure.replaceChildren();
  document.body.classList.remove('diagram-open');
  returnFocus?.focus?.({ preventScroll: true });
}

/** Give each rendered diagram an expand button, and open on click. */
export function initDiagramViewer({ container, flash: report }) {
  if (report) flash = report;
  container.addEventListener('click', (e) => {
    const diagram = e.target.closest('.mermaid-diagram');
    if (!diagram || e.target.closest('a')) return;
    if (getSelection()?.toString()) return;
    open(diagram);
  });
}

/** Called after diagrams render: add the expand button. */
export function decorate(diagram) {
  if (diagram.querySelector('.diagram-expand')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'diagram-expand';
  button.title = 'Open full view';
  button.setAttribute('aria-label', 'Open diagram in full view');
  button.innerHTML = svgIcon(ICON.expand);
  diagram.prepend(button);
}
