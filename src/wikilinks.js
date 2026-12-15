/* wikilinks.js: Obsidian's link syntax, so an Obsidian folder reads right.

   [[Note]]              a link to Note.md, shown as "Note"
   [[Note|shown text]]   the same link with its own text
   [[Note#Heading]]      shown as "Note > Heading" (opens Note.md)
   [[#Heading]]          a heading in this document
   ![[picture.png]]      the picture; ![[picture.png|300]] sets its width
   ![[Note]]             Obsidian embeds the note; glance links to it instead

   Links carry class "wikilink" and the bare name in data-wikilink, so the
   page can look a missing target up by name across the open folder, as
   Obsidian does (main.js). No DOM here: this also runs in the parse worker. */

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;

// markdown-it-anchor's default slug, so [[#Heading]] finds the heading's id.
const slug = (s) => encodeURIComponent(String(s).trim().toLowerCase().replace(/\s+/g, '-'));

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

/** A link to a neighbouring file: not a web address, mailto: or #heading. */
export function isRelativeLink(href) {
  return !!href && !/^(#|\/\/|[a-z][a-z0-9+.-]*:)/i.test(href);
}

export function parseWikilink(inner) {
  const bar = inner.indexOf('|');
  const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
  const alias = bar < 0 ? '' : inner.slice(bar + 1).trim();
  const hash = target.indexOf('#');
  const path = (hash < 0 ? target : target.slice(0, hash)).trim();
  const heading = hash < 0 ? '' : target.slice(hash + 1).replace(/^\^/, '').trim();
  return { path, heading, alias };
}

export function wikilinks(md) {
  const { escapeHtml } = md.utils;
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const { src } = state;
    let pos = state.pos;
    const embed = src.charCodeAt(pos) === 0x21; // !
    if (embed) pos++;
    if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
    const end = src.indexOf(']]', pos + 2);
    if (end < 0 || end > state.posMax) return false;
    const inner = src.slice(pos + 2, end);
    if (!inner.trim() || /[\n[\]]/.test(inner)) return false;
    const { path, heading, alias } = parseWikilink(inner);
    if (!path && !heading) return false;

    if (!silent) {
      if (embed && IMAGE.test(path)) {
        const token = state.push('html_inline', '', 0);
        const width = /^\d+(x\d+)?$/.test(alias) ? ` width="${alias.split('x')[0]}"` : '';
        const name = path.split('/').pop();
        token.content = `<img src="${escapeHtml(encodePath(path))}" alt="${escapeHtml(alias && !width ? alias : name)}" class="wikilink-image" data-wikilink="${escapeHtml(path)}"${width}>`;
      } else {
        const file = !path ? '' : /\.[a-z0-9]+$/i.test(path) ? path : `${path}.md`;
        const href = file ? encodePath(file) + (heading ? `#${slug(heading)}` : '') : `#${slug(heading)}`;
        const text = alias || (path ? path.split('/').pop() : '') + (heading ? `${path ? ' > ' : ''}${heading}` : '');
        const open = state.push('link_open', 'a', 1);
        open.attrs = [['href', href], ['class', embed ? 'wikilink wikilink-embed' : 'wikilink']];
        if (file) open.attrs.push(['data-wikilink', file]);
        const label = state.push('text', '', 0);
        label.content = text;
        state.push('link_close', 'a', -1);
      }
    }
    state.pos = end + 2;
    return true;
  });
}
