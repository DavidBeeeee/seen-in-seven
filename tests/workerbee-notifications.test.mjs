// WBR-542. The glowing dots on the Dashboard and /todo. The rules are tested on
// the real module; its two site-absolute imports are pointed at the files here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const source = read('js/workerbee-notifications.js').replace(/from '\/js\//g, `from '${new URL('js/', root).href}`);
const n = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const ask = (id, body = 'Which cover do you want?', extra = {}) =>
  ({ id, author: 'workerbee', body, created_at: '2026-12-15T10:00:00Z', acknowledged_at: null, ...extra });
const card = (id, { notes = [], title = 'Card ' + id, status = 'active', ...meta } = {}) => ({
  id: 'u-' + id, kind: 'commitment', status, title, body: 'Detail', notes,
  metadata: { source: 'roadmap', roadmap_item_id: id, roadmap_status: 'active', owner: 'workerbee', ...meta }
});
const page = (updates, tasks = []) => ({ updates, tasks });
const first = state => n.reconcile(n.emptyState(), n.collect(state)).state;
const unread = (saved, state) => n.reconcile(saved, n.collect(state)).unread;
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), keys: () => [...m.keys()] }; };

test('first load is the baseline: existing questions and cards never light up', () => {
  const state = page([card('A', { notes: [ask('q1')] })], [{ id: 't1', status: 'active', owner: 'david', title: 'T', notes: [ask('q2')] }]);
  const result = n.reconcile(n.emptyState(), n.collect(state));
  assert.deepEqual(result.unread, []);
  assert.deepEqual(result.state.baseline, { question: true, item: true });
  assert.deepEqual(unread(result.state, state), []);
});

test('a new question lights its own card, on the side of the Board that owns it', () => {
  const task = { id: 't1', status: 'active', owner: 'david', title: 'T', notes: [] };
  const saved = first(page([card('A'), card('B', { owner: 'david' })], [task]));
  const lit = unread(saved, page([card('A', { notes: [ask('q1')] }), card('B', { owner: 'david', notes: [ask('q2')] })], [{ ...task, notes: [ask('q3')] }]));
  assert.deepEqual(lit.map(e => [e.target, e.owner, e.reason]).sort(),
    [['task:t1', 'david', 'question'], ['update:u-A', 'workerbee', 'question'], ['update:u-B', 'david', 'question']]);
});

test('only an open question counts: not a report, a link, or an answered one', () => {
  assert.equal(n.openQuestions([ask('a', 'Shipped it.')]).length, 0);
  assert.equal(n.openQuestions([ask('a', 'See https://x.test/?a=1')]).length, 0);
  const persisted = ask('a', 'Ship it?', { acknowledged_at: '2026-12-15T10:00:00Z' });
  assert.equal(n.openQuestions([persisted]).length, 1, 'WorkerBee write receipt is not David opening the question');
  assert.equal(unread(first(page([card('A')])), page([card('A', { notes: [persisted] })]))[0].key, 'a');
  assert.equal(n.openQuestions([ask('a'), { id: 'd', author: 'david', body: 'Blue', created_at: '2026-12-15T11:00:00Z' }]).length, 0);
  assert.equal(n.openQuestions([{ id: 'd', author: 'david', body: 'Why?', created_at: '2026-12-15T09:00:00Z' }, ask('a')]).length, 1);
  assert.equal(n.openQuestions(undefined).length, 0);
});

test('a new card and a changed review request light up; daily audit noise does not', () => {
  const saved = first(page([card('A')]));
  assert.deepEqual(unread(saved, page([card('A'), card('B')])).map(e => [e.key, e.reason]), [['B', 'new']]);
  assert.equal(unread(saved, page([card('A', { needs_from_david: 'Pick a cover' })]))[0].reason, 'changed');
  assert.equal(unread(saved, page([card('A', { mockup_url: '/assets/x.png' })]))[0].reason, 'changed');
  const audited = card('A', { last_moved_at: '2026-12-16T00:00:00Z', urgency: 9, priority: 1 });
  audited.body = 'Rewritten overnight';
  assert.deepEqual(unread(saved, page([audited])), []);
});

test('execution-queue rows and finished cards never light up', () => {
  const saved = first(page([card('A')]));
  assert.deepEqual(unread(saved, page([card('A'), card('Q', { source: 'execution-queue' }), card('D', { roadmap_status: 'completed' }), card('E', { status: 'completed' })])), []);
});

test('opening one card clears that card only', () => {
  const before = page([card('A'), card('B')]);
  const after = page([card('A', { notes: [ask('q1')] }), card('B', { notes: [ask('q2')] })]);
  const saved = first(before);
  const lit = unread(saved, after);
  const next = n.markSeen(saved, lit.filter(e => e.target === 'update:u-A'));
  assert.deepEqual(unread(next, after).map(e => e.target), ['update:u-B']);
  const again = page([card('A', { notes: [ask('q1'), ask('q9')] }), card('B')]);
  assert.deepEqual(unread(next, again).map(e => e.key), ['q9'], 'a later question on a cleared card lights it again');
});

test('a list that failed to load sets no baseline and changes nothing', () => {
  const failed = n.reconcile(n.emptyState(), n.collect({ tasks: [] }));
  assert.deepEqual(failed.state.baseline, { question: false, item: false });
  assert.deepEqual(unread(failed.state, page([card('A', { notes: [ask('q1')] })])), []);
});

test('remembered per viewer, and corrupt or blocked storage is a first load, not a crash', () => {
  const storage = memory();
  n.save(storage, 'david', first(page([card('A')])));
  assert.equal(n.load(storage, 'david').baseline.item, true);
  assert.equal(n.load(storage, 'someone-else').baseline.item, false);
  assert.ok(storage.keys().every(k => k.startsWith(n.PREFIX)));
  assert.deepEqual(n.parseState('{broken'), n.emptyState());
  const blocked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  assert.deepEqual(n.load(blocked, 'x'), n.emptyState());
  assert.doesNotThrow(() => n.save(blocked, 'x', n.emptyState()));
});

test('the Dashboard line counts questions and cards in plain words', () => {
  const entry = (kind, target) => ({ kind, target });
  assert.equal(n.summaryText([entry('question', 'a')]), '1 new question');
  assert.equal(n.summaryText([entry('question', 'a'), entry('question', 'b'), entry('item', 'a')]), '2 new questions and 1 new or changed item');
  assert.equal(n.summaryText([]), '');
});

test('both pages load the styles, and every Board and Dashboard render repaints the dots', () => {
  for (const file of ['dashboard.html', 'todo.html']) assert.match(read(file), /\/css\/workerbee-notifications\.css/);
  assert.match(read('dashboard.html'), /id="wb-new-summary" href="\/todo" hidden/);
  const page = read('js/workerbee.js');
  assert.match(page, /import \{ createNotifier \} from '\/js\/workerbee-notifications\.js\?v=[^']+'/);
  assert.equal(page.split('notifier.refresh();').length - 1, 3);
  assert.match(page, /entry\.dataset\.noteId = note\.id/);
});
