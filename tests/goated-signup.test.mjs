import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createGoatedSignupHandler } from '../api/_lib/goated-signup.js';
import dispatcher from '../api/systeme-webhook.js';

const call = async (handler, { body = '{"email":" New@Person.co ","name":"liar"}', origin = 'https://content.coloradomastermind.com', method = 'POST', url } = {}) => {
  const req = Object.assign(Readable.from([Buffer.from(body)]), { method, url, headers: { origin } });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.body = JSON.parse(text); } };
  await handler(req, res);
  return res;
};
const run = async (opts, over = {}) => {
  const given = [];
  const handler = createGoatedSignupHandler({ quota: async () => over.quota !== false, give: async (...a) => { given.push(a); if (over.fail) throw new Error('down'); return true; } });
  return { res: await call(handler, opts), given };
};

test('a signup gets the book, with the same event id every time', async () => {
  const a = await run(), b = await run();
  assert.deepEqual([a.res.statusCode, a.res.body], [200, { ok: true }]);
  assert.equal(a.given[0][0], 'new@person.co');
  assert.match(a.given[0][1], /^page:[0-9a-f]{64}$/);
  assert.deepEqual(a.given, b.given);
  assert.equal(a.res.headers['Access-Control-Allow-Origin'], 'https://content.coloradomastermind.com');
});
test('other sites, methods, bad bodies and floods give nothing', async () => {
  for (const [opts, over, status] of [[{ origin: 'https://evil.co' }, {}, 403], [{ method: 'GET' }, {}, 405], [{ body: 'x' }, {}, 400], [{ body: '{"email":"nope"}' }, {}, 400], [{ body: '"' + 'a'.repeat(3000) + '"' }, {}, 400], [{}, { quota: false }, 429]]) {
    const r = await run(opts, over);
    assert.deepEqual([r.res.statusCode, r.given.length], [status, 0]);
  }
});
test('a database failure says no without details', async () => {
  const r = await run({}, { fail: true });
  assert.deepEqual([r.res.statusCode, r.res.body], [500, { ok: false }]);
});
test('the dispatcher routes it, and still refuses unsigned Systeme events', async () => {
  const routed = await call(dispatcher, { url: '/api/goated-signup', origin: 'https://evil.co' });
  assert.deepEqual([routed.statusCode, routed.body], [403, { ok: false }]);
});
