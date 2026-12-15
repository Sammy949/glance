// bench.mjs: how fast glance opens documents, for the README's table.
//
//   npm install --no-save playwright-core
//   python3 -m http.server 8123          (in another terminal, at the repo root)
//   CHROME=/path/to/chrome node scripts/bench.mjs
//
// Builds documents of a few sizes from the repo's own markdown (prose, lists,
// tables, code), opens each in headless Chromium with ?file=, and reports the
// median of 5 runs: time from page load to the first screen of text, to the
// whole document rendered (aria-busy false), and the longest main-thread task
// (how long the window could not respond). Nothing is written to disk.

import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.GLANCE_URL || 'http://localhost:8123/';
const RUNS = 5;
const repo = new URL('..', import.meta.url);
const source = ['README.md', 'CONTEXT.md', 'docs/research.md', 'CONTRIBUTING.md']
  .map((f) => readFileSync(new URL(f, repo), 'utf8'))
  .join('\n\n')
  .replace(/```mermaid[\s\S]*?```/g, ''); // diagrams are timed separately by Mermaid, not here

function documentOf(bytes) {
  let out = '';
  while (out.length < bytes) out += `${source}\n\n`;
  return out.slice(0, bytes).replace(/\n[^\n]*$/, '\n');
}

const SIZES = [['20 KB', 20_000], ['1 MB', 1_000_000], ['5 MB', 5_000_000]];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
console.log(`| Document | First screen | Fully rendered | Longest freeze |\n|---|---:|---:|---:|`);
for (const [label, bytes] of SIZES) {
  const text = documentOf(bytes);
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 720 } });
    await page.route('**/bench-doc.md', (route) => route.fulfill({ body: text, contentType: 'text/markdown' }));
    await page.addInitScript(() => {
      window.__bench = { longest: 0 };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__bench.longest = Math.max(window.__bench.longest, e.duration);
      }).observe({ type: 'longtask', buffered: true });
      const seen = () => {
        const content = document.getElementById('content');
        if (!window.__bench.first && content?.textContent.trim().length > 200) window.__bench.first = performance.now();
        if (window.__bench.first && content?.getAttribute('aria-busy') === 'false' && !window.__bench.done) window.__bench.done = performance.now();
        if (!window.__bench.done) requestAnimationFrame(seen);
      };
      requestAnimationFrame(seen);
    });
    await page.goto(`${BASE}?file=bench-doc.md`);
    await page.waitForFunction(() => window.__bench.done, null, { timeout: 120_000 });
    await page.waitForTimeout(300); // let the last long task be reported
    runs.push(await page.evaluate(() => window.__bench));
    await page.close();
  }
  const ms = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
  console.log(`| ${label} | ${ms(median(runs.map((r) => r.first)))} | ${ms(median(runs.map((r) => r.done)))} | ${ms(median(runs.map((r) => r.longest)))} |`);
}
await browser.close();
