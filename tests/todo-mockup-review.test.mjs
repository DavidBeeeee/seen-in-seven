// WBR-533. Accept, Reject and Accept with notes for mockups waiting on David,
// inside /todo. These drive the real code in js/workerbee.js (sliced out the
// same way scripts/check-todo-refresh.mjs does, because that file boots
// Supabase on import) against a small fake DOM, and check what reaches the
// existing note route and what the card shows afterwards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isClosedWork, isHeldWork } from '../js/open-work.mjs';

const source = fs.readFileSync(new URL('../js/workerbee.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../todo.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../css/workerbee.css', import.meta.url), 'utf8');

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `could not find ${startMarker}`);
  return source.slice(start, end);
}
const reviewSource = slice('// WBR-533 mockup review: start', '// WBR-533 mockup review: end');
const boardRowSource = slice('function boardRow(item) {', '// WBR-533 mockup review: start');

class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this._text = '';
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.focused = false;
    const node = this;
    this.classList = {
      add: (...names) => { node.className = [...new Set(node.className.split(' ').filter(Boolean).concat(names))].join(' '); },
      contains: name => node.className.split(' ').includes(name),
      toggle: name => { node.classList.contains(name) ? node.className = node.className.split(' ').filter(n => n !== name).join(' ') : node.classList.add(name); }
    };
  }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  append(...nodes) { for (const n of nodes) this.children.push(typeof n === 'string' ? Object.assign(new FakeNode('#text'), { _text: n }) : n); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  async fire(type, event = {}) {
    const results = (this.listeners[type] || []).map(fn => fn({ preventDefault() {}, target: this, ...event }));
    await Promise.all(results);
    await new Promise(resolve => setImmediate(resolve));
  }
  focus() { this.focused = true; }
  requestSubmit() { return this.fire('submit'); }
  all(predicate) { const out = []; const walk = n => { for (const c of n.children) { if (predicate(c)) out.push(c); walk(c); } }; walk(this); return out; }
  find(predicate) { return this.all(predicate)[0]; }
}
const stripRoot = new FakeNode('section');
const fakeDocument = { createElement: tag => new FakeNode(tag), getElementById: id => (id === 'mockup-strip' ? stripRoot : null) };
const byClass = name => node => node.className.split(' ').includes(name);
const byAction = action => node => node.dataset.mockupAction === action;

function harness({ failWith } = {}) {
  const calls = [];
  const toasts = [];
  let renders = 0;
  const api = async (action, payload) => {
    calls.push({ action, payload });
    if (failWith) throw new Error(failWith);
    if (action === 'create_item_note') return { id: `note-${calls.length}`, author: 'david', body: payload.body, created_at: `2026-12-13T18:0${calls.length}:00Z`, acknowledged_at: null };
    if (action === 'update_update') return { id: payload.id, status: payload.status };
    throw new Error(`unexpected action ${action}`);
  };
  const state = { updates: [] };
  const deps = {
    document: fakeDocument, api, state,
    renderTodo: () => { renders++; },
    showToast: (message, error = false) => toasts.push({ message, error }),
    isClosedWork, isHeldWork,
    formatDateTime: value => `at ${value}`,
    isStanding: item => item.status === 'standing',
    isDeadBoardItem: item => isClosedWork(item),
    isNext: () => true, isLongTerm: () => false, priorityOf: () => 2,
    writeBodyText: (node, text) => { node.textContent = text; },
    firstUrl: () => null, anchor: () => new FakeNode('a'),
    itemThread: (item, target) => { const n = new FakeNode('div'); n.className = 'task-thread'; n.dataset.target = JSON.stringify(target); return n; }
  };
  const names = Object.keys(deps);
  const exported = new Function(...names, `${reviewSource}\n${boardRowSource}\nreturn { isMockupReview, mockupVerdictNote, mockupDecision, mockupReviewBlock, renderMockupStrip, boardRow };`)(...names.map(n => deps[n]));
  return { ...exported, calls, toasts, state, renders: () => renders };
}

const mockupCard = (extra = {}) => ({
  id: 'upd-1', title: 'Approve the 3D cover mockup for 5E Framework', body: 'The existing cover turned into a 3D version of itself.', status: 'active',
  metadata: { owner: 'david', review_kind: 'cover-mockup', mockup_url: '/assets/covers/proposals/5e-framework.png', needs_from_david: 'Accept or reject the mockup' },
  notes: [], ...extra
});

test('Accept submits an approval note through the existing note route and the card shows it accepted', async () => {
  const h = harness();
  const item = mockupCard();
  const block = h.mockupReviewBlock(item, { update_id: item.id });
  assert.equal(block.find(byClass('mockup-review-status')).textContent, 'No answer yet');
  assert.equal(block.find(byClass('mockup-review-image')).href, '/assets/covers/proposals/5e-framework.png');
  await block.find(byAction('accepted')).fire('click');
  assert.deepEqual(h.calls, [{ action: 'create_item_note', payload: { update_id: 'upd-1', body: '[mockup: accepted] Approved as shown.' } }]);
  assert.equal(item.notes.length, 1);
  const status = block.find(byClass('mockup-review-status'));
  assert.equal(status.dataset.verdict, 'accepted');
  assert.match(status.textContent, /^Accepted · at 2026-12-13T18:01:00Z$/);
  assert.equal(h.mockupDecision(item).verdict, 'accepted');
  assert.equal(h.renders(), 1);
  assert.deepEqual(h.toasts.at(-1), { message: 'Accepted. The next run picks it up.', error: false });
  assert.ok(!h.calls.some(call => call.action === 'update_update'), 'accepting never closes the card by itself');
  assert.equal(block.find(byAction('accepted')).textContent, 'Accept again');
});

test('Reject requires a reason, records it as a rejection note, and leaves the card open', async () => {
  const h = harness();
  const item = mockupCard();
  const block = h.mockupReviewBlock(item, { update_id: item.id });
  await block.find(byAction('rejected')).fire('click');
  const form = block.find(node => node.dataset.mockupForm === 'rejected');
  assert.ok(form, 'Reject opens a reason box rather than rejecting on one tap');
  const box = form.find(byClass('task-note-box'));
  assert.equal(box.required, true);
  box.value = '   ';
  await form.fire('submit');
  assert.equal(h.calls.length, 0, 'an empty reason is not sent');
  assert.deepEqual(h.toasts.at(-1), { message: 'Say why it is rejected.', error: true });
  assert.equal(box.focused, true);
  box.value = 'Keep the original art, just make it 3D. This is a new design.';
  await box.fire('input');
  await form.fire('submit');
  assert.deepEqual(h.calls, [{ action: 'create_item_note', payload: { update_id: 'upd-1', body: '[mockup: rejected] Keep the original art, just make it 3D. This is a new design.' } }]);
  assert.equal(item.status, 'active');
  assert.ok(!h.calls.some(call => call.action === 'update_update'));
  assert.equal(block.find(byClass('mockup-review-status')).dataset.verdict, 'rejected');
  assert.equal(block.find(byClass('mockup-review-said')).textContent, 'You said: Keep the original art, just make it 3D. This is a new design.');
  assert.equal(block.find(node => node.dataset.mockupForm), undefined, 'the reason box closes after saving');
  assert.equal(h.isMockupReview(item), true, 'a rejected mockup is still waiting, so the controls stay');
});

test('Accept with notes opens an inline box, refuses empty notes, submits, and confirms', async () => {
  const h = harness();
  const item = mockupCard();
  const block = h.mockupReviewBlock(item, { update_id: item.id });
  assert.equal(block.find(node => node.dataset.mockupForm), undefined);
  await block.find(byAction('notes')).fire('click');
  assert.equal(block.find(byAction('notes')).getAttribute('aria-pressed'), 'true');
  const form = block.find(node => node.dataset.mockupForm === 'notes');
  const box = form.find(byClass('task-note-box'));
  await form.fire('submit');
  assert.equal(h.calls.length, 0);
  assert.deepEqual(h.toasts.at(-1), { message: 'Write the notes first.', error: true });
  box.value = 'Love it. Warm the gold a touch.';
  await form.fire('submit');
  assert.deepEqual(h.calls, [{ action: 'create_item_note', payload: { update_id: 'upd-1', body: '[mockup: accepted with notes] Love it. Warm the gold a touch.' } }]);
  assert.deepEqual(h.toasts.at(-1), { message: 'Accepted with your notes. The next run reads them first.', error: false });
  assert.equal(block.find(byClass('mockup-review-status')).dataset.verdict, 'notes');
  assert.match(block.find(byClass('mockup-review-said')).textContent, /Warm the gold/);
});

test('a failed save keeps the draft and says so, instead of pretending', async () => {
  const h = harness({ failWith: 'WorkerBee could not save that change.' });
  const item = mockupCard();
  const block = h.mockupReviewBlock(item, { update_id: item.id });
  await block.find(byAction('notes')).fire('click');
  const box = block.find(byClass('task-note-box'));
  box.value = 'Tighter crop';
  await box.fire('input');
  await block.find(node => node.dataset.mockupForm === 'notes').fire('submit');
  assert.equal(item.notes.length, 0);
  assert.deepEqual(h.toasts.at(-1), { message: 'WorkerBee could not save that change.', error: true });
  assert.equal(block.find(byClass('mockup-review-status')).dataset.verdict, 'pending');
  assert.equal(block.find(byClass('task-note-box')).value, 'Tighter crop');
});

test('only open mockup cards waiting on David get the controls; other Todo cards and their actions are unchanged', async () => {
  const h = harness();
  assert.equal(h.isMockupReview(mockupCard()), true);
  assert.equal(h.isMockupReview({ title: 'New VIP thumbnail mockups', status: 'active', metadata: { needs_from_david: 'Pick one' } }), true);
  assert.equal(h.isMockupReview({ title: 'okay, we need like an accept or reject thing when you are waiting on these mockups', status: 'active', metadata: { owner: 'workerbee' } }), false, 'the WBR-533 request itself is not a mockup to approve');
  assert.equal(h.isMockupReview(mockupCard({ status: 'completed' })), false);
  assert.equal(h.isMockupReview({ title: 'Send Scott the email cleanup', status: 'active', metadata: { needs_from_david: 'Opt-out list' } }), false);
  assert.equal(h.isMockupReview(null), false);

  const plain = { id: 'upd-2', title: 'Send Scott the email cleanup', body: 'Honor opt-outs.', status: 'active', metadata: { owner: 'david', roadmap_item_id: 'WBR-100' }, notes: [] };
  h.state.updates = [plain];
  const row = h.boardRow(plain);
  assert.equal(row.find(byClass('mockup-review')), undefined);
  assert.equal(row.classList.contains('queue-task-mockup'), false);
  assert.equal(row.find(byClass('task-thread')).dataset.target, JSON.stringify({ update_id: 'upd-2' }), 'the note thread is still attached');
  assert.equal(row.find(byClass('queue-task-ref')).textContent, 'WBR-100');
  await row.find(byClass('queue-task-done')).fire('click');
  assert.deepEqual(h.calls, [{ action: 'update_update', payload: { id: 'upd-2', status: 'completed' } }]);
  assert.equal(h.state.updates[0].status, 'completed');

  const mockRow = h.boardRow(mockupCard());
  assert.equal(mockRow.classList.contains('queue-task-mockup'), true);
  const kids = mockRow.children.map(child => child.className);
  assert.ok(kids.indexOf('mockup-review') >= 0 && kids.indexOf('mockup-review') < kids.indexOf('task-thread'), 'controls sit above the note thread they write to');
});

test('the page loads the new code and styles without breaking the existing refresh check', () => {
  assert.match(html, /workerbee\.js\?v=todo-refresh-1&amp;r=mockup-strip-2&amp;n=notification-dots-2/);
  assert.match(html, /workerbee\.css\?v=todo-mockup-strip-1/);
  for (const selector of ['.mockup-review {', '.mockup-review-actions', '.mockup-review-status[data-verdict="rejected"]', '.queue-task-mockup']) assert.ok(css.includes(selector), selector);
  assert.ok(!/admin|proposals\/\*/.test(reviewSource.replace(/\/admin keeps|\/assets\/covers\/proposals/g, '')), 'the /todo controls do not reach into /admin');
});

const verdictNote = (body, extra = {}) => ({ id: 'n1', author: 'david', body, created_at: '2026-12-20T18:00:00Z', ...extra });

test('an undecided mockup shows in the top strip with its picture, its ask and working answers', async () => {
  const h = harness();
  const item = mockupCard({ metadata: { ...mockupCard().metadata, roadmap_item_id: 'WBR-499' } });
  const plain = { id: 'upd-2', title: 'Send Scott the email cleanup', status: 'active', metadata: { needs_from_david: 'Opt-out list' }, notes: [] };
  h.renderMockupStrip([plain, item]);
  assert.equal(stripRoot.hidden, false);
  assert.equal(stripRoot.children[0].textContent, 'Mockups waiting for your yes');
  assert.equal(stripRoot.all(byClass('mockup-strip-item')).length, 1, 'only the mockup is listed');
  assert.match(stripRoot.textContent, /WBR-499 · Approve the 3D cover mockup/);
  assert.equal(stripRoot.find(byClass('mockup-strip-ask')).textContent, 'Accept or reject the mockup');
  assert.equal(stripRoot.find(byClass('mockup-review-image')).href, '/assets/covers/proposals/5e-framework.png');
  for (const action of ['accepted', 'rejected', 'notes']) assert.ok(stripRoot.find(byAction(action)), action);
  assert.equal(stripRoot.all(node => node.tagName === 'DETAILS').length, 0, 'nothing in the strip is collapsed');
  assert.ok(h.boardRow(item).find(byClass('mockup-review')), 'the quadrant card keeps its own controls');

  await stripRoot.find(byAction('accepted')).fire('click');
  assert.deepEqual(h.calls, [{ action: 'create_item_note', payload: { update_id: 'upd-1', body: '[mockup: accepted] Approved as shown.' } }]);
  h.renderMockupStrip([plain, item]);
  assert.equal(stripRoot.hidden, true, 'answering it takes it off the strip');
});

test('a decided or closed mockup leaves the top strip; a WorkerBee note is not an answer', () => {
  const h = harness();
  for (const body of ['[mockup: accepted] Approved as shown.', '[mockup: rejected] Wrong art.', '[mockup: accepted with notes] Warmer gold.']) {
    h.renderMockupStrip([mockupCard({ notes: [verdictNote(body)] })]);
    assert.equal(stripRoot.hidden, true, body);
    assert.equal(stripRoot.children.length, 0, body);
  }
  h.renderMockupStrip([mockupCard({ status: 'completed' })]);
  assert.equal(stripRoot.hidden, true, 'closed');
  h.renderMockupStrip([mockupCard({ notes: [verdictNote('[mockup: accepted] quoted', { author: 'workerbee' }), verdictNote('Which book is this?')] })]);
  assert.equal(stripRoot.hidden, false, 'only David answering with a verdict decides it');
});

// WBR-554. The card stays open while the picture on it changes.
const revisedCard = (stamp, notes = []) => mockupCard({ metadata: { ...mockupCard().metadata, mockup_updated_at: stamp }, notes });

test('a verdict on an older mockup does not answer the new one: the card is back in the strip with fresh controls', async () => {
  const h = harness();
  for (const body of ['[mockup: accepted] Approved as shown.', '[mockup: rejected] Wrong art.', '[mockup: accepted with notes] Warmer gold.']) {
    const item = revisedCard('2026-12-20T18:00:01Z', [verdictNote(body)]);
    assert.equal(h.mockupDecision(item), null, body);
    h.renderMockupStrip([item]);
    assert.equal(stripRoot.hidden, false, body);
    const entry = stripRoot.find(byClass('mockup-strip-item'));
    assert.equal(entry.dataset.mockupUpdatedAt, '2026-12-20T18:00:01Z');
    assert.equal(entry.find(byClass('mockup-review-status')).dataset.verdict, 'pending');
    assert.equal(entry.find(byAction('accepted')).textContent, 'Accept', 'not "Accept again"');
    for (const action of ['rejected', 'notes']) assert.ok(entry.find(byAction(action)), action);
    assert.equal(entry.find(byClass('mockup-review-said')), undefined, 'the old words are not shown as the answer');
  }

  const item = revisedCard('2026-12-13T17:00:00Z', [verdictNote('[mockup: accepted] Approved as shown.', { created_at: '2026-12-12T09:00:00Z' })]);
  h.renderMockupStrip([item]);
  assert.equal(stripRoot.hidden, false);
  await stripRoot.find(byAction('accepted')).fire('click');
  h.renderMockupStrip([item]);
  assert.equal(stripRoot.hidden, true, 'answering the new mockup takes it off again');
  assert.equal(item.notes.length, 2, 'the earlier answer stays in the thread');
});

test('a verdict at or after the mockup update decides it, compared as moments rather than as text', () => {
  const h = harness();
  const accepted = at => verdictNote('[mockup: accepted] Approved as shown.', { created_at: at });
  for (const [stamp, at, decided] of [
    ['2026-12-20T18:00:00Z', '2026-12-20T18:00:00Z', true],
    ['2026-12-20T18:00:00Z', '2026-12-20T18:00:00.468103+00:00', true],
    ['2026-12-20T18:00:00Z', '2026-12-21T09:00:00Z', true],
    ['2026-12-20T20:00:00-05:00', '2026-12-20T23:00:00Z', false],
    ['2026-12-20T20:00:00+05:00', '2026-12-20T16:00:00Z', true],
    ['2026-12-20T18:00:00Z', undefined, false]
  ]) {
    h.renderMockupStrip([revisedCard(stamp, [accepted(at)])]);
    assert.equal(stripRoot.hidden, decided, `${stamp} answered ${at}`);
  }
  const both = revisedCard('2026-12-20T19:00:00Z', [accepted('2026-12-20T18:00:00Z'), verdictNote('[mockup: rejected] Too dark.', { created_at: '2026-12-20T20:00:00Z' })]);
  assert.equal(h.mockupDecision(both).verdict, 'rejected');
});

test('a missing or unreadable update time keeps the old rule: the latest verdict stands', () => {
  const h = harness();
  const notes = [verdictNote('[mockup: accepted] Approved as shown.', { created_at: '2026-12-20T20:00:00Z' }), verdictNote('[mockup: rejected] Wrong art.', { created_at: '2026-12-20T18:00:00Z' })];
  for (const stamp of [undefined, null, '', 'not a date']) {
    const item = revisedCard(stamp, notes);
    assert.equal(h.mockupDecision(item).verdict, 'accepted', String(stamp));
    h.renderMockupStrip([item]);
    assert.equal(stripRoot.hidden, true, String(stamp));
    h.renderMockupStrip([revisedCard(stamp)]);
    assert.equal(stripRoot.hidden, false, String(stamp));
    assert.equal('mockupUpdatedAt' in stripRoot.find(byClass('mockup-strip-item')).dataset, false, 'no attribute without a real time');
  }
});

test('a note from anyone but David never answers a revised mockup, however new it is', () => {
  const h = harness();
  const late = { created_at: '2026-12-21T12:00:00Z' };
  h.renderMockupStrip([revisedCard('2026-12-20T18:00:00Z', [
    verdictNote('[mockup: accepted] Approved as shown.', { author: 'workerbee', ...late }),
    verdictNote('[mockup: accepted] Approved as shown.', { author: 'muse', ...late }),
    verdictNote('Which book is this?', late)
  ])]);
  assert.equal(stripRoot.hidden, false);
});

test('the strip sits above the capture box and the quadrants, and is cleared on the Clients tab', () => {
  const at = html.indexOf('id="mockup-strip"');
  assert.ok(at > 0 && at < html.indexOf('class="capture-strip"') && at < html.indexOf('id="todo-board"'));
  const render = slice('function renderTodo() {', '\nfunction clientPlan(');
  assert.match(render, /if \(isClients\) \{\s*renderMockupStrip\(\[\]\);/);
  assert.match(render, /renderMockupStrip\(liveBoard\.filter\(boardCardMatches\)\s*\.filter\([^\n]*=== todoOwner\)\);/);
});

test('the bundle description migration changes one word on the unpublished bundle and publishes nothing', () => {
  const sql = fs.readFileSync(new URL('../supabase_migrations/2026-12-20-dgb-course-description-document.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '').trim();
  const before = 'Three digital guides: IDKWTF I am Doing, Mastermind Action Guide, and Ultimate Goal Setting Workbook.';
  const [set, where] = sql.split(/\nwhere /);
  assert.equal(sql.split(';').filter(part => part.trim()).length, 1, 'one statement');
  assert.match(set, /^update public\.solution_vault_courses\nset description = /);
  assert.ok(set.includes(`'${before.replace('Action Guide', 'Action Document')}'`));
  assert.doesNotMatch(set, /status/);
  assert.match(where, /slug = 'digital-guide-bundle'\s+and status = 'unpublished'\s+and description = '/);
  assert.ok(where.includes(`'${before}'`));
  assert.doesNotMatch(sql, /'published'|delete|insert|drop/i);
});
