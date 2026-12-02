// Colorado Mastermind Networking Directory preview check (WBR-477, 2026-11-09)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = read('network.html');
const js = read('js/network.js');
const adminHtml = read('admin.html');
const adminJs = read('js/admin-studio.js');
const sql = read('supabase_migrations/2026-11-09_network_directory.sql');
const vercel = JSON.parse(read('vercel.json'));

// 1. No em dashes in copy
for (const [name, content] of [['network.html', html], ['js/network.js', js], ['migration', sql]]) {
  assert.doesNotMatch(content, /—/, `${name} must not contain em dashes`);
}

// 2. Uses hub-theme.css tokens and responsive layout
assert.match(html, /href="\/css\/hub-theme\.css"/, 'network.html must load css/hub-theme.css');
assert.match(html, /@media \(max-width: 860px\)/, 'network.html must include mobile responsive styles');

// 3. Form fields and accessibility attributes (labels, focus order, error text)
for (const [id, errId] of [
  ['network-name', 'network-name-error'],
  ['network-what', 'network-what-error'],
  ['network-link', 'network-link-error'],
  ['network-consent', 'network-consent-error']
]) {
  assert.match(html, new RegExp(`for="${id}"`), `Label must exist for ${id}`);
  assert.match(html, new RegExp(`id="${id}"`), `Input must exist for ${id}`);
  assert.match(html, new RegExp(`aria-errormessage="${errId}"`), `${id} must link to error text ${errId}`);
  assert.match(html, new RegExp(`id="${errId}"`), `Error element ${errId} must exist`);
}
assert.match(html, /name="open_to_collaborating" value="yes"/, 'Collaborating radio yes must exist');
assert.match(html, /name="open_to_collaborating" value="no"/, 'Collaborating radio no must exist');

// 4. Route rewrite in vercel.json
const rewrites = Object.fromEntries(vercel.rewrites.map(r => [r.source, r.destination]));
assert.equal(rewrites['/network'], '/network.html');
assert.equal(rewrites['/network/'], '/network.html');

// 5. Migration defines table, RLS, approved-only public read, and admin functions
assert.match(sql, /create table if not exists public\.network_directory/);
assert.match(sql, /alter table public\.network_directory enable row level security/);
assert.match(sql, /using \(status = 'approved'\)/, 'The 11-09 policy read approved entries only');
// David 2026-11-14: cards show the moment they are sent, gray and Unverified
// until he approves; hidden cards never show. The open-cards migration replaces the policy.
const openSql = read('supabase_migrations/2026-11-14_network_directory_open_cards.sql');
assert.match(openSql, /using \(status in \('pending', 'approved'\)\)/, 'Public select must show unverified and verified cards, never hidden');
assert.match(openSql, /function public\.admin_delete_network_directory_entry[\s\S]*vault_caller_is_admin\(\)/);
assert.match(sql, /create or replace function public\.admin_get_network_directory/);
assert.match(sql, /create or replace function public\.admin_set_network_directory_status/);

// 6. Admin page includes approval list
assert.match(adminHtml, /id="network-directory"/, 'admin.html must include #network-directory section');
assert.match(adminHtml, /id="network-admin-rows"/, 'admin.html must include #network-admin-rows table body');
assert.match(adminJs, /function renderNetworkDirectoryAdmin\(/, 'admin-studio.js must render networking approval list');
assert.match(adminJs, /function adminSetNetworkDirectoryStatus\(/, 'admin-studio.js must allow approving or hiding entries');

// 7. Behavioral walkthrough in VM: submit form -> thank-you shown & entry hidden -> approve -> entry shown
const elements = {};
function makeEl(id, init = {}) {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  const el = {
    id,
    value: init.value || '',
    checked: Boolean(init.checked),
    hidden: Boolean(init.hidden),
    disabled: false,
    textContent: '',
    innerHTML: '',
    className: '',
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: c => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: k => attrs[k] || null,
    removeAttribute: k => { delete attrs[k]; },
    hasAttribute: k => Object.prototype.hasOwnProperty.call(attrs, k),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    trigger: (type, ev = {}) => { if (listeners[type]) return listeners[type](ev); },
    matches: sel => sel.includes('input') || sel.includes('textarea'),
    querySelector: () => ({ textContent: '' }),
    focus: () => {},
    reset: () => {
      elements['network-name'].value = '';
      elements['network-what'].value = '';
      elements['network-link'].value = '';
      elements['network-consent'].checked = false;
    }
  };
  if (init.errormessage) attrs['aria-errormessage'] = init.errormessage;
  elements[id] = el;
  return el;
}

makeEl('network-name', { errormessage: 'network-name-error' });
makeEl('network-what', { errormessage: 'network-what-error' });
makeEl('network-link', { errormessage: 'network-link-error' });
makeEl('network-consent', { errormessage: 'network-consent-error' });
makeEl('network-name-error');
makeEl('network-what-error');
makeEl('network-link-error');
makeEl('network-consent-error');
makeEl('network-form');
makeEl('network-submit');
makeEl('network-form-status', { hidden: true });
makeEl('network-directory-count');
makeEl('pending-count-badge');
makeEl('network-directory-list');
makeEl('network-admin-list');
makeEl('network-admin-preview', { hidden: true });
makeEl('toggle-admin-preview');
makeEl('theme-button');

const storage = new Map();
const context = vm.createContext({
  window: {
    crypto: { randomUUID: () => 'test-entry-123' },
    addEventListener: () => {}
  },
  document: {
    getElementById: id => elements[id] || null,
    querySelector: sel => {
      if (sel.includes('open_to_collaborating')) return { value: 'yes' };
      return null;
    },
    documentElement: { classList: { toggle: () => false } },
    addEventListener: () => {}
  },
  localStorage: {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => storage.set(k, String(v))
  }
});

vm.runInContext(js, context);

// Initial render has 1 seeded approved entry (David Bee)
assert.equal(elements['network-directory-count'].textContent, '1 card');
assert.equal(elements['pending-count-badge'].textContent, '0');
assert.match(elements['network-directory-list'].innerHTML, /David Bee/);

// Scenario 1: Visitor fills the form and sees a thank-you; the new card shows at once, gray and Unverified
elements['network-name'].value = 'Maya Lin';
elements['network-what'].value = 'B2B podcast producer helping founders launch interview shows.';
elements['network-link'].value = 'https://mayalin.example.com';
elements['network-consent'].checked = true;

await elements['network-form'].trigger('submit', { preventDefault() {} });

assert.equal(elements['network-form-status'].hidden, false, 'Thank-you status must become visible');
assert.match(elements['network-form-status'].textContent, /Thank you, Maya Lin\. Your card is up\. It shows as Unverified until David checks it\./);
assert.equal(elements['network-directory-count'].textContent, '2 cards', 'The new card counts at once');
assert.equal(elements['pending-count-badge'].textContent, '1', 'Pending count must increment to 1');
assert.match(elements['network-directory-list'].innerHTML, /is-unverified[\s\S]*Unverified[\s\S]*Maya Lin/, 'The new card must show at once, marked Unverified');
assert.match(elements['network-admin-list'].innerHTML, /Maya Lin \(Pending approval \(hidden\)\)/, 'Unapproved entry must appear in admin queue');

// Scenario 2: Admin approves the entry -> Approved entry shows with name, what they do, link, collaboration flag
await context.setEntryStatus('test-entry-123', 'approved');
assert.equal(elements['network-directory-count'].textContent, '2 cards', 'Count stays 2 after approval');
assert.doesNotMatch(elements['network-directory-list'].innerHTML, /is-unverified/, 'An approved card is no longer gray');
assert.equal(elements['pending-count-badge'].textContent, '0', 'Pending count must become 0 after approval');
assert.match(elements['network-directory-list'].innerHTML, /Maya Lin/, 'Approved entry name must show');
assert.match(elements['network-directory-list'].innerHTML, /B2B podcast producer helping founders launch interview shows\./, 'Approved entry bio must show');
assert.match(elements['network-directory-list'].innerHTML, /https:\/\/mayalin\.example\.com/, 'Approved entry link must show');
assert.match(elements['network-directory-list'].innerHTML, /Open to collaborating/, 'Approved entry collaboration flag must show');

// Scenario 3 (WBR-477, 2026-11-30): on the live host, practice cards never stand
// in for the live table. A failed load says so, nothing seeds storage, and a
// storage event from another tab does not repaint the list.
{
  const liveEls = {};
  for (const id of Object.keys(elements)) {
    liveEls[id] = { ...elements[id], innerHTML: '', textContent: '', hidden: elements[id].hidden, addEventListener: () => {}, querySelector: () => null };
  }
  const liveStorage = new Map();
  const listeners = {};
  const liveContext = vm.createContext({
    window: {
      location: { hostname: 'studio.coloradomastermind.com' },
      crypto: { randomUUID: () => 'live-entry' },
      addEventListener: (type, fn) => { listeners[type] = fn; }
    },
    document: {
      getElementById: id => liveEls[id] || null,
      querySelector: () => null,
      documentElement: { classList: { toggle: () => false } },
      addEventListener: () => {}
    },
    localStorage: {
      getItem: k => liveStorage.has(k) ? liveStorage.get(k) : null,
      setItem: (k, v) => liveStorage.set(k, String(v))
    }
  });
  vm.runInContext(js, liveContext);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(liveEls['network-directory-list'].innerHTML, /Cards could not load\. Refresh to try again\./, 'Live host failed load must say so');
  assert.doesNotMatch(liveEls['network-directory-list'].innerHTML, /Founder of Colorado Mastermind/, 'Live host must never show practice cards');
  assert.equal(liveStorage.size, 0, 'Live host must not seed the practice list into storage');
  assert.equal(typeof listeners.storage, 'function');
  liveStorage.set('cm_network_preview_entries_v1', JSON.stringify([{ id: 'x', name: 'Practice Person', what_you_do: 'Practice', status: 'approved' }]));
  listeners.storage({ key: 'cm_network_preview_entries_v1' });
  assert.doesNotMatch(liveEls['network-directory-list'].innerHTML, /Practice Person/, 'Another tab writing storage must not repaint live cards');
}

// Scenario 4 (WBR-477 header, 2026-12-01): a signed-out visitor sees Sign in
// and never Admin; a member sees My Studio; Admin shows only for an admin.
assert.match(html, /id="network-signin-link" href="\/\?next=\/network"/, 'Header must offer Sign in that returns to /network');
assert.match(html, /id="network-studio-link"[^>]*hidden/, 'My Studio starts hidden');
assert.match(html, /id="network-admin-link"[^>]*hidden/, 'Admin starts hidden in the markup');
assert.match(html, /\.header-actions \[hidden\] \{ display: none !important; \}/, 'A hidden header link must not be shown by button display rules');
for (const who of [
  { name: 'visitor', session: null, profile: null, signIn: false, studio: true, admin: true },
  { name: 'member', session: { user: { id: 'm1' } }, profile: { is_admin: false }, signIn: true, studio: false, admin: true },
  { name: 'admin', session: { user: { id: 'a1' } }, profile: { is_admin: true }, signIn: true, studio: false, admin: false }
]) {
  const hdr = {
    'network-signin-link': { hidden: false },
    'network-studio-link': { hidden: true },
    'network-admin-link': { hidden: true }
  };
  const fakeSb = {
    auth: { getSession: async () => ({ data: { session: who.session } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: who.profile }) }) }) })
  };
  const hdrContext = vm.createContext({
    window: { location: { hostname: 'localhost' }, crypto: { randomUUID: () => 'h' }, addEventListener: () => {}, supabase: { createClient: () => fakeSb } },
    document: { getElementById: id => hdr[id] || null, querySelector: () => null, documentElement: { classList: { toggle: () => false } }, addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} }
  });
  vm.runInContext(js, hdrContext);
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(hdr['network-signin-link'].hidden, who.signIn, `${who.name}: Sign in hidden=${who.signIn}`);
  assert.equal(hdr['network-studio-link'].hidden, who.studio, `${who.name}: My Studio hidden=${who.studio}`);
  assert.equal(hdr['network-admin-link'].hidden, who.admin, `${who.name}: Admin hidden=${who.admin}`);
}

console.log('PASS check-network-directory: form, accessibility, new cards show at once as Unverified, approval clears it, hidden never shows, admin delete, migrations verified.');
