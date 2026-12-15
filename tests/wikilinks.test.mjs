import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdown } from '../src/pipeline.js';

const { md } = await createMarkdown();
const render = (s) => md.renderInline(s);

test('a wikilink links to the note as a .md file', () => {
  assert.equal(render('[[My Note]]'), '<a href="My%20Note.md" class="wikilink" data-wikilink="My Note.md">My Note</a>');
  assert.equal(render('[[sub/Plan]]'), '<a href="sub/Plan.md" class="wikilink" data-wikilink="sub/Plan.md">Plan</a>');
});

test('aliases, headings and in-document headings', () => {
  assert.equal(render('[[Plan|the plan]]'), '<a href="Plan.md" class="wikilink" data-wikilink="Plan.md">the plan</a>');
  assert.equal(render('[[Plan#Next Steps]]'), '<a href="Plan.md#next-steps" class="wikilink" data-wikilink="Plan.md">Plan &gt; Next Steps</a>');
  assert.equal(render('[[#Next Steps]]'), '<a href="#next-steps" class="wikilink">Next Steps</a>');
});

test('picture embeds become images, with an optional width', () => {
  assert.equal(render('![[shot 1.png]]'), '<img src="shot%201.png" alt="shot 1.png" class="wikilink-image" data-wikilink="shot 1.png">');
  assert.equal(render('![[a.png|300]]'), '<img src="a.png" alt="a.png" class="wikilink-image" data-wikilink="a.png" width="300">');
});

test('a note embed links to the note', () => {
  assert.equal(render('![[Other]]'), '<a href="Other.md" class="wikilink wikilink-embed" data-wikilink="Other.md">Other</a>');
});

test('text that only looks like a wikilink is left alone', () => {
  assert.equal(render('`[[code]]`'), '<code>[[code]]</code>');
  assert.equal(render('[[]]'), '[[]]');
  assert.equal(render('[[open'), '[[open');
  assert.equal(render('[normal](x.md)'), '<a href="x.md">normal</a>');
});

test('names are escaped and cannot become script links', () => {
  assert.equal(render('[[javascript:alert(1)]]'), '<a href="javascript%3Aalert(1).md" class="wikilink" data-wikilink="javascript:alert(1).md">javascript:alert(1)</a>');
  assert.match(render('![["><b>x.png]]'), /alt="&quot;&gt;&lt;b&gt;x.png"/);
});

test('relative links are told apart from web links and headings', async () => {
  const { isRelativeLink } = await import('../src/wikilinks.js');
  for (const href of ['Other.md', 'Other%20Note.md#part', '../up.md', './a.txt', '/root.md', 'sub/', '?q=1']) assert.equal(isRelativeLink(href), true, href);
  for (const href of ['', '#part', 'https://a.b/c.md', 'HTTP://a.b', '//a.b/c', 'mailto:[email protected]', 'tel:123', 'blob:x']) assert.equal(isRelativeLink(href), false, href);
});
