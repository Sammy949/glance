/* toc.js: a line with only [TOC] becomes a list of the document's headings,
   as in Typora, quiet.md and many wikis ([[_TOC_]] and ${toc} too). The ids
   come from markdown-it-anchor, so this core rule runs after it. No DOM here:
   this also runs in the parse worker. */

const MARKER = /^(\[toc\]|\[\[_toc_\]\]|\$\{toc\})$/i;

function plainText(inline) {
  return (inline.children || [])
    .filter((t) => t.type === 'text' || t.type === 'code_inline' || t.type === 'emoji')
    .map((t) => (t.type === 'emoji' ? '' : t.content))
    .join('')
    .trim();
}

export function toc(md) {
  const { escapeHtml } = md.utils;
  md.core.ruler.push('glance_toc', (state) => {
    const tokens = state.tokens;
    const markers = [];
    for (let i = 0; i + 2 < tokens.length; i++) {
      if (tokens[i].type === 'paragraph_open' && tokens[i].level === 0 &&
          tokens[i + 1].type === 'inline' && MARKER.test(tokens[i + 1].content.trim()) &&
          tokens[i + 2].type === 'paragraph_close') markers.push(i);
    }
    if (!markers.length) return;

    const headings = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== 'heading_open' || t.level !== 0) continue;
      const id = t.attrGet('id');
      const text = plainText(tokens[i + 1]);
      if (id && text) headings.push({ depth: Number(t.tag.slice(1)), id, text });
    }
    let html = '<nav class="toc" aria-label="Contents">';
    if (headings.length) {
      const top = Math.min(...headings.map((h) => h.depth));
      let depth = top - 1;
      for (const h of headings) {
        const d = Math.max(h.depth, top);
        // One level at a time, so a skipped level doesn't leave empty lists.
        if (d > depth) { html += '<ul>'; depth += 1; }
        else { html += '</li>'; while (depth > d) { html += '</ul></li>'; depth -= 1; } }
        html += `<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a>`;
      }
      html += '</li>';
      while (depth >= top) { html += '</ul>'; if (depth > top) html += '</li>'; depth -= 1; }
    }
    html += '</nav>\n';

    for (const i of markers.reverse()) {
      const block = new state.Token('html_block', '', 0);
      block.content = html;
      block.map = tokens[i].map;
      block.block = true;
      tokens.splice(i, 3, block);
    }
  });
}
