// WBR-503: Studio Admin can gift any published book, alone or with apps, and a
// book-only access link never points at a book whose grant failed.
// Offline: loads the real enrollment functions from js/admin-studio.js into a
// VM with a fake DOM and a fake Supabase client. No network, no database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (...parts) => fs.readFileSync(new URL('../' + parts.join('/'), import.meta.url), 'utf8');
const adminJs = read('js', 'admin-studio.js');
const adminHtml = read('admin.html');

function extract(src, signature) {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, 'admin-studio.js defines ' + signature);
  const end = src.indexOf('\n}\n', start);
  assert.ok(end > start, signature + ' has a closing brace');
  return src.slice(start, end + 3);
}
function extractConst(src, name) {
  const start = src.indexOf('const ' + name + ' =');
  assert.ok(start >= 0, 'admin-studio.js defines ' + name);
  const end = src.indexOf('];\n', start);
  const lineEnd = src.indexOf(';\n', start);
  return src.slice(start, (src.slice(start, lineEnd).includes('[') ? end + 3 : lineEnd + 2));
}

const FUNCTIONS = [
  'function escapeHtml(value) {',
  'function safeAttr(value) {',
  'function setEnrollmentMessage(message, type) {',
  'function publishedGiftBooks(books) {',
  'function giftBookTitle(slug) {',
  'function renderEnrollmentGiftBooks() {',
  'function selectedGiftBookSlugs() {',
  'async function grantGiftBooks(email, slugs) {',
  'function bookOnlyNextPath(bookResult) {',
  'function bookGiftNote(bookResult) {',
  'async function enrollCustomer(event) {'
];
const source = [extractConst(adminJs, 'ACCESS_APPS'), extractConst(adminJs, 'HUB_BUNDLE')]
  .concat(FUNCTIONS.map(sig => extract(adminJs, sig)))
  .join('\n')
  // Top-level const/function bindings are script-scoped; expose what the test drives.
  + '\nthis.api = { publishedGiftBooks, renderEnrollmentGiftBooks, selectedGiftBookSlugs, bookOnlyNextPath, enrollCustomer };';

// ---- Minimal fake DOM ----------------------------------------------------
class FakeInput {
  constructor(attrs) { this.id = attrs.id; this.className = attrs.class || ''; this.type = 'checkbox'; this.checked = false; this.dataset = { bookSlug: attrs['data-book-slug'] }; this.parentElement = { textContent: attrs.label }; }
}
function parseBoxes(html) {
  const out = [];
  const re = /<label><input ([^>]*)>([^<]*)<\/label>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    m[1].replace(/([a-z-]+)="([^"]*)"/g, (_, k, v) => { attrs[k] = v; return ''; });
    attrs.label = m[2];
    out.push(new FakeInput(attrs));
  }
  return out;
}
function fallbackHtml() {
  const block = adminHtml.match(/<span class="enrollment-gift-books" id="enrollment-gift-books"[^>]*>([\s\S]*?)<\/span><\/fieldset>/);
  assert.ok(block, 'admin.html has the #enrollment-gift-books container inside the enrollment fieldset');
  return block[1];
}

function makeWorld({ books, booksError, failSlugs = [], enrollError = null, apps = [], gifts = [] }) {
  const calls = { rpc: [], otp: [] };
  const container = {
    _html: '', boxes: [],
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; this.boxes = parseBoxes(v); },
    querySelectorAll(sel) { assert.equal(sel, 'input.enrollment-gift-book'); return this.boxes.filter(b => b.className.includes('enrollment-gift-book')); }
  };
  container.innerHTML = fallbackHtml();
  const message = { textContent: '', className: '' };
  const appBoxes = {};
  for (const key of ['seeninseven', 'storysculpt', 'navigator', 'vault', 'boardroom', 'certainty', 'eee']) appBoxes['enrollment-' + key] = { checked: apps.includes(key) };
  const els = {
    'enrollment-gift-books': container,
    'enrollment-message': message,
    'enrollment-email': { value: ' Person@Example.com ' },
    'enrollment-name': { value: 'Person' },
    'enrollment-submit': { disabled: false, querySelector: () => ({ textContent: '' }) },
    'enrollment-form': { reset() { for (const b of container.boxes) b.checked = false; } },
    ...appBoxes
  };
  const ctx = {
    console,
    studioAdminState: { books, errors: booksError ? { books: booksError } : {} },
    adminEl: id => els[id] || null,
    document: { querySelector: sel => { const m = sel.match(/data-book-slug="([^"]*)"/); return m ? container.boxes.find(b => b.dataset.bookSlug === m[1]) || null : null; } },
    adminSb: {
      rpc: async (name, args) => {
        calls.rpc.push({ name, args });
        if (name === 'admin_enroll_studio_customer') return { error: enrollError };
        if (name === 'admin_grant_book') return failSlugs.includes(args.p_book_slug) ? { error: { message: 'grant refused for ' + args.p_book_slug } } : { error: null };
        throw new Error('unexpected rpc ' + name);
      }
    },
    sendStudioAccessEmail: async (email, appKey, nextPath) => { calls.otp.push({ email, appKey, nextPath }); return null; },
    loadStudioAdmin: async () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx, { filename: 'admin-studio-slice.js' });
  ctx.api.renderEnrollmentGiftBooks();
  for (const slug of gifts) {
    const box = container.boxes.find(b => b.dataset.bookSlug === slug);
    assert.ok(box, 'a gift box exists for ' + slug);
    box.checked = true;
  }
  return { ctx, api: ctx.api, calls, container, message };
}
const submit = world => world.api.enrollCustomer({ preventDefault() {} });

const CATALOG = [
  { slug: '5e-framework', title: 'The 5E Framework', status: 'published' },
  { slug: 'idk-wtf-im-doing', title: "IDK WTF I'm Doing... And It's Okay!", status: 'published' },
  { slug: 'content-toolkit', title: 'Content Toolkit', status: 'published' },
  { slug: 'old-guide', title: 'Old Guide', status: 'retired' },
  { slug: 'draft-book', title: 'Draft Book', status: 'unpublished' },
  { slug: 'sample-web-book', title: 'Sample Web Book', status: 'published' }
];

// 1. Static shape: container, fallback boxes, cache bust, no 5E-only lock.
console.log('1. Admin form shape...');
assert.ok(adminHtml.includes('/js/admin-studio.js?v=admin-book-gifts-1'), 'admin.html busts the admin-studio.js cache');
assert.ok(!adminHtml.includes('id="enrollment-book-5e"'), 'the single hardcoded 5E checkbox is gone');
const fallback = parseBoxes(fallbackHtml());
assert.deepEqual(fallback.map(b => b.dataset.bookSlug), ['5e-framework', 'idk-wtf-im-doing'], 'fallback boxes for both starter books');
for (const box of fallback) assert.ok(box.id === 'enrollment-book-' + box.dataset.bookSlug && box.parentElement.textContent.trim(), 'each fallback box has an id and a visible label');
assert.ok(/id="enrollment-gift-books" role="group" aria-label="[^"]+"/.test(adminHtml), 'gift books are an accessible labelled group');
assert.ok(!/enrollment-book-5e['"]/.test(adminJs), 'admin-studio.js no longer reads the 5E-only checkbox');
assert.ok(!/p_book_slug: '5e-framework'/.test(adminJs.slice(adminJs.indexOf('async function enrollCustomer'))), 'enrollment no longer hardcodes the 5E slug');
assert.ok(adminJs.includes("rpc('admin_grant_book', { p_email: email, p_book_slug: slug })"), 'gifts go through the existing admin_grant_book RPC');
assert.ok(adminJs.includes('renderEnrollmentGiftBooks();'), 'the picker re-renders with the admin dashboard');
assert.ok(!/—/.test(adminHtml.slice(adminHtml.indexOf('enrollment-gift-books'), adminHtml.indexOf('enrollment-gift-books') + 600)), 'no em dash in the picker');
console.log('PASS');

// 2. Dynamic catalog: published only.
console.log('2. Published-only catalog...');
{
  const w = makeWorld({ books: CATALOG });
  const slugs = w.container.boxes.map(b => b.dataset.bookSlug);
  assert.deepEqual(slugs.slice().sort(), ['5e-framework', 'content-toolkit', 'idk-wtf-im-doing'], 'only published, non-sample books are offered');
  for (const hidden of ['old-guide', 'draft-book', 'sample-web-book']) assert.ok(!slugs.includes(hidden), hidden + ' is not offered');
  assert.deepEqual(Array.from(w.api.selectedGiftBookSlugs()), [], 'nothing is ticked by default');
  // A tick survives a dashboard refresh as live state.
  w.container.boxes.find(b => b.dataset.bookSlug === 'content-toolkit').checked = true;
  w.api.renderEnrollmentGiftBooks();
  assert.deepEqual(Array.from(w.api.selectedGiftBookSlugs()), ['content-toolkit'], 'a ticked book stays ticked across a refresh');
  assert.ok(!w.container.innerHTML.includes(' checked'), 'ticks are live state, so a form reset clears them');
  // Titles are escaped.
  const x = makeWorld({ books: [{ slug: 'x', title: '<b>x</b>', status: 'published' }] });
  assert.ok(!x.container.innerHTML.includes('<b>x</b>'), 'book titles are escaped');
  // A failed catalog load keeps the fallback boxes.
  const f = makeWorld({ books: [], booksError: { message: 'down' } });
  assert.deepEqual(f.container.boxes.map(b => b.dataset.bookSlug), ['5e-framework', 'idk-wtf-im-doing'], 'catalog error keeps the fallback boxes');
  const e = makeWorld({ books: [{ slug: 'r', title: 'R', status: 'retired' }] });
  assert.equal(e.container.boxes.length, 0, 'no published books means no boxes');
  assert.ok(/No published books/.test(e.container.innerHTML), 'and says so');
}
console.log('PASS');

// 3. Single book-only gift: one grant, no app enrollment, link to that book.
console.log('3. Single book-only gift...');
{
  const w = makeWorld({ books: CATALOG, gifts: ['idk-wtf-im-doing'] });
  await submit(w);
  assert.deepEqual(w.calls.rpc.map(c => c.name), ['admin_grant_book'], 'book-only creates no Studio app access');
  assert.deepEqual({ ...w.calls.rpc[0].args }, { p_email: 'person@example.com', p_book_slug: 'idk-wtf-im-doing' });
  assert.equal(w.calls.otp.length, 1);
  assert.equal(w.calls.otp[0].nextPath, '/vault?book=idk-wtf-im-doing');
  assert.equal(w.message.className, 'enrollment-message success');
  assert.ok(w.message.textContent.includes("IDK WTF I'm Doing... And It's Okay!"), 'message names the granted book');
}
console.log('PASS');

// 4. Multi-book gift: every book granted, link opens the first.
console.log('4. Multi-book gift...');
{
  const w = makeWorld({ books: CATALOG, gifts: ['5e-framework', 'content-toolkit'] });
  await submit(w);
  // Books are granted in the order the picker shows them (by title).
  assert.deepEqual(w.calls.rpc.map(c => c.args.p_book_slug), ['content-toolkit', '5e-framework']);
  assert.equal(w.calls.otp[0].nextPath, '/vault?book=content-toolkit');
  assert.ok(/Content Toolkit, The 5E Framework/.test(w.message.textContent), 'message lists every granted book');
}
console.log('PASS');

// 5. Partial grant: first ticked book fails, the link opens the one that worked.
console.log('5. Partial grant routes to the first succeeded book...');
{
  const w = makeWorld({ books: CATALOG, gifts: ['5e-framework', 'idk-wtf-im-doing', 'content-toolkit'], failSlugs: ['content-toolkit'] });
  await submit(w);
  assert.equal(w.calls.rpc.length, 3, 'a failed grant does not stop the others');
  assert.equal(w.calls.rpc[0].args.p_book_slug, 'content-toolkit', 'the failing book is the first box ticked in picker order');
  assert.equal(w.calls.otp.length, 1);
  assert.equal(w.calls.otp[0].nextPath, '/vault?book=idk-wtf-im-doing', 'link opens the first book that was actually granted');
  assert.notEqual(w.calls.otp[0].nextPath, '/vault?book=content-toolkit', 'never the failed first box');
  assert.equal(w.message.className, 'enrollment-message error', 'a partial gift is flagged');
  assert.ok(/Content Toolkit was NOT granted: grant refused for content-toolkit/.test(w.message.textContent), 'the failed book is named with its reason');
  assert.ok(/lifetime gifts: IDK WTF I'm Doing\.\.\. And It's Okay!, The 5E Framework\./.test(w.message.textContent), 'the granted books are named');
}
console.log('PASS');

// 6. All book grants fail on a book-only enrollment: refuse, no email.
console.log('6. All-failed book-only gift sends nothing...');
{
  const w = makeWorld({ books: CATALOG, gifts: ['5e-framework', 'idk-wtf-im-doing'], failSlugs: ['5e-framework', 'idk-wtf-im-doing'] });
  await submit(w);
  assert.equal(w.calls.otp.length, 0, 'no access email when nothing was granted');
  assert.equal(w.message.className, 'enrollment-message error');
  assert.ok(/No book was granted, so no access email was sent\./.test(w.message.textContent));
  assert.ok(/The 5E Framework was NOT granted/.test(w.message.textContent) && /IDK WTF I'm Doing\.\.\. And It's Okay! was NOT granted/.test(w.message.textContent), 'each failure is named');
  // Nothing ticked at all is refused before any call.
  const none = makeWorld({ books: CATALOG });
  await submit(none);
  assert.equal(none.calls.rpc.length + none.calls.otp.length, 0);
  assert.ok(/Choose at least one app or book/.test(none.message.textContent));
}
console.log('PASS');

// 7. App plus book: normal enrollment, app link (no book redirect), per-book status.
console.log('7. Mixed app and book enrollment...');
{
  const w = makeWorld({ books: CATALOG, apps: ['seeninseven'], gifts: ['content-toolkit', '5e-framework'], failSlugs: ['content-toolkit'] });
  await submit(w);
  assert.equal(w.calls.rpc[0].name, 'admin_enroll_studio_customer');
  assert.deepEqual(Array.from(w.calls.rpc[0].args.target_app_keys), ['seeninseven']);
  assert.equal(w.calls.otp.length, 1, 'the app access email still goes out');
  assert.equal(w.calls.otp[0].appKey, 'seeninseven');
  assert.equal(w.calls.otp[0].nextPath, null, 'app enrollment keeps the normal app link, not a book redirect');
  assert.ok(/Content Toolkit was NOT granted/.test(w.message.textContent) && /lifetime gifts: The 5E Framework\./.test(w.message.textContent), 'per-book status is explicit');
  const ok = makeWorld({ books: CATALOG, apps: ['vault'], gifts: ['5e-framework'] });
  await submit(ok);
  assert.equal(ok.calls.otp[0].nextPath, null);
  assert.equal(ok.message.className, 'enrollment-message success');
  // An app enrollment failure stops before any book or email.
  const bad = makeWorld({ books: CATALOG, apps: ['vault'], gifts: ['5e-framework'], enrollError: { message: 'enroll refused' } });
  await submit(bad);
  assert.deepEqual(bad.calls.rpc.map(c => c.name), ['admin_enroll_studio_customer']);
  assert.equal(bad.calls.otp.length, 0);
  assert.equal(bad.message.textContent, 'enroll refused');
}
console.log('PASS');

// 8. Pure helper contract.
console.log('8. Helper contract...');
{
  const { api } = makeWorld({ books: CATALOG });
  assert.equal(api.bookOnlyNextPath({ granted: [], failed: [{ slug: 'a' }] }), null);
  assert.equal(api.bookOnlyNextPath({ granted: ['a b'], failed: [] }), '/vault?book=a%20b');
  assert.equal(api.publishedGiftBooks(null).length, 0);
  assert.deepEqual(Array.from(api.publishedGiftBooks(CATALOG), b => b.slug), ['content-toolkit', 'idk-wtf-im-doing', '5e-framework'], 'sorted by title');
}
console.log('PASS');

console.log('check-admin-book-gifts: all checks passed.');
