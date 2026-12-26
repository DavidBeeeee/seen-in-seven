// WBR-519 Studio client readiness. A brand-new client can find Tools from the
// member sidebar, gets a short Start here orientation, never sees Sign in flash
// while their session loads, gets an honest empty shelf, and is never stranded
// by an unknown ?book= link. tools.html carries only five literal typo fixes;
// every David card, price and link stays byte-for-byte as it was.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

const html = read('index.html');
const studioJs = read('js/studio.js');
const tools = read('tools.html');
const vaultHtml = read('api/_hub/vault.html');
const vaultJs = read('js/vault.js');
const hubPage = read('api/hub-page.js');

// 1. Tools & Resources in the signed-in sidebar, nested inside the Solution
//    Vault dropdown (WBR-532, David 2026-12-12), and a dismissible Start here strip.
const sidebar = html.slice(html.indexOf('id="studio-sidebar"'), html.indexOf('</aside>', html.indexOf('id="studio-sidebar"')));
assert.match(sidebar, /<a class="nav-item" id="tools-nav-item" href="\/tools" hidden><span>Tools &amp; Resources<\/span><\/a>/, 'sidebar links to /tools');
const at = (s) => { const i = sidebar.indexOf(s); assert.ok(i >= 0, `sidebar missing ${s}`); return i; };
const vaultGroup = sidebar.slice(at('id="vault-nav-group"'), sidebar.indexOf('</details>', at('id="vault-nav-group"')));
assert.ok(vaultGroup.includes('id="tools-nav-item"'), 'Tools sits inside the Solution Vault dropdown');
assert.equal(sidebar.split('id="tools-nav-item"').length - 1, 1, 'no separate top-level Tools entry remains');
assert.ok(at('id="tools-nav-item"') < at('id="management-divider"'), 'Tools sits above the management divider');
assert.match(studioJs, /const vaultToolsNav = signedIn;/, 'Tools keeps the Solution Vault dropdown open for any signed-in member');
assert.match(studioJs, /el\('tools-nav-item'\)\.hidden = !signedIn/, 'Tools link is for signed-in members');

const memberView = html.slice(html.indexOf('id="studio-member-view"'));
const startHere = memberView.match(/<section class="studio-start-here" id="studio-start-here"[^>]*hidden>[\s\S]*?<\/section>/);
assert.ok(startHere, 'Start here strip lives in the member view and starts hidden');
assert.match(startHere[0], /href="\/tools"/, 'Start here points to Tools');
assert.match(startHere[0], /id="start-here-dismiss"/, 'Start here can be dismissed');
assert.equal((startHere[0].match(/<li>/g) || []).length, 3, 'Start here stays three short steps');
assert.ok(!/<article|app-card/.test(startHere[0]), 'Start here is a strip, not another card');
assert.ok(!/—/.test(startHere[0]), 'no em dashes in client copy');
assert.match(studioJs, /function shouldShowStartHere\(signedIn, localProgress\)/);
assert.match(studioJs, /el\('start-here-dismiss'\)\.addEventListener\('click', dismissStartHere\)/);

// Behavior: run the Start here helpers against a fake storage.
{
  const start = studioJs.indexOf('function startHereDismissed');
  const end = studioJs.indexOf('function renderStudio()');
  const store = {};
  const nodes = { 'studio-start-here': { hidden: false } };
  const ctx = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    el: (id) => nodes[id] || null,
    START_HERE_KEY: 'studio_start_here_done_v1',
    studioSession: { user: { id: 'u-new' } },
    JSON, String, Array
  };
  vm.createContext(ctx);
  vm.runInContext(studioJs.slice(start, end) + '\nthis.api = { shouldShowStartHere, dismissStartHere };', ctx);
  assert.equal(ctx.api.shouldShowStartHere(false, false), false, 'never shown signed out');
  assert.equal(ctx.api.shouldShowStartHere(true, true), false, 'hidden once SeenInSeven progress exists');
  assert.equal(ctx.api.shouldShowStartHere(true, false), true, 'shown to a brand-new member');
  ctx.api.dismissStartHere();
  assert.equal(nodes['studio-start-here'].hidden, true, 'Got it hides the strip now');
  assert.equal(ctx.api.shouldShowStartHere(true, false), false, 'and keeps it hidden after reload');
  ctx.studioSession = { user: { id: 'u-other' } };
  assert.equal(ctx.api.shouldShowStartHere(true, false), true, 'dismissal is per account');
}

// 2. No Sign in flash while data-auth="pending" resolves.
assert.match(html, /<body class="studio-home" data-auth="pending">/);
assert.match(html, /body\[data-auth="pending"\] #sign-in-button,\s*body\[data-auth="pending"\] #account-button \{ visibility: hidden; \}/, 'first paint hides Sign in while pending');
assert.match(studioJs, /el\('sign-in-button'\)\.hidden = signedIn \|\| !showFrontDoor;/, 'Sign in only appears once the signed-out view is decided');
assert.match(studioJs, /studioAuthEventSeen = true;/, 'auth events are tracked');
assert.match(studioJs, /if \(!studioAuthResolved && !studioAuthEventSeen\) \{/, 'fallback no longer forces signed-out while a reported session hydrates');
assert.match(studioJs, /const STUDIO_AUTH_FALLBACK_MS = 4000;/);
assert.ok(!/\}, 1000\);\s*\}\s*\n\s*window\.setInterval\(renderStudio/.test(studioJs), 'the one-second forced signed-out fallback is gone');
{
  // The onAuthStateChange body still defers its work (load-bearing auth rule).
  const cb = studioJs.slice(studioJs.indexOf('studioSb.auth.onAuthStateChange('), studioJs.indexOf("el('theme-button')"));
  assert.ok(!/await /.test(cb.split('setTimeout(')[0]), 'no await inside onAuthStateChange');
}

// 3. Honest empty shelf with recovery links; full shelves keep their header.
const emptyShelf = vaultHtml.match(/<section class="vault-empty" id="vault-books-empty" hidden>[\s\S]*?<\/section>/);
assert.ok(emptyShelf, 'empty shelf section exists');
assert.match(emptyShelf[0], /<h2>No books on your shelf yet\.<\/h2>/);
assert.match(emptyShelf[0], /href="\/"[\s\S]*?Return to My Studio/);
assert.match(emptyShelf[0], /href="\/tools"[\s\S]*?Browse Tools &amp; Resources/);
assert.match(vaultHtml, /<h1 id="vault-books-title">Your personal digital bookshelf\.<\/h1>/);
assert.match(vaultHtml, /<p id="vault-books-intro">/);
{
  const shelfFn = vaultJs.slice(vaultJs.indexOf('function renderBookShelf()'), vaultJs.indexOf('\n}\n', vaultJs.indexOf('function renderBookShelf()')));
  const emptyIdx = shelfFn.indexOf("setBookShelfHeader('empty')");
  const fullIdx = shelfFn.indexOf("setBookShelfHeader('full')");
  assert.ok(emptyIdx > 0 && emptyIdx < shelfFn.indexOf('return;', emptyIdx), 'zero books switches to the empty header');
  assert.ok(fullIdx > emptyIdx, 'one or more books restores the full header');
}

// Behavior: run the shelf helpers and the notice against a tiny fake DOM.
function makeDom() {
  const nodes = {};
  const mk = (tag) => ({
    tag, className: '', id: '', href: '', hidden: false, children: [], attrs: {}, _text: '',
    set textContent(v) { this._text = String(v); this.children = []; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    set innerHTML(v) { this._html = v; this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; }
  });
  for (const id of ['vault-link-notice', 'vault-books-title', 'vault-books-intro', 'vault-books-grid', 'vault-books-empty', 'vault-books-count']) nodes[id] = mk('div');
  return { nodes, document: { createElement: mk } };
}
function vaultSandbox(books) {
  const { nodes, document } = makeDom();
  const ctx = {
    document, window: {}, vaultEl: (id) => nodes[id] || null,
    EEEStudio: { refreshIcons() {} },
    applyVaultNewDots() {},
    vaultBooks: books, booksState: 'ready',
    bookCardHtml: (b) => '<article>' + b.slug + '</article>'
  };
  ctx.window.EEEStudio = ctx.EEEStudio;
  vm.createContext(ctx);
  const from = vaultJs.indexOf('// WBR-519: a notice can carry recovery links');
  const shelfStart = vaultJs.indexOf('function renderBookShelf()');
  const shelfEnd = vaultJs.indexOf('\n}\n', shelfStart) + 2;
  vm.runInContext(vaultJs.slice(from, shelfStart).replace(/^const /gm, 'var ') + vaultJs.slice(shelfStart, shelfEnd) +
    '\nthis.api = { showVaultLinkNotice, renderBookShelf };', ctx);
  return { ctx, nodes };
}
{
  const { ctx, nodes } = vaultSandbox([]);
  ctx.api.renderBookShelf();
  assert.equal(nodes['vault-books-title'].textContent, 'Your bookshelf is empty for now.', 'zero books: honest header');
  assert.ok(!/digital bookshelf/i.test(nodes['vault-books-title'].textContent));
  assert.equal(nodes['vault-books-empty'].hidden, false, 'zero books: recovery section shown');
}
{
  const { ctx, nodes } = vaultSandbox([{ slug: 'the-5e-framework', shelf: 'books' }]);
  ctx.api.renderBookShelf();
  assert.equal(nodes['vault-books-title'].textContent, 'Your personal digital bookshelf.', 'one book: full header untouched');
  assert.equal(nodes['vault-books-empty'].hidden, true, 'one book: no empty section');
  assert.equal(nodes['vault-books-count'].textContent, '1 title');
}
{
  const { ctx, nodes } = vaultSandbox([{ slug: 'x' }]);
  const notice = nodes['vault-link-notice'];
  ctx.api.showVaultLinkNotice('That book is not in the library for <b>a@b.c</b>.', { recovery: true });
  assert.equal(notice.hidden, false);
  assert.equal(notice.children[0].textContent, 'That book is not in the library for <b>a@b.c</b>.', 'message is text, never HTML');
  const links = notice.children[1].children.map((a) => [a.href, a.textContent]);
  assert.deepEqual(links, [['/', 'Return to My Studio'], ['/vault', 'Back to Book Shelf']], 'unknown book offers / and /vault');
  ctx.api.showVaultLinkNotice('');
  assert.equal(notice.hidden, true, 'clearing hides the notice');
  ctx.api.showVaultLinkNotice('Plain notice.');
  assert.equal(notice.children.length, 0, 'plain notices stay plain');
}
{
  // Zero books: no Book Shelf tab exists, so the notice never promises one.
  const { ctx, nodes } = vaultSandbox([]);
  ctx.api.showVaultLinkNotice('That book is not in the library for a@b.c.', { recovery: true });
  const links = nodes['vault-link-notice'].children[1].children.map((a) => [a.href, a.textContent]);
  assert.deepEqual(links, [['/', 'Return to My Studio']], 'zero books: unknown book offers only / (no dead Book Shelf link)');
}
assert.match(vaultJs, /sign out and sign in with that one\.', \{ recovery: true \}\);/, 'unknown ?book= inside the vault uses the recovery notice');

// 4. The server shell gate for an ungranted ?book= is a styled recovery
//    screen with / and /vault, not a single dead-end button.
{
  const bookGate = hubPage.slice(hubPage.indexOf("} else if (TOOL === 'vault' && /[?&]book=/"), hubPage.indexOf('} else {', hubPage.indexOf("} else if (TOOL === 'vault' && /[?&]book=/")));
  assert.match(bookGate, /b\.href = '\/'/);
  assert.match(bookGate, /Return to My Studio/);
  assert.match(bookGate, /shelf\.href = '\/vault'/);
  assert.match(bookGate, /Back to Book Shelf/);
  assert.match(hubPage, /class="eee-gate" id="hub-boot-gate"><section class="eee-gate-box">/, 'gate keeps the styled Studio gate box');
}

// 5. tools.html: five literal typo fixes, nothing else. Undoing exactly those
//    fixes must reproduce the pre-WBR-519 file byte for byte, so every David
//    card, price and link (Unlimited Teamwork included) is verbatim.
const TYPO_FIXES = [
  ['turn it into a real', 'turn into into a real'],
  ['experience you&#x27;ve<br> been through', 'experience you&#x27;ve<br> `been through'],
  ['cheap teleprompter', 'cheap telepromptor'],
  ['away on vacation', 'away on vcation'],
  ['up with what&#x27;s happening', 'up with whats happening']
];
for (const bad of ['into into', '`been through', 'telepromptor', 'vcation', 'whats happening']) {
  assert.ok(!tools.includes(bad), `tools.html still has "${bad}"`);
}
// 2026-12-23: the card pictures moved from the old Carrd site into
// assets/tools, since that site is losing the domain. Only their address may differ.
const asCarrd = tools.replace(/\/assets\/tools\/([^"]+)/g, (_, file) => {
  assert.ok(fs.existsSync(new URL('../assets/tools/' + file, import.meta.url)), `tools picture exists: ${file}`);
  return 'https://coloradomastermind.com/assets/images/' + file + '?v=09c90c5e';
});
// 2026-12-24: the My Studio button became David's small Home / Studio links.
let undone = asCarrd;
for (const [now, was] of [
  ['<link rel="stylesheet" href="/css/site-links.css?v=1">\n', ''],
  ['<nav class="site-links" aria-label="Site"><a href="https://www.coloradomastermind.com">Home</a><a href="/">Studio</a></nav>', ''],
  ['<div class="header-actions">', '<div class="header-actions"><a class="secondary-button" href="/">My Studio</a>']
]) {
  assert.equal(undone.split(now).length, 2, `header link change present once: ${now.slice(0, 40)}`);
  undone = undone.replace(now, was);
}
for (const [fixed, original] of TYPO_FIXES) {
  assert.equal(undone.split(fixed).length - 1, 1, `fix present once: ${fixed}`);
  undone = undone.replace(fixed, original);
}
assert.equal(sha(undone), 'f15e1ebdcc818d32abf29284facb7ba59c8fe3866310468dbc6d1a8a63061860', 'tools.html differs from the original beyond the five typo fixes');
const links = [...undone.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
assert.equal(links.length, 98, 'every tools link and image is still there');
assert.equal(sha(links.join('\n')), 'e02d1abfefd58e5caaaa4a9591dcb352427d112c57f13b7e76b5de7eef42f07a', 'tools links unchanged');
assert.equal((tools.match(/\$[0-9][0-9,]*/g) || []).join(' '), '$597 $97 $800 $497 $20 $15 $15 $4', 'tools prices unchanged');
assert.match(tools, /<h3><a href="https:\/\/coloradomastermind\.onlinecoursehost\.com\/subscription" rel="noopener">Unlimited Teamwork With Bee<\/a><\/h3><div class="tool-subtitle">\$800 Monthly<\/div>/, 'Unlimited Teamwork card verbatim');

// 6. Wired into npm test.
const pkg = JSON.parse(read('package.json'));
assert.equal(pkg.scripts['check:studio-client-ready'], 'node scripts/check-studio-client-ready.mjs');
assert.match(pkg.scripts.test, /npm run check:studio-client-ready/);

console.log('PASS check-studio-client-ready: Tools in the member sidebar, Start here strip, no pending Sign in flash, honest empty shelf, unknown-book recovery, tools.html typo-only.');
