import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdown } from '../src/pipeline.js';

const { md } = await createMarkdown();

test('[TOC] lists the headings, nested, linked to their ids', () => {
  const html = md.render('[TOC]\n\n# Title\n\n## One `code`\n\n### Deep\n\n## Two\n');
  assert.match(html, /^<nav class="toc" aria-label="Contents"><ul><li><a href="#title">Title<\/a><ul><li><a href="#one-code">One code<\/a><ul><li><a href="#deep">Deep<\/a><\/li><\/ul><\/li><li><a href="#two">Two<\/a><\/li><\/ul><\/li><\/ul><\/nav>/);
  assert.match(html, /<h1 id="title"/);
});

test('a skipped level does not leave an empty list, and other markers work', () => {
  const html = md.render('[[_TOC_]]\n\n## A\n\n#### B\n');
  assert.match(html, /<nav class="toc" aria-label="Contents"><ul><li><a href="#a">A<\/a><ul><li><a href="#b">B<\/a><\/li><\/ul><\/li><\/ul><\/nav>/);
  assert.match(md.render('${toc}\n\n# X\n'), /<nav class="toc"/);
});

test('[TOC] inside other text, or with no headings, is handled', () => {
  assert.match(md.render('see [TOC] here\n\n# X\n'), /<p[^>]*>see \[TOC\] here<\/p>/);
  assert.match(md.render('[TOC]\n\ntext\n'), /<nav class="toc" aria-label="Contents"><\/nav>/);
});

test('heading text is escaped', () => {
  assert.match(md.render('[TOC]\n\n# a &lt;b&gt; c\n'), /<a href="#[^"]+">a &lt;b&gt; c<\/a>/);
});
