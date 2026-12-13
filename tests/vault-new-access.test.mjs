import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/vault-new-access.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(src, sandbox);
const api = sandbox.window.VaultNewAccess;

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), keys: () => [...m.keys()] };
}

test('first load records the existing shelf as seen, so nothing old glows', () => {
  const r = api.reconcile(api.emptyState(), { book: ['5e-framework', 'certainty'], course: ['och'] });
  assert.deepEqual([...r.fresh.book, ...r.fresh.course], []);
  assert.equal(r.state.baseline, true);
});

test('a member who just got a new book sees it as new on the section and the item', () => {
  const first = api.reconcile(api.emptyState(), { book: ['5e-framework'], course: [] }).state;
  const r = api.reconcile(first, { book: ['5e-framework', 'new-book'], course: ['new-course'] });
  assert.deepEqual([...r.fresh.book], ['new-book']);
  assert.deepEqual([...r.fresh.course], ['new-course']);
});

test('opening the new book clears its dot, and the section has nothing new left', () => {
  const first = api.reconcile(api.emptyState(), { book: ['a'], course: [] }).state;
  const seen = api.markSeen(first, 'book', 'b');
  const r = api.reconcile(seen, { book: ['a', 'b'], course: [] });
  assert.equal(r.fresh.book.length, 0);
});

test('a list that failed to load marks nothing seen or new', () => {
  const r = api.reconcile(api.emptyState(), { book: null, course: null });
  assert.equal(r.state.baseline, false);
  const first = api.reconcile(api.emptyState(), { book: ['a'], course: null }).state;
  const later = api.reconcile(first, { book: ['a'], course: ['c'] });
  assert.deepEqual([...later.fresh.course], ['c']);
});

test('remembered per member: one member opening a book does not clear it for another', () => {
  const storage = memoryStorage();
  const base = api.reconcile(api.emptyState(), { book: ['a'], course: [] }).state;
  api.save(storage, 'member-1', base);
  api.save(storage, 'member-2', base);
  api.save(storage, 'member-1', api.markSeen(api.load(storage, 'member-1'), 'book', 'new'));
  assert.equal(api.reconcile(api.load(storage, 'member-1'), { book: ['a', 'new'], course: [] }).fresh.book.length, 0);
  assert.deepEqual([...api.reconcile(api.load(storage, 'member-2'), { book: ['a', 'new'], course: [] }).fresh.book], ['new']);
  assert.ok(storage.keys().every(k => k.startsWith(api.PREFIX)));
});

test('corrupt saved state is treated as a first load, never a crash', () => {
  const s = api.parseState('{not json');
  assert.equal(s.baseline, false);
});
