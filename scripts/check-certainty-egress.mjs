import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  EGRESS_RESPONSE_EVENT,
  EGRESS_UNMETERED_MARGIN,
  REPORTED_EVENT_MAX_BYTES,
  EGRESS_WARNING_EVENT,
  MONTHLY_EGRESS_BUDGET_BYTES,
  assertWithinWarningBudget,
  checkAndWarnEgress,
  createReadCache,
  summarizeEgress,
  warningsDue,
  EGRESS_HARD_BRAKE_PERCENT,
  EGRESS_HARD_BRAKE_CODE,
  evaluateHardBrake,
  createCycleEvaluator,
  hardBrakeBody,
  recordBrakeTripOnce,
  EGRESS_BRAKE_TRIPPED_EVENT,
  EGRESS_SECRET_READ_ROUTE,
  EGRESS_RECORD_TIMEOUT_MS,
  shouldRecordSecretRead
} from '../api/_lib/egress-budget.js';

const browserContext = { module: { exports: {} } };
vm.createContext(browserContext);
vm.runInContext(readFileSync(new URL('../js/certainty-egress.js', import.meta.url), 'utf8'), browserContext);
const browser = browserContext.module.exports;
const NOW = new Date('2026-11-01T18:00:00.000Z');
// The counted bytes that put the margin-adjusted estimate at this percent.
const countedFor = (percent) => MONTHLY_EGRESS_BUDGET_BYTES * percent / 100 / (1 + EGRESS_UNMETERED_MARGIN);
const results = [];

function pass(name, detail) {
  results.push({ name, result: 'pass', detail });
  console.log('PASS', name, detail);
}

function response(body, status = 200) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return raw; },
    async json() { return JSON.parse(raw); }
  };
}

async function warningFixture(threshold) {
  const rows = [{
    event_type: EGRESS_RESPONSE_EVENT,
    created_at: NOW.toISOString(),
    detail: { route: 'storysculpt', reader: 'recent_finished', bytes: Math.ceil(countedFor(threshold)) }
  }, ...[60, 80, 95].filter(value => value < threshold).map(value => ({
    event_type: EGRESS_WARNING_EVENT,
    created_at: NOW.toISOString(),
    detail: { period: '2026-10', threshold: value }
  }))];
  const sent = [];
  const receipts = [];
  const fetchFn = async (url, init = {}) => {
    if (String(url).includes('/rest/v1/logs?')) return response(rows);
    if (String(url).endsWith('/rest/v1/logs') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (body.event_type === EGRESS_WARNING_EVENT) receipts.push(body);
      rows.push({ ...body, created_at: NOW.toISOString() });
      return response('', 201);
    }
    throw new Error('Unexpected fixture fetch: ' + url);
  };
  const input = {
    fetchFn,
    supabaseUrl: 'https://fixture.supabase.co',
    serviceKey: 'fixture-service-key',
    to: 'david@example.com',
    now: NOW,
    send: async (message) => { sent.push(message); return 'resend-fixture-' + threshold; }
  };
  const first = await checkAndWarnEgress(input);
  const second = await checkAndWarnEgress(input);
  assert.deepEqual(first.sent, [threshold]);
  assert.deepEqual(second.sent, []);
  assert.equal(sent.length, 1);
  assert.equal(receipts.length, 1);
  // Nov 1 sits in the cycle that began Oct 27 (WBR-444 billing-cycle period).
  assert.equal(sent[0].idempotencyKey, `studio-egress-2026-10-${threshold}`);
  assert.match(sent[0].text, /5 GiB monthly budget/);
  pass(`${threshold}% warning`, 'one Resend send and one log receipt; repeat sends zero');
}

for (const threshold of [60, 80, 95]) await warningFixture(threshold);

// WBR-444: the quota resets on the 27th. Late-November and December bytes are
// one period; the 27th starts a fresh one.
{
  const row = (iso, bytes) => ({ event_type: EGRESS_RESPONSE_EVENT, created_at: iso, detail: { route: 'workerbee-api', bytes } });
  const rows = [row('2026-11-28T12:00:00Z', 100), row('2026-12-01T12:00:00Z', 10), row('2026-12-26T23:59:00Z', 1), row('2026-12-27T00:00:00Z', 1000)];
  const dec23 = summarizeEgress(rows, new Date('2026-12-23T23:00:00Z'));
  assert.equal(dec23.monthlyBytes, 111, 'Nov 28 to Dec 26 counts as one cycle across the calendar month');
  assert.equal(dec23.period, '2026-11');
  const dec27 = summarizeEgress(rows, new Date('2026-12-27T06:00:00Z'));
  assert.equal(dec27.monthlyBytes, 1000, 'the 27th starts a fresh cycle');
  assert.equal(dec27.period, '2026-12');
  pass('billing-cycle period', 'Nov 28 + Dec 1 + Dec 26 one cycle; Dec 27 new cycle');
}

// WBR-444, 2026-12-23: the live quota ran out with zero warnings because
// PostgREST returns at most 1,000 rows however large `limit` is. A server that
// enforces that cap must still produce the 95% warning from 3,500 small rows.
{
  const ledger = Array.from({ length: 3500 }, () => ({
    event_type: EGRESS_RESPONSE_EVENT,
    created_at: NOW.toISOString(),
    detail: { route: 'workerbee-api', bytes: countedFor(96) / 3500 }
  }));
  const receipts = [];
  const sent = [];
  let pages = 0;
  const capped = async (url, init = {}) => {
    if (init.method === 'POST') { receipts.push(String(url)); return response('', 201); }
    pages += 1;
    const range = String((init.headers || {}).Range || '0-999').split('-').map(Number);
    const end = Math.min(range[1], range[0] + 999);
    return response(ledger.slice(range[0], end + 1));
  };
  const result = await checkAndWarnEgress({
    fetchFn: capped, supabaseUrl: 'https://fixture.supabase.co', serviceKey: 'fixture', to: 'ops@example.test',
    now: NOW, send: async (message) => { sent.push(message); return 'resend-capped'; }
  });
  assert.equal(pages, 4, 'reads every 1,000-row page and stops on the short one');
  assert.ok(result.status.percent > 95, 'counts all 3,500 rows, not the first 1,000');
  assert.deepEqual(result.sent, [60, 80, 95]);
  const failing = await checkAndWarnEgress({
    fetchFn: async (url, init = {}) => init.method === 'POST' ? response('', 201) : response({ message: 'restricted' }, 402),
    supabaseUrl: 'https://fixture.supabase.co', serviceKey: 'fixture', to: 'ops@example.test', now: NOW, send: async () => 'x'
  });
  assert.equal(failing.ok, false);
  assert.equal(failing.error, 'ledger-read-failed');
  pass('row-capped ledger', 'four pages read under a 1,000-row cap; 60/80/95 all fire; a refused read reports failure');
}

const at80 = summarizeEgress([{
  event_type: EGRESS_RESPONSE_EVENT,
  created_at: NOW.toISOString(),
  detail: { route: 'certainty', bytes: countedFor(80) }
}], NOW);
assert.ok(Math.abs(at80.percent - 80) < 1e-9);
assert.ok(at80.monthlyBytes < MONTHLY_EGRESS_BUDGET_BYTES * 0.65, 'the margin fires the 80 percent warning at 64 percent counted');
assert.equal(assertWithinWarningBudget(at80), true);
const above80 = summarizeEgress([{
  event_type: EGRESS_RESPONSE_EVENT,
  created_at: NOW.toISOString(),
  detail: { route: 'certainty', bytes: countedFor(80.01) }
}], NOW);
assert.throws(() => assertWithinWarningBudget(above80), /above the 80% warning budget/);
pass('80% check boundary', '80.0% passes; 80.01% fails');

// WBR-458 Developer 100: the browser's direct reads reach the same warning.
const reportContext = { module: { exports: {} }, URL, TextEncoder };
vm.createContext(reportContext);
vm.runInContext(readFileSync(new URL('../js/egress-report.js', import.meta.url), 'utf8'), reportContext);
const { createMeter, readerFor } = reportContext.module.exports;
const MEMBER_HEADERS = { apikey: 'anon-key', Authorization: 'Bearer member-token' };
function browserFetch(calls) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response('x'.repeat(1000), { status: 200 });
  };
}
const unsampledCalls = [];
const unsampled = createMeter({ page: 'vault', sampleEvery: 10, random: () => 0.9, fetchImpl: browserFetch(unsampledCalls) });
await unsampled.fetch('https://fixture.supabase.co/rest/v1/scripts?select=*', { headers: MEMBER_HEADERS });
await unsampled.settle();
assert.equal(unsampled.flush(), null, 'an unsampled page reports nothing');
assert.equal(unsampledCalls.length, 1, 'an unsampled page adds no request');

const anonCalls = [];
const anon = createMeter({ page: 'home', sampleEvery: 1, fetchImpl: browserFetch(anonCalls) });
await anon.fetch('https://fixture.supabase.co/rest/v1/points_config', { headers: { apikey: 'anon-key', Authorization: 'Bearer anon-key' } });
await anon.settle();
assert.equal(anon.flush(), null, 'no member token, no event the database would only drop');

const clientCalls = [];
const meter = createMeter({ page: 'vault', sampleEvery: 10, random: () => 0.01, fetchImpl: browserFetch(clientCalls) });
const memberResponse = await meter.fetch('https://fixture.supabase.co/rest/v1/rpc/admin_get_scripts', { headers: new Headers(MEMBER_HEADERS) });
assert.equal((await memberResponse.text()).length, 1000, 'the page still gets its whole response');
meter.note('storage-book', 500);
await meter.settle();
await meter.flush();
assert.equal(readerFor('https://fixture.supabase.co/storage/v1/object/sign/x'), 'storage');
const reportCall = clientCalls.find((call) => call.url.endsWith('/rest/v1/rpc/record_log_event'));
const reported = JSON.parse(reportCall.init.body);
assert.equal(reported.p_event_type, EGRESS_RESPONSE_EVENT);
assert.equal(reported.p_detail.bytes, 15000, 'sampled bytes are scaled up by the sample rate');
assert.equal(reported.p_detail.reader, 'admin_get_scripts');
assert.equal(reported.p_detail.route, 'client:vault');
assert.equal(reportCall.init.keepalive, true, 'the report survives the page closing');
assert.ok(!/x{10}/.test(reportCall.init.body), 'the report carries sizes, never content');
assert.equal(meter.flush(), null, 'a second flush does not count the same bytes twice');

// The bytes the browser really reported are what move the month total.
const reportedRow = { event_type: EGRESS_RESPONSE_EVENT, created_at: NOW.toISOString(), detail: reported.p_detail };
const justUnder80 = { event_type: EGRESS_RESPONSE_EVENT, created_at: NOW.toISOString(), detail: { route: 'certainty', bytes: Math.ceil(countedFor(80)) - 15000 + 1 } };
const earlierWarning = { event_type: EGRESS_WARNING_EVENT, created_at: NOW.toISOString(), detail: { period: '2026-10', threshold: 60 } };
const beforeReport = summarizeEgress([justUnder80, earlierWarning], NOW);
assert.deepEqual(warningsDue(beforeReport), [], 'just under 80 percent nothing is due');
const clientRows = [justUnder80, earlierWarning, reportedRow];
const clientSent = [];
const clientRun = await checkAndWarnEgress({
  fetchFn: async (url) => (String(url).includes('/rest/v1/logs?') ? response(clientRows) : response('', 201)),
  supabaseUrl: 'https://fixture.supabase.co',
  serviceKey: 'fixture-service-key',
  to: 'david@example.com',
  now: NOW,
  send: async (message) => { clientSent.push(message); return 'resend-client'; }
});
assert.deepEqual(clientRun.sent, [80], 'the client-reported read trips the 80 percent warning');
assert.equal(clientRun.status.monthlyBytes - beforeReport.monthlyBytes, 15000);
assert.match(clientSent[0].text, /client:vault/, 'the warning names the client page');
assert.match(clientSent[0].text, /What to do: cut the heaviest route/, 'the warning says what to do');
pass('client-reported read', '15000 sampled bytes moved the month total and tripped the 80% warning; unsampled pages add no request');

const spoofed = summarizeEgress([{ event_type: EGRESS_RESPONSE_EVENT, created_at: NOW.toISOString(), detail: { route: 'client:vault', bytes: 1e15 } }], NOW);
assert.equal(spoofed.monthlyBytes, REPORTED_EVENT_MAX_BYTES);
pass('reported bytes are capped', 'one event cannot trip every warning by itself');


const cache = createReadCache({ ttlMs: 30000 });
let reads = 0;
const read = () => { reads += 1; return Promise.resolve({ ok: true }); };
await Promise.all([cache.getOrCreate('member-hash', read), cache.getOrCreate('member-hash', read)]);
await cache.getOrCreate('member-hash', read);
assert.equal(reads, 1);
cache.delete('member-hash');
await cache.getOrCreate('member-hash', read);
assert.equal(reads, 2);
pass('short-lived read cache', 'two repeat hits use one read; invalidation forces a fresh read');

// WorkerBee's own scripts reach the ledger through one narrow secret-checked function.
const toolingSql = readFileSync(new URL('../supabase_migrations/2026-11-04-workerbee-record-egress.sql', import.meta.url), 'utf8');
assert.match(toolingSql, /if not public\.workerbee_authorized\(p_server_secret\)/);
assert.match(toolingSql, /'route', 'workerbee-tooling'/);
assert.match(toolingSql, /least\(p_bytes, 67108864\)/);
assert.equal(67108864, REPORTED_EVENT_MAX_BYTES);
assert.doesNotMatch(toolingSql, /\b(select|update|delete)\b[^;]*\bfrom\b/i, 'it can only append');
pass('WorkerBee tooling report', 'the migration checks the server secret, writes one capped ledger row, and reads nothing');

// Drive the real Certainty handler. First load a booking, then return the exact
// Supabase quota response on history and render the actual browser pause helper.
const { default: certaintyHandler } = await import('../api/certainty.js');
const upcoming = {
  id: 'booked-safe',
  starts_at: '2026-11-03T19:00:00.000Z',
  ends_at: '2026-11-03T21:00:00.000Z',
  mode: 'zoom',
  label_day: 'Tuesday, November 3, 2026',
  label_start: '2:00 PM',
  label_end: '4:00 PM'
};
let quotaPaused = false;
let unexpected = 0;
const priorFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const value = String(url);
  if (value.includes('/auth/v1/user')) return response({ id: 'member-1', email: 'member@example.com' });
  if (value.includes('/rpc/has_studio_app_access')) return response(true);
  if (value.includes('/rpc/consume_api_quota')) return response(true);
  if (value.includes('/rpc/certainty_state')) return response({ signedIn: true, bookedThisWeek: true, upcoming, held: [], historyCount: 0, engagement: 'active' });
  if (value.includes('/rpc/certainty_get_settings')) return response({ time_zone: 'America/New_York', default_mode: 'zoom' });
  if (value.includes('/rpc/certainty_history') && quotaPaused) return response({ code: 'exceed_egress_quota', message: 'Service restricted' }, 402);
  if (value.includes('/rpc/record_log_event')) return response({});
  unexpected += 1;
  throw new Error('Unexpected handler fetch: ' + value);
};

function mockRes() {
  const result = { status: 200, body: null, headers: {} };
  const res = {
    setHeader(name, value) { result.headers[name.toLowerCase()] = value; },
    status(code) { result.status = code; return res; },
    json(body) { result.body = body; return res; }
  };
  return { res, result };
}

try {
  const goodReq = { method: 'POST', headers: { authorization: 'Bearer good-member' }, body: { action: 'state' } };
  const good = mockRes();
  await certaintyHandler(goodReq, good.res);
  assert.equal(good.result.status, 200);
  assert.equal(good.result.body.upcoming.id, 'booked-safe');

  const values = new Map();
  const storage = { setItem: (key, value) => values.set(key, value), getItem: (key) => values.get(key) || null };
  browser.saveLastGood(storage, good.result.body);
  quotaPaused = true;
  const pausedReq = { method: 'POST', headers: { authorization: 'Bearer paused-member' }, body: { action: 'history', offset: 0, limit: 20 } };
  const paused = mockRes();
  await certaintyHandler(pausedReq, paused.res);
  assert.equal(paused.result.status, 503);
  assert.equal(paused.result.body.code, 'SESSIONS_PAUSED');
  assert.equal(paused.result.body.error, 'Booking is paused for a few hours, your session is safe');
  assert.ok(Date.parse(paused.result.body.retryAfter) > Date.now());

  function node(extra = {}) {
    return {
      hidden: false,
      textContent: '',
      className: '',
      classList: { add() {}, remove() {} },
      querySelector(selector) { return extra[selector] || null; },
      ...extra
    };
  }
  const day = node();
  const time = node();
  const nodes = {
    'eee-access-gate': node(),
    'eee-app': node(),
    'cs-state-skeleton': node(),
    'cs-hero': node(),
    'cs-primary': node({ '.cs-next-day': day, '.cs-next-time': time }),
    'cs-session-msg': node()
  };
  const rendered = browser.showPaused({ getElementById: id => nodes[id] || null }, browser.lastGood(storage), paused.result.body.retryAfter, NOW, () => {});
  assert.equal(rendered.visible, 'session-and-pause');
  assert.equal(day.textContent, upcoming.label_day);
  assert.match(time.textContent, /2:00 PM/);
  assert.match(nodes['cs-session-msg'].textContent, /Booking is paused for a few hours, your session is safe/);
  assert.match(nodes['cs-session-msg'].textContent, /expected back by/);
  assert.equal(unexpected, 0);
  pass('402 paused screen', 'real handler returns SESSIONS_PAUSED; cached booked session and recovery time stay visible');
} finally {
  globalThis.fetch = priorFetch;
}

// WBR-444, 2026-12-24: the 60% hard brake. Discriminating: 59.99 stays open,
// 60 brakes, and every unknown shape (402, missing function, garbage) is open.
{
  assert.equal(EGRESS_HARD_BRAKE_PERCENT, 60);
  assert.equal(evaluateHardBrake({ percentUsed: 59.99 }).brake, false);
  assert.equal(evaluateHardBrake({ percentUsed: 60 }).brake, true);
  assert.equal(evaluateHardBrake({ percentUsed: 117.4, cycleEnd: '2026-12-27T00:00:00.000Z' }).cycleEnd, '2026-12-27T00:00:00.000Z');
  for (const unknown of [null, {}, { percentUsed: 'lots' }, { percentUsed: -1 }, { percentUsed: null }]) {
    const state = evaluateHardBrake(unknown);
    assert.equal(state.known, false);
    assert.equal(state.brake, false, 'an unknown cycle must never brake');
  }
  let clock = 1000;
  let reads = 0;
  let answer = { percentUsed: 61 };
  const evaluator = createCycleEvaluator({ read: async () => { reads += 1; return answer; }, ttlMs: 60000, failureTtlMs: 15000, now: () => clock });
  const [a, b] = await Promise.all([evaluator.evaluate(), evaluator.evaluate()]);
  assert.equal(reads, 1, 'concurrent requests share one summary read');
  assert.equal(a.brake && b.brake, true);
  clock += 59000; await evaluator.evaluate(); assert.equal(reads, 1, 'cached inside the minute');
  clock += 2000; answer = { percentUsed: 12 }; assert.equal((await evaluator.evaluate()).brake, false); assert.equal(reads, 2);
  const failing = createCycleEvaluator({ read: async () => { reads += 1; throw new Error('WorkerBee database request failed (402)'); }, failureTtlMs: 15000, now: () => clock });
  const before = reads;
  assert.equal((await failing.evaluate()).brake, false, 'a 402 on the summary leaves tooling open, not stuck');
  await failing.evaluate(); assert.equal(reads, before + 1, 'a failed read is cached so a 402 storm does not multiply');
  clock += 16000; await failing.evaluate(); assert.equal(reads, before + 2);
  const body = hardBrakeBody(evaluateHardBrake({ percentUsed: 64.2, cycleEnd: '2026-12-27T00:00:00.000Z' }));
  assert.equal(body.code, EGRESS_HARD_BRAKE_CODE);
  assert.equal(body.code, 'egress_hard_brake');
  assert.match(body.error, /Member apps are not affected/);
  assert.equal(body.cycleEnd, '2026-12-27T00:00:00.000Z');
  pass('60% hard brake', '59.99 open, 60 brakes, unknown never brakes, one cached summary read per minute');
}

// WBR-444, 2026-12-25: the brake records the first time it trips each cycle,
// once, and the summary's first trip is surfaced without inventing one.
{
  assert.equal(EGRESS_BRAKE_TRIPPED_EVENT, 'studio_egress_brake_tripped');
  const tripped = evaluateHardBrake({ percentUsed: 62, bytesUsed: 3328599654, cycleStart: '2026-11-27T00:00:00.000Z', firstTrippedAt: '2026-12-20T14:03:11.000Z', firstTrippedBytes: 3221225472, firstTrippedPercent: 60.01 });
  assert.equal(tripped.firstTrippedAt, '2026-12-20T14:03:11.000Z');
  assert.equal(tripped.firstTrippedBytes, 3221225472);
  assert.equal(tripped.firstTrippedPercent, 60.01);
  assert.equal(tripped.bytesUsed, 3328599654);
  for (const bad of [{}, { firstTrippedAt: null }, { firstTrippedAt: 'not a date', firstTrippedBytes: 5 }, { firstTrippedAt: 7 }]) {
    const state = evaluateHardBrake({ percentUsed: 70, ...bad });
    assert.equal(state.firstTrippedAt, null);
    assert.equal(state.firstTrippedBytes, null, 'no figures without a real first trip');
    assert.equal(state.firstTrippedPercent, null);
  }
  assert.equal(evaluateHardBrake({ percentUsed: 70, firstTrippedAt: '2026-12-20T00:00:00Z', firstTrippedBytes: -4, firstTrippedPercent: 'x' }).firstTrippedBytes, null);
  assert.equal(evaluateHardBrake(null).firstTrippedAt, null);
  const body = hardBrakeBody(tripped);
  assert.equal(body.firstTrippedAt, '2026-12-20T14:03:11.000Z');
  assert.equal(body.firstTrippedPercent, 60.01);
  assert.equal(hardBrakeBody(evaluateHardBrake({ percentUsed: 70 })).firstTrippedAt, null);

  const writes = [];
  let ok = true;
  const fetchFn = async (url, init) => { writes.push({ url, body: JSON.parse(init.body), headers: init.headers }); return { ok, status: ok ? 201 : 402 }; };
  const recorded = new Set();
  const fresh = () => evaluateHardBrake({ percentUsed: 61, bytesUsed: 3276800000, cycleStart: '2026-12-27T00:00:00.000Z', firstTrippedAt: null });
  const at = () => new Date('2027-01-09T10:00:00.000Z');
  const args = { fetchFn, supabaseUrl: 'https://db.example/', serviceKey: 'svc', recorded, now: at };
  let state = fresh();
  assert.equal(await recordBrakeTripOnce({ ...args, state }), true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].url, 'https://db.example/rest/v1/logs');
  assert.equal(writes[0].headers.Authorization, 'Bearer svc');
  assert.deepEqual(writes[0].body, { user_id: null, event_type: 'studio_egress_brake_tripped', detail: { schema: 1, cycleStart: '2026-12-27T00:00:00.000Z', bytesUsed: 3276800000, percentUsed: 61, thresholdPercent: 60 } });
  assert.equal(state.firstTrippedAt, '2027-01-09T10:00:00.000Z');
  assert.equal(state.firstTrippedPercent, 61);
  assert.equal(await recordBrakeTripOnce({ ...args, state: fresh() }), false, 'same cycle, same warm function: no second receipt');
  assert.equal(writes.length, 1);
  assert.equal(await recordBrakeTripOnce({ ...args, recorded: new Set(), state: evaluateHardBrake({ percentUsed: 80, cycleStart: '2026-12-27T00:00:00.000Z', firstTrippedAt: '2027-01-09T10:00:00.000Z' }) }), false, 'a cold function that reads an existing first trip writes nothing');
  assert.equal(await recordBrakeTripOnce({ ...args, recorded: new Set(), state: evaluateHardBrake({ percentUsed: 59.99, cycleStart: 'x' }) }), false, 'no trip below 60');
  assert.equal(await recordBrakeTripOnce({ ...args, recorded: new Set(), state: evaluateHardBrake(null) }), false, 'unknown never trips');
  assert.equal(await recordBrakeTripOnce({ ...args, serviceKey: '', recorded: new Set(), state: fresh() }), false);
  assert.equal(writes.length, 1);
  ok = false;
  const retry = new Set();
  assert.equal(await recordBrakeTripOnce({ ...args, recorded: retry, state: fresh() }), false, 'a refused write is reported as not written');
  assert.equal(retry.size, 0, 'and forgotten so the next fresh read retries');
  ok = true;
  assert.equal(await recordBrakeTripOnce({ ...args, recorded: retry, state: fresh() }), true);

  // The evaluator fires the hook on fresh reads only, and a failing hook never breaks the read.
  let clock = 0;
  let hooks = 0;
  const ev = createCycleEvaluator({ read: async () => ({ percentUsed: 65 }), onEvaluated: async () => { hooks += 1; throw new Error('hook down'); }, now: () => clock });
  assert.equal((await ev.evaluate()).brake, true);
  await ev.evaluate();
  assert.equal(hooks, 1, 'cached answers do not re-fire the receipt');
  clock += 61000; await ev.evaluate(); assert.equal(hooks, 2);
  pass('brake first-trip receipt', 'one studio_egress_brake_tripped receipt per cycle, existing first trip surfaced, nothing invented, refused write retried');
}

// WBR-444, 2026-12-27. Secret-authenticated reads through the real /api/workerbee
// handler. Only fetch is replaced, so the token branch, the size floor, the
// recursion guard and the fail-open path are the shipped ones.
{
  const envKeys = ['WORKERBEE_STUDIO_SECRET', 'WORKERBEE_CHATGPT_SECRET', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  const savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const savedFetch = globalThis.fetch;
  const studioSecret = 's'.repeat(40);
  const chatgptSecret = 'c'.repeat(40);
  process.env.WORKERBEE_STUDIO_SECRET = studioSecret;
  process.env.WORKERBEE_CHATGPT_SECRET = chatgptSecret;
  process.env.SUPABASE_SECRET_KEY = 'service-fixture';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    const { default: workerbeeHandler, cycleEvaluator } = await import('../api/workerbee.js');
    let calls = [];
    let readBody = {};
    let ledger = async () => response('', 201);
    globalThis.fetch = async (url, init = {}) => {
      const path = new URL(String(url)).pathname;
      const call = { path, body: init.body ? JSON.parse(init.body) : null, auth: init.headers?.Authorization, signal: init.signal };
      calls.push(call);
      if (path.endsWith('/rest/v1/logs')) return ledger(init);
      if (path.endsWith('/rpc/record_log_event')) return response('', 204);
      // Padded past the floor on purpose: size alone must not be what skips it.
      if (path.endsWith('/rpc/workerbee_egress_cycle_summary')) return response({ percentUsed: 10, pad: 'p'.repeat(4000) });
      if (path.endsWith('/auth/v1/user')) return response({ id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.test' });
      if (path.endsWith('/rpc/is_admin')) return response(true);
      if (path.endsWith('/rpc/workerbee_read_json') || path.endsWith('/rpc/workerbee_bootstrap_json')) return response(readBody);
      throw new Error('Unexpected fetch in egress fixture: ' + path);
    };
    const request = async (headers, query = { view: 'dashboard' }) => {
      calls = [];
      cycleEvaluator.clear();
      const out = { status: 200, body: null };
      const res = {
        setHeader() { return res; },
        status(code) { out.status = code; return res; },
        json(body) { out.body = body; return res; },
        end(body) { if (body) out.body = JSON.parse(body); return res; }
      };
      await workerbeeHandler({ method: 'GET', headers, query }, res);
      return out;
    };
    const ledgerWrites = () => calls.filter(call => call.path.endsWith('/rest/v1/logs'));
    const memberWrites = () => calls.filter(call => call.path.endsWith('/rpc/record_log_event'));
    const bodyOf = (bytes) => ({ pad: 'x'.repeat(bytes - Buffer.byteLength(JSON.stringify({ pad: '' }))) });
    const secret = { 'x-workerbee-secret': studioSecret };

    readBody = bodyOf(5000);
    let out = await request(secret);
    assert.equal(out.status, 200);
    assert.equal(out.body.pad, readBody.pad);
    assert.equal(ledgerWrites().length, 1, 'one row for the read and none for the padded cycle summary');
    assert.equal(calls.filter(call => call.path.endsWith('/rpc/workerbee_egress_cycle_summary')).length, 1, 'the brake really was evaluated');
    assert.deepEqual(ledgerWrites()[0].body, { user_id: null, event_type: EGRESS_RESPONSE_EVENT, detail: { schema: 1, route: 'workerbee-api-secret', reader: 'workerbee_read_json', bytes: 5000 } });
    assert.equal(ledgerWrites()[0].auth, 'Bearer service-fixture');
    assert.equal(memberWrites().length, 0);
    assert(ledgerWrites()[0].signal instanceof AbortSignal, 'the ledger write is time-limited');

    out = await request({ 'x-workerbee-secret': chatgptSecret }, {});
    assert.equal(out.status, 200);
    assert.deepEqual(ledgerWrites().map(call => call.body.detail), [{ schema: 1, route: 'workerbee-api-secret', reader: 'workerbee_bootstrap_json', bytes: 5000 }], 'a compact ChatGPT answer counts what the database sent, not what was trimmed');

    out = await request(secret, { view: 'egress-status' });
    assert.equal(out.body.percentUsed, 10);
    assert.equal(ledgerWrites().length, 0, 'the brake check is never logged');

    for (const [bytes, writes] of [[1023, 0], [1024, 1]]) {
      readBody = bodyOf(bytes);
      assert.equal((await request(secret)).status, 200);
      assert.equal(ledgerWrites().length, writes, `${bytes} bytes`);
    }

    readBody = bodyOf(5000);
    out = await request({ authorization: 'Bearer member-fixture' });
    assert.equal(out.status, 200);
    assert.equal(ledgerWrites().length, 0, 'a member read never takes the service path');
    assert.equal(memberWrites().length, 1);
    assert.equal(memberWrites()[0].body.p_detail.route, 'workerbee-api');
    assert.equal(memberWrites()[0].auth, 'Bearer member-fixture');

    const failures = {
      refused: async () => response('quota', 402),
      throws: async () => { throw new Error('ledger down'); },
      hangs: init => new Promise((resolve, reject) => {
        // AbortSignal.timeout does not hold Node open; a real socket would.
        const hold = setTimeout(() => reject(new Error('the ledger write was never aborted')), EGRESS_RECORD_TIMEOUT_MS * 3);
        init.signal?.addEventListener('abort', () => { clearTimeout(hold); reject(init.signal.reason); });
      })
    };
    for (const [name, fail] of Object.entries(failures)) {
      ledger = fail;
      const started = Date.now();
      out = await request(secret);
      assert.equal(out.status, 200, name);
      assert.equal(out.body.pad, readBody.pad, name + ': the full read still arrives');
      assert.equal(ledgerWrites().length, 1, name + ': tried once, not retried');
      assert(Date.now() - started < EGRESS_RECORD_TIMEOUT_MS * 2, name + ': bounded');
    }
    ledger = async () => response('', 201);
    delete process.env.SUPABASE_SECRET_KEY;
    out = await request(secret);
    assert.equal(out.status, 200);
    assert.equal(ledgerWrites().length, 0, 'no service key means no write and no failure');
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy-fixture';
    await request(secret);
    assert.equal(ledgerWrites()[0].auth, 'Bearer legacy-fixture');
  } finally {
    globalThis.fetch = savedFetch;
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  }
  assert.equal(shouldRecordSecretRead('workerbee_read_json', NaN), false);
  // The database master key stays inside the one ledger writer. This is the
  // companion to the api/workerbee.js guard in check-workerbee-studio.mjs, which
  // cannot see a key read from this module.
  const meterSource = readFileSync(new URL('../api/_lib/egress-budget.js', import.meta.url), 'utf8');
  const writerStart = meterSource.indexOf('export async function recordSecretRead(');
  const writerEnd = meterSource.indexOf('\n}\n', writerStart);
  const keyUses = [...meterSource.matchAll(/process\.env/g)].map(match => match.index);
  assert(writerStart > 0 && keyUses.length === 2 && keyUses.every(at => at > writerStart && at < writerEnd), 'only recordSecretRead may look up the service key');
  // Server-measured, so not capped like a self-report, and listed on its own row.
  const big = REPORTED_EVENT_MAX_BYTES + 5;
  const summary = summarizeEgress([EGRESS_SECRET_READ_ROUTE, 'workerbee-tooling'].map(route => ({ event_type: EGRESS_RESPONSE_EVENT, created_at: NOW.toISOString(), detail: { route, bytes: big } })), NOW);
  assert.deepEqual(summary.byRoute.map(row => [row.route, row.bytes]), [['workerbee-api-secret', big], ['workerbee-tooling', REPORTED_EVENT_MAX_BYTES]]);
  pass('secret-authenticated Studio reads', 'recorded once with the service key; brake check, small reads and member reads excluded; a refused, broken or hung ledger never fails the read');
}

console.log(`\n${results.length}/${results.length} Certainty egress checks passed.`);
