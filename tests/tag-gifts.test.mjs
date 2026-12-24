import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
process.env.SYSTEME_WEBHOOK_SECRET = 'test-secret';
const { default: handler } = await import('../api/systeme-webhook.js');

async function send(payload, { event = 'CONTACT_TAG_ADDED', sign = true, answer = { ok: true, grant_state: 'granted', duplicate: false }, httpOk = true } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ name: url.split('/').pop(), body: JSON.parse(init.body) }); return { ok: httpOk, text: async () => JSON.stringify(httpOk ? answer : { message: 'down' }) }; };
  const raw = JSON.stringify(payload);
  const req = Object.assign(Readable.from([Buffer.from(raw)]), { method: 'POST', url: '/api/systeme-webhook', headers: {
    'x-webhook-event': event, 'x-webhook-message-id': 'm1', 'x-webhook-signature': sign ? createHmac('sha256', 'test-secret').update(raw).digest('hex') : 'bad' } });
  const res = { setHeader() {}, end(t) { this.body = JSON.parse(t); } };
  const log = console.error; console.error = () => {};
  await handler(req, res); console.error = log;
  return { status: res.statusCode, body: res.body, calls };
}
const contact = { id: 1, email: 'New@Person.co', fields: [] };

test('the GOATED tag gifts the book, in either payload shape', async () => {
  for (const p of [{ tag: { name: 'GOATEDInterest' }, contact }, { type: 'contact.tag.added', data: { tag: { name: 'GOATEDInterest' }, contact } }]) {
    const r = await send(p);
    assert.equal(r.status, 200);
    assert.deepEqual(r.calls, [{ name: 'receive_book_gift', body: { p_secret: 'test-secret', p_source_key: 'goated_optin', p_event_id: 'm1', p_email: 'new@person.co' } }]);
  }
});
test('every other tag is accepted and does nothing', async () => {
  for (const name of ['777Interest', 'GOATEDJoined', 'constructor', '']) {
    const r = await send({ tag: { name }, contact });
    assert.deepEqual([r.status, r.calls.length], [200, 0]);
  }
});
test('an unsigned event gives nothing', async () => {
  const r = await send({ tag: { name: 'GOATEDInterest' }, contact }, { sign: false });
  assert.deepEqual([r.status, r.calls.length], [401, 0]);
});
test('a database outage or missing source fails, so Systeme retries', async () => {
  const p = { tag: { name: 'GOATEDInterest' }, contact };
  assert.equal((await send(p, { httpOk: false })).status, 500);
  assert.equal((await send(p, { answer: { ok: false, error: 'unknown_source' } })).status, 500);
  assert.equal((await send(p, { answer: { ok: false, error: 'invalid_email' } })).status, 200);
});
test('sales still go to the purchase function', async () => {
  const r = await send({ pricePlan: { id: 1 } }, { event: 'SALE_NEW' });
  assert.deepEqual(r.calls.map(c => c.name), ['receive_systeme_webhook_event']);
});
