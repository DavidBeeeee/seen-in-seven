/* Web book formatting (WBR-500).
 *
 * Chapters are stored as plain text with a few light marks, so a book reads
 * like a book instead of one wall of paragraphs:
 *
 *   ## Heading            section heading
 *   ### Subheading        smaller heading (a speaker, an action item)
 *   - item                bulleted list (every line of the block)
 *   1. item               numbered list; indented lines under an item stay with it
 *   a) item               lettered list (every line of the block)
 *   > words               pull quote
 *   **bold**  *italic*    inline emphasis
 *
 * Blocks are separated by a blank line. Everything is built from text nodes:
 * no markup in a chapter ever runs or renders as HTML. Text with none of these
 * marks renders exactly as before, one paragraph per block.
 */
(function (root) {
  'use strict';

  function appendInline(parent, text) {
    const doc = parent.ownerDocument;
    const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.appendChild(doc.createTextNode(text.slice(last, m.index)));
      const el = doc.createElement(m[1] !== undefined ? 'strong' : 'em');
      el.textContent = m[1] !== undefined ? m[1] : m[2];
      parent.appendChild(el);
      last = re.lastIndex;
    }
    if (last < text.length) parent.appendChild(doc.createTextNode(text.slice(last)));
    return parent;
  }

  function el(doc, tag, cls) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    return node;
  }

  const BULLET = /^[-•]\s+/;
  const NUMBER = /^\d+[.)]\s+/;
  const LETTER = /^[a-z]\)\s+/;

  function renderBlock(doc, block) {
    const lines = block.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
    if (!lines.length) return null;
    const first = lines[0].trim();

    if (lines.length === 1 && /^###\s+/.test(first)) return appendInline(el(doc, 'h3', 'book-h3'), first.replace(/^###\s+/, ''));
    if (lines.length === 1 && /^##\s+/.test(first)) return appendInline(el(doc, 'h2', 'book-h2'), first.replace(/^##\s+/, ''));

    if (lines.every(l => /^>\s?/.test(l.trim()))) {
      const q = el(doc, 'blockquote', 'book-quote');
      return appendInline(q, lines.map(l => l.trim().replace(/^>\s?/, '')).join(' '));
    }

    if (lines.every(l => BULLET.test(l.trim()))) {
      const ul = el(doc, 'ul', 'book-list');
      lines.forEach(l => ul.appendChild(appendInline(doc.createElement('li'), l.trim().replace(BULLET, ''))));
      return ul;
    }

    if (lines.every(l => LETTER.test(l.trim()))) {
      const ol = el(doc, 'ol', 'book-list book-list-letter');
      ol.setAttribute('type', 'a');
      lines.forEach(l => ol.appendChild(appendInline(doc.createElement('li'), l.trim().replace(LETTER, ''))));
      return ol;
    }

    // Numbered list: each "1." line starts an item; indented lines under it
    // (for example lettered sub-questions) become a nested list.
    if (NUMBER.test(first) && lines.every(l => NUMBER.test(l.trim()) || /^\s+\S/.test(l))) {
      const ol = el(doc, 'ol', 'book-list');
      let li = null;
      let sub = null;
      lines.forEach(l => {
        if (NUMBER.test(l.trim()) && !/^\s/.test(l)) {
          li = appendInline(doc.createElement('li'), l.trim().replace(NUMBER, ''));
          sub = null;
          ol.appendChild(li);
        } else {
          if (!sub) {
            sub = el(doc, 'ol', 'book-list book-list-letter');
            sub.setAttribute('type', 'a');
            li.appendChild(sub);
          }
          sub.appendChild(appendInline(doc.createElement('li'), l.trim().replace(LETTER, '')));
        }
      });
      return ol;
    }

    const p = doc.createElement('p');
    return appendInline(p, lines.map(l => l.trim()).join(' '));
  }

  function renderBookText(container, text) {
    const doc = container.ownerDocument;
    container.textContent = '';
    String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach(block => {
      const node = renderBlock(doc, block);
      if (node) container.appendChild(node);
    });
    return container;
  }

  // A chapter's text has been stored as `content` (reader, fixtures) and as
  // `body` (the 11-26 Library imports). Read either, so no chapter renders blank.
  function chapterText(ch) {
    if (!ch) return '';
    return String(ch.content || ch.body || '');
  }

  const api = { renderBookText, chapterText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BookFormat = api;
})(typeof window !== 'undefined' ? window : globalThis);
