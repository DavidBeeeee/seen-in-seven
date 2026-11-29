// WBR-500: web books render headings, lists and quotes from text nodes only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The browser script attaches itself to the global object.
await import('../js/book-format.js');
const { renderBookText, chapterText } = globalThis.BookFormat;

class Node {
  constructor(doc, tag, text) { this.ownerDocument = doc; this.tag = tag; this.text = text; this.children = []; this.attrs = {}; this.className = ''; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  set textContent(v) { this.children = v ? [new Node(this.ownerDocument, '#text', String(v))] : []; }
  get textContent() { return this.tag === '#text' ? this.text : this.children.map(c => c.textContent).join(''); }
}
const doc = { createElement: t => new Node(doc, t), createTextNode: t => new Node(doc, '#text', t) };
const render = text => renderBookText(new Node(doc, 'div'), text).children;

const out = render('## Action Items\n\n### Action Item 1: Write it Down\n\na) What am I working on?\nb) What is going well?\n\n- one\n- two\n\n1. First\n   a) sub one\n   b) sub two\n2. Second\n\n> Be yourself.\n\nPlain **bold** and *soft* words\nacross two lines.');
assert.deepEqual(out.map(n => n.tag), ['h2', 'h3', 'ol', 'ul', 'ol', 'blockquote', 'p']);
assert.equal(out[0].textContent, 'Action Items');
assert.equal(out[2].attrs.type, 'a');
assert.deepEqual(out[2].children.map(li => li.textContent), ['What am I working on?', 'What is going well?']);
assert.equal(out[4].children.length, 2, 'numbered list keeps two items');
assert.equal(out[4].children[0].children[1].children.length, 2, 'indented lettered lines nest under their item');
assert.deepEqual(out[6].children.map(n => n.tag), ['#text', 'strong', '#text', 'em', '#text']);
assert.equal(out[6].textContent, 'Plain bold and soft words across two lines.');

// Markup never becomes elements.
const evil = render('<img src=x onerror=alert(1)> **<b>x</b>**');
assert.equal(evil.length, 1);
assert.ok(evil[0].children.every(n => n.tag === '#text' || n.tag === 'strong'));
assert.equal(evil[0].textContent, '<img src=x onerror=alert(1)> <b>x</b>');

// Unmarked text renders as before: one paragraph per block.
assert.deepEqual(render('One.\n\nTwo.').map(n => n.tag), ['p', 'p']);

// Chapters stored as `content` or `body` both read.
assert.equal(chapterText({ content: 'a' }), 'a');
assert.equal(chapterText({ body: 'b' }), 'b');
assert.equal(chapterText(null), '');

// The reader uses the formatter, and loads it before vault.js.
const vault = readFileSync(new URL('../js/vault.js', import.meta.url), 'utf8');
assert.match(vault, /BookFormat\.renderBookText\(bodyEl, window\.BookFormat\.chapterText\(ch\)\)/);
const page = readFileSync(new URL('../api/_hub/vault.html', import.meta.url), 'utf8');
assert.ok(page.indexOf('/js/book-format.js') > 0 && page.indexOf('/js/book-format.js') < page.indexOf('/js/vault.js'));

// The sample book is real chapters with structure, not walls of text.
const sample = JSON.parse(readFileSync(new URL('../assets/vault/samples/idk-wtf-im-doing.json', import.meta.url), 'utf8'));
assert.equal(sample.chapters.length, 8);
for (const ch of sample.chapters) {
  const nodes = render(ch.content);
  assert.ok(nodes.length >= 3, ch.id + ' has several blocks');
  assert.ok(nodes.every(n => n.textContent.length < 700), ch.id + ' has no wall-of-text block');
  assert.ok(!/—/.test(ch.content), ch.id + ' has no em dash');
}
console.log('check-book-format: ok');
