import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createCommSignupHandler } from '../api/_lib/comm-signup.js';

const run = async (over = {}, { body = '{"email":"New@Person.co","name":"liar"}', origin = 'https://www.coloradomastermind.com', method = 'POST' } = {}) => {
  const saved = [], looked = [];
  const answers = [...(over.answers || [{ status: 200, body: { result: { status: 'subscribed', merge_fields: { FNAME: 'Al' } } } }])];
  const handler = createCommSignupHandler({
    wait: 0,
    quota: async () => over.quota !== false,
    mailchimp: async input => { looked.push(input); return answers.length > 1 ? answers.shift() : answers[0]; },
    save: async (...args) => { saved.push(args); return true; }
  });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { method, headers: { origin } });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.body = JSON.parse(text); } };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers: res.headers, saved, looked };
};

test('a subscribed member gets a profile, named from Mailchimp', async () => {
  const r = await run();
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  assert.deepEqual(r.saved, [['new@person.co', 'Al']]);
  assert.equal(r.headers['Access-Control-Allow-Origin'], 'https://www.coloradomastermind.com');
  assert.equal(r.looked[0].method, undefined);
});
test('an address Mailchimp does not hold gets nothing', async () => {
  for (const answers of [[{ status: 404 }], [{ status: 503 }], [{ status: 200, body: { result: { status: 'unsubscribed' } } }]]) {
    const r = await run({ answers });
    assert.deepEqual([r.body, r.saved], [{ ok: false }, []]);
  }
});
test('a member who shows up a moment late still gets in', async () => {
  const r = await run({ answers: [{ status: 404 }, { status: 200, body: { result: { status: 'subscribed' } } }] });
  assert.deepEqual([r.body, r.saved], [{ ok: true }, [['new@person.co', null]]]);
});
test('other sites, methods, bad bodies and floods are refused before any lookup', async () => {
  for (const [over, opts, status] of [[{}, { origin: 'https://evil.co' }, 403], [{}, { method: 'GET' }, 405], [{}, { body: 'x' }, 400], [{}, { body: '{"email":"nope"}' }, 400], [{}, { body: '"' + 'a'.repeat(3000) + '"' }, 400], [{ quota: false }, {}, 429]]) {
    const r = await run(over, opts);
    assert.deepEqual([r.status, r.saved.length, r.looked.length], [status, 0, 0]);
  }
});
