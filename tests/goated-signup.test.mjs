import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createGoatedSignupHandler, bookEmail, linkTags } from '../api/_lib/goated-signup.js';
import dispatcher from '../api/systeme-webhook.js';

const call = async (handler, { body = '{"email":" New@Person.co ","name":"liar"}', origin = 'https://content.coloradomastermind.com', method = 'POST', url } = {}) => {
  const req = Object.assign(Readable.from([Buffer.from(body)]), { method, url, headers: { origin } });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.body = JSON.parse(text); } };
  await handler(req, res);
  return res;
};
const run = async (opts, over = {}) => {
  const given = [], mailed = [], counted = [];
  const handler = createGoatedSignupHandler({ quota: async () => over.quota !== false, give: async (...a) => { given.push(a); if (over.fail) throw new Error('down'); return over.gift || { ok: true, delivery_id: 'd1', notification_status: 'pending' }; }, notify: async (...a) => { mailed.push(a); if (over.mailFails) throw new Error('mail'); }, count: async (tags) => { counted.push(tags); if (over.countFails) throw new Error('count'); } });
  return { res: await call(handler, opts), given, mailed, counted };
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
test('one email per person, and a mail problem never undoes the book', async () => {
  assert.deepEqual((await run()).mailed, [['new@person.co', 'd1']]);
  assert.deepEqual((await run({}, { gift: { ok: true, delivery_id: 'd1', notification_status: 'sent' } })).mailed, []);
  assert.deepEqual((await run({}, { gift: { ok: false } })).mailed, []);
  assert.deepEqual((await run({}, { mailFails: true })).res.body, { ok: true });
});
test('the email keeps both links and house rules', () => {
  for (const body of [bookEmail.text, bookEmail.html]) {
    assert.match(body, /vault\?book=idk-wtf-im-doing/);
    assert.match(body, /\/goatedstart/);
    assert.doesNotMatch(body, /you've (still )?got|\u2014/i);
  }
});

test('a new signup counts its link once, without the address', async () => {
  const body = JSON.stringify({ email: 'new@person.co', tags: { source: 'Mailchimp', medium: 'email', campaign: 'goated_2027_q1', content: 'welcome_05' } });
  const gift = { ok: true, delivery_id: 'd1', notification_status: 'pending', duplicate: false };
  const first = await run({ body }, { gift });
  assert.deepEqual(first.counted, [{ p_utm_source: 'mailchimp', p_utm_medium: 'email', p_utm_campaign: 'goated_2027_q1', p_utm_content: 'welcome_05' }]);
  assert.deepEqual((await run({ body }, { gift: { ...gift, duplicate: true } })).counted, []);
  const down = await run({ body }, { gift, countFails: true });
  assert.deepEqual([down.res.statusCode, down.mailed.length], [200, 1]);
});
test('odd or missing tags never carry text through', () => {
  const none = { p_utm_source: 'none', p_utm_medium: 'none', p_utm_campaign: 'none', p_utm_content: 'none' };
  for (const tags of [undefined, null, 'x', [], {}]) assert.deepEqual(linkTags(tags), none);
  assert.deepEqual(linkTags({ source: 'a@b.co', medium: 'x'.repeat(41), campaign: '<b>', content: { a: 1 } }),
    { p_utm_source: 'other', p_utm_medium: 'other', p_utm_campaign: 'other', p_utm_content: 'other' });
});
