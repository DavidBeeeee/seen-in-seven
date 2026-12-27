import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
assert.equal(JSON.parse(read('workerbee.webmanifest')).start_url, '/todo');
const todo = read('todo.html');
assert.match(todo, /<button[^>]+id="refresh-todo"[^>]+type="button">Refresh<\/button>/);
assert.match(todo, /workerbee\.js\?v=todo-refresh-1/);
const source = read('js/workerbee.js');
assert.match(source, /if \(readOptions\.fresh\) options\.cache = 'no-store'/);
const start = source.indexOf('async function replaceFromServer');
const end = source.indexOf('\nfunction metricSnapshots', start);
let calls = 0;
let renders = 0;
const notices = [];
let respond;
let fail;
const api = (action, payload, options) => {
  assert.equal(action, undefined);
  assert.equal(payload, undefined);
  assert.equal(options.fresh, true);
  assert.ok(options.signal instanceof AbortSignal);
  calls++;
  return new Promise((resolve, reject) => { respond = resolve; fail = reject; });
};
assert.match(source, /const next = await readState\(readOptions\);/);
const harness = new Function('api', 'renderTodo', 'showToast', `
let session = { user: { id: 'owner' } }, surface = 'todo', state = { rows: ['old'] };
// The page-scoped read has its own checks; this one covers the button and the swap.
const readState = options => api(undefined, undefined, options);
${source.slice(start, end)}
return { refreshTodo, snapshot: () => state, signOut: () => { session = null; } };`)(api, () => renders++, (...args) => notices.push(args));
const button = { disabled: false, textContent: 'Refresh' };
const first = harness.refreshTodo(button);
await harness.refreshTodo(button);
assert.equal(calls, 1);
assert.equal(button.disabled, true);
assert.deepEqual(harness.snapshot().rows, ['old']);
respond({ rows: ['fresh'] });
await first;
assert.equal(renders, 1);
assert.deepEqual(harness.snapshot().rows, ['fresh']);
assert.equal(button.textContent, 'Refresh');
const second = harness.refreshTodo(button);
fail(new Error('offline'));
await second;
assert.equal(renders, 1);
assert.deepEqual(harness.snapshot().rows, ['fresh']);
assert.equal(notices.at(-1)[1], true);
assert.equal(button.disabled, false);
const third = harness.refreshTodo(button);
harness.signOut();
respond({ rows: ['must not render'] });
await third;
assert.equal(renders, 1);
console.log('Todo refresh: installed route, duplicate-tap guard, fresh read, preserved state on failure and sign-out.');
