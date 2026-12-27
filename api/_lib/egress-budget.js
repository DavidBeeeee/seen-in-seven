// Studio-served Supabase response bytes and the shared 5 GB monthly budget.
// The ledger uses the existing logs table. Details contain routes, byte counts,
// thresholds and dates only, never member content.

export const MONTHLY_EGRESS_BUDGET_BYTES = 5 * 1024 * 1024 * 1024;
export const EGRESS_WARNING_THRESHOLDS = [60, 80, 95];
export const EGRESS_RESPONSE_EVENT = 'studio_egress_response';
export const EGRESS_WARNING_EVENT = 'studio_egress_warning';
// What the ledger still cannot count: sign-in before a member token exists, the
// small guard reads in api/hub-page and api/navigator, the Boardroom app, and
// sampling noise. scripts/sim/studio-egress.mjs proves this covers the model, so
// each warning fires early rather than late. docs/certainty-readiness.md has the
// counted percent where each one fires.
export const EGRESS_UNMETERED_MARGIN = 0.25;
// PostgREST max-rows on this project; a page shorter than this is the last.
export const EGRESS_LEDGER_PAGE_ROWS = 1000;
export const EGRESS_LEDGER_MAX_PAGES = 50;
// One reported event can only move the month so far. A browser or a script can
// report anything, so a bad number cannot trip every warning by itself.
export const REPORTED_EVENT_MAX_BYTES = 64 * 1024 * 1024;
const REPORTED_ROUTE = /^(client:|workerbee-tooling)/;

export function byteLength(raw) {
  return Buffer.byteLength(String(raw || ''), 'utf8');
}

export async function readJsonWithBytes(response) {
  if (typeof response.text !== 'function') {
    const data = await response.json();
    const raw = data == null ? '' : JSON.stringify(data);
    return { data, bytes: byteLength(raw) };
  }
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  return { data, bytes: byteLength(raw) };
}

export async function recordResponseBytes({
  fetchFn = fetch,
  supabaseUrl,
  anonKey,
  userToken,
  route,
  reader,
  bytes
}) {
  if (!userToken || !Number.isFinite(bytes) || bytes < 0) return false;
  try {
    const response = await fetchFn(String(supabaseUrl).replace(/\/$/, '') + '/rest/v1/rpc/record_log_event', {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: 'Bearer ' + userToken,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        p_event_type: EGRESS_RESPONSE_EVENT,
        p_detail: { schema: 1, route, reader, bytes: Math.round(bytes) }
      })
    });
    return response.ok;
  } catch {
    return false;
  }
}

// A server-side reader with no member token, such as WorkerBee's own tooling. It
// writes with the service key, the same way the warning receipt does.
export async function recordServiceBytes({ fetchFn = fetch, supabaseUrl, serviceKey, route, reader, bytes }) {
  if (!serviceKey || !Number.isFinite(bytes) || bytes < 0) return false;
  try {
    const response = await fetchFn(String(supabaseUrl).replace(/\/$/, '') + '/rest/v1/logs', {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        user_id: null,
        event_type: EGRESS_RESPONSE_EVENT,
        detail: { schema: 1, route, reader, bytes: Math.round(bytes) }
      })
    });
    return response.ok;
  } catch {
    return false;
  }
}

// WBR-444, 2026-12-27. Reads /api/workerbee makes for a caller holding the server
// or ChatGPT secret. No member token exists to carry the event, so these went
// uncounted. Each byte has exactly one reporter:
//   workerbee-api         David's own token, recorded by /api/workerbee
//   workerbee-api-secret  a secret caller, recorded by /api/workerbee
//   workerbee-tooling     WorkerBee scripts that call Supabase directly and
//                         report themselves; they never pass through the API
// A script moved onto /api/workerbee must stop self-reporting those bytes. The
// secret route is measured here, not claimed by a caller, so REPORTED_ROUTE and
// the matching SQL pattern must keep leaving it uncapped.
export const EGRESS_SECRET_READ_ROUTE = 'workerbee-api-secret';
export const EGRESS_RECORD_TIMEOUT_MS = 2000;
// The brake reads this to decide whether to brake. Logging it would have the
// meter feed itself.
const UNRECORDED_SECRET_READERS = new Set(['workerbee_egress_cycle_summary']);

export function shouldRecordSecretRead(reader, bytes, minBytes = 1024) {
  return Number.isFinite(bytes) && bytes >= minBytes && !UNRECORDED_SECRET_READERS.has(reader);
}

// The service key is looked up here, not in api/workerbee.js, so no read,
// mutation or authorization path there ever holds it. It appends one ledger row
// after the read has already answered. Without a key nothing is written. Never
// throws, and a hung ledger is abandoned after EGRESS_RECORD_TIMEOUT_MS.
export async function recordSecretRead({ fetchFn = fetch, supabaseUrl, reader, bytes, minBytes }) {
  if (!shouldRecordSecretRead(reader, bytes, minBytes)) return false;
  return recordServiceBytes({
    fetchFn: (url, init) => fetchFn(url, { ...init, signal: AbortSignal.timeout(EGRESS_RECORD_TIMEOUT_MS) }),
    supabaseUrl,
    serviceKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    route: EGRESS_SECRET_READ_ROUTE,
    reader,
    bytes
  });
}

// WBR-444, 2026-12-23: Supabase's free-plan quota resets on the 27th (David:
// "It resets Dec 27th"), not on the 1st. A calendar-month meter starts a fresh,
// near-empty count on the 1st while the real quota is still filling, which is
// how December's real usage ran past 100% looking like a new month.
export const EGRESS_CYCLE_START_DAY = 27;

function cycleStart(date) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const start = date.getUTCDate() >= EGRESS_CYCLE_START_DAY ? new Date(Date.UTC(y, m, EGRESS_CYCLE_START_DAY)) : new Date(Date.UTC(y, m - 1, EGRESS_CYCLE_START_DAY));
  return start;
}

// The period label is the month the billing cycle started in.
function monthKey(date) {
  return cycleStart(date).toISOString().slice(0, 7);
}

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

export function summarizeEgress(rows, now = new Date()) {
  const currentMonth = monthKey(now);
  const currentDay = dayKey(now);
  let monthlyBytes = 0;
  let dailyBytes = 0;
  const byRoute = {};
  const warnings = new Set();

  for (const row of rows || []) {
    const created = new Date(row && row.created_at);
    if (Number.isNaN(created.getTime())) continue;
    const detail = row.detail || {};
    if (row.event_type === EGRESS_WARNING_EVENT && detail.period === currentMonth) {
      warnings.add(Number(detail.threshold));
      continue;
    }
    const measurement = row.event_type === EGRESS_RESPONSE_EVENT ? detail : detail.egress;
    if (!measurement || monthKey(created) !== currentMonth) continue;
    const reported = Number(measurement.bytes);
    if (!Number.isFinite(reported) || reported < 0) continue;
    const bytes = REPORTED_ROUTE.test(String(measurement.route)) ? Math.min(reported, REPORTED_EVENT_MAX_BYTES) : reported;
    monthlyBytes += bytes;
    if (dayKey(created) === currentDay) dailyBytes += bytes;
    const route = String(measurement.route || 'unknown');
    if (!byRoute[route]) byRoute[route] = { route, requests: 0, bytes: 0 };
    byRoute[route].requests += 1;
    byRoute[route].bytes += bytes;
  }

  const estimatedBytes = monthlyBytes * (1 + EGRESS_UNMETERED_MARGIN);
  const percent = estimatedBytes / MONTHLY_EGRESS_BUDGET_BYTES * 100;
  return {
    period: currentMonth,
    day: currentDay,
    dailyBytes,
    monthlyBytes,
    estimatedBytes,
    budgetBytes: MONTHLY_EGRESS_BUDGET_BYTES,
    percent,
    over80: percent > 80,
    exhausted: percent >= 100,
    byRoute: Object.values(byRoute).sort((a, b) => b.bytes - a.bytes),
    warningsSent: [...warnings].sort((a, b) => a - b)
  };
}

export function warningsDue(status) {
  return EGRESS_WARNING_THRESHOLDS.filter(threshold =>
    status.percent >= threshold && !status.warningsSent.includes(threshold)
  );
}

const EGRESS_WARNING_ACTIONS = {
  60: 'nothing urgent. Look at the heaviest route below, and if it is workerbee-tooling, check for a run looping on a publish.',
  80: 'cut the heaviest route below today. Members are not affected yet.',
  95: 'stop non-essential WorkerBee publishing now. If the quota runs out, every Hub app that reads Supabase stops until the monthly reset.'
};

export function egressWarningMessage(status, threshold) {
  const usedGiB = (status.monthlyBytes / (1024 ** 3)).toFixed(2);
  return {
    subject: `Studio database bandwidth: ${threshold}% warning`,
    text: [
      `Counted Supabase responses have reached ${usedGiB} GiB. With the ${Math.round(EGRESS_UNMETERED_MARGIN * 100)}% margin for what cannot be counted, that is about ${(status.estimatedBytes / (1024 ** 3)).toFixed(2)} GiB of the 5 GiB monthly budget (${status.percent.toFixed(1)}%).`,
      `Today's measured responses: ${(status.dailyBytes / (1024 ** 2)).toFixed(2)} MiB.`,
      `This is the one ${threshold}% warning for ${status.period}. Certainty will show its calm paused screen if Supabase exhausts the shared quota.`,
      '',
      `What to do: ${EGRESS_WARNING_ACTIONS[threshold] || EGRESS_WARNING_ACTIONS[95]}`,
      '',
      'Heaviest measured routes:',
      ...(status.byRoute.length
        ? status.byRoute.map(row => `- ${row.route}: ${row.bytes} bytes across ${row.requests} responses`)
        : ['- No route rows in this fixture.'])
    ].join('\n')
  };
}

async function writeWarningReceipt({ fetchFn, supabaseUrl, serviceKey, status, threshold, providerId }) {
  const response = await fetchFn(String(supabaseUrl).replace(/\/$/, '') + '/rest/v1/logs', {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({
      user_id: null,
      event_type: EGRESS_WARNING_EVENT,
      detail: { schema: 1, period: status.period, threshold, bytes: status.monthlyBytes, providerId: providerId || null }
    })
  });
  if (!response.ok) throw new Error('egress warning receipt failed (' + response.status + ')');
}

export async function checkAndWarnEgress({
  fetchFn = fetch,
  supabaseUrl,
  serviceKey,
  send,
  to,
  now = new Date()
}) {
  if (!serviceKey) return { ok: false, error: 'service-key-not-configured' };
  const monthStart = cycleStart(now).toISOString();
  const query = new URLSearchParams({
    select: 'event_type,detail,created_at',
    'created_at': 'gte.' + monthStart,
    // Only the StorySculpt events that carry a measurement. This read is itself egress.
    or: `(event_type.eq.${EGRESS_RESPONSE_EVENT},event_type.eq.${EGRESS_WARNING_EVENT},and(event_type.like.storysculpt_*,detail->egress.not.is.null))`,
    order: 'created_at.asc'
  });
  // WBR-444, 2026-12-23: PostgREST caps every response at its max-rows (1,000 on
  // this project) whatever `limit` says, so a single read silently counted only
  // the first page of a 5,000-row month and no warning ever fired before the
  // quota ran out. Read every page, and treat an incomplete read as a failure.
  const rows = [];
  let ledgerBytes = 0;
  for (let page = 0; page < EGRESS_LEDGER_MAX_PAGES; page += 1) {
    const from = page * EGRESS_LEDGER_PAGE_ROWS;
    const response = await fetchFn(String(supabaseUrl).replace(/\/$/, '') + '/rest/v1/logs?' + query, {
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Range-Unit': 'items',
        Range: `${from}-${from + EGRESS_LEDGER_PAGE_ROWS - 1}`
      }
    });
    if (!response.ok) {
      await recordServiceBytes({ fetchFn, supabaseUrl, serviceKey, route: 'certainty-reminders', reader: 'egress-ledger', bytes: ledgerBytes });
      return { ok: false, error: 'ledger-read-failed', status: response.status, rowsRead: rows.length };
    }
    const measured = await readJsonWithBytes(response);
    ledgerBytes += measured.bytes;
    const batch = Array.isArray(measured.data) ? measured.data : [];
    rows.push(...batch);
    if (batch.length < EGRESS_LEDGER_PAGE_ROWS) break;
    if (page === EGRESS_LEDGER_MAX_PAGES - 1) {
      await recordServiceBytes({ fetchFn, supabaseUrl, serviceKey, route: 'certainty-reminders', reader: 'egress-ledger', bytes: ledgerBytes });
      return { ok: false, error: 'ledger-too-large', rowsRead: rows.length };
    }
  }
  // This read is itself egress, and it grows with the month.
  await recordServiceBytes({ fetchFn, supabaseUrl, serviceKey, route: 'certainty-reminders', reader: 'egress-ledger', bytes: ledgerBytes });
  const status = summarizeEgress(rows, now);
  const due = warningsDue(status);
  const sent = [];
  const failed = [];

  for (const threshold of due) {
    if (!send || !to) {
      failed.push({ threshold, reason: 'email-not-configured' });
      continue;
    }
    try {
      const message = egressWarningMessage(status, threshold);
      const providerId = await send({
        to,
        ...message,
        idempotencyKey: `studio-egress-${status.period}-${threshold}`
      });
      await writeWarningReceipt({ fetchFn, supabaseUrl, serviceKey, status, threshold, providerId });
      sent.push(threshold);
      status.warningsSent.push(threshold);
    } catch (error) {
      failed.push({ threshold, reason: String(error && error.message || error).slice(0, 160) });
    }
  }
  return { ok: failed.length === 0, status, due, sent, failed };
}

export function assertWithinWarningBudget(status) {
  if (!status || !Number.isFinite(status.percent)) throw new Error('Egress budget could not be calculated.');
  if (status.percent > 80) {
    throw new Error(`Measured Studio egress is ${status.percent.toFixed(1)}%, above the 80% warning budget.`);
  }
  return true;
}

// Small, bounded server cache for read-mostly Supabase calls. Keys are hashes,
// never bearer tokens, and writes can invalidate the member's cached entry.
export function createReadCache({ ttlMs = 30000, maxEntries = 200 } = {}) {
  const entries = new Map();
  return {
    async getOrCreate(key, read) {
      const now = Date.now();
      const prior = entries.get(key);
      if (prior && prior.expiresAt > now) return prior.value;
      const pending = Promise.resolve().then(read);
      entries.delete(key);
      entries.set(key, { value: pending, expiresAt: now + ttlMs });
      while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
      try {
        return await pending;
      } catch (error) {
        if (entries.get(key)?.value === pending) entries.delete(key);
        throw error;
      }
    },
    delete(key) { entries.delete(key); },
    clear() { entries.clear(); },
    get size() { return entries.size; }
  };
}

// WBR-444, 2026-12-24: the 60% hard brake. The warnings above only email; this
// one refuses. At 60% of the cycle, automated WorkerBee tooling (the server
// secret) stops its heavy reads and publishes until the cycle resets on the
// 27th, so a looping run cannot spend the quota members depend on. Members,
// David's signed-in pages, sign-in and the egress-status read stay open.
export const EGRESS_HARD_BRAKE_PERCENT = 60;
export const EGRESS_HARD_BRAKE_CODE = 'egress_hard_brake';

// The cycle summary comes from workerbee_egress_cycle_summary, which sums the
// ledger in SQL so this read is a few hundred bytes. A missing function, a
// refused read or a malformed answer is "unknown", and unknown never brakes:
// the brake protects members from tooling, it must not become a new outage.
export function evaluateHardBrake(summary, percent = EGRESS_HARD_BRAKE_PERCENT) {
  const raw = summary && summary.percentUsed;
  const used = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  if (!summary || !Number.isFinite(used) || used < 0) {
    return { known: false, brake: false, percentUsed: null, thresholdPercent: percent, cycleEnd: null, ...firstTrip(null) };
  }
  return {
    known: true,
    brake: used >= percent,
    percentUsed: used,
    bytesUsed: nonNegative(summary.bytesUsed),
    thresholdPercent: percent,
    cycleStart: summary.cycleStart || null,
    cycleEnd: summary.cycleEnd || null,
    ...firstTrip(summary)
  };
}

function nonNegative(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// WBR-444, 2026-12-25. The cycle summary (2026-12-24 v2 SQL) reports the
// earliest studio_egress_brake_tripped receipt of the cycle. Absent or bad
// fields are null, never invented.
function firstTrip(summary) {
  const at = summary && typeof summary.firstTrippedAt === 'string' && !Number.isNaN(Date.parse(summary.firstTrippedAt))
    ? summary.firstTrippedAt : null;
  return {
    firstTrippedAt: at,
    firstTrippedBytes: at ? nonNegative(summary.firstTrippedBytes) : null,
    firstTrippedPercent: at ? nonNegative(summary.firstTrippedPercent) : null
  };
}

export const EGRESS_BRAKE_TRIPPED_EVENT = 'studio_egress_brake_tripped';

// Writes the one receipt that says when the brake first tripped this cycle.
// Idempotent: nothing is written when the summary already has a first trip for
// this cycle, or when this warm function already wrote one for this cycleStart.
// A failed write forgets the cycle so a later evaluation can try again; the
// evaluator's one-minute cache bounds that to one attempt a minute.
export async function recordBrakeTripOnce({ fetchFn = fetch, supabaseUrl, serviceKey, state, recorded, now = () => new Date() }) {
  if (!serviceKey || !state || !state.known || !state.brake || state.firstTrippedAt) return false;
  const key = state.cycleStart || 'cycle-unknown';
  if (recorded && recorded.has(key)) return false;
  if (recorded) recorded.add(key);
  try {
    const response = await fetchFn(String(supabaseUrl).replace(/\/$/, '') + '/rest/v1/logs', {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        user_id: null,
        event_type: EGRESS_BRAKE_TRIPPED_EVENT,
        detail: {
          schema: 1,
          cycleStart: state.cycleStart || null,
          bytesUsed: state.bytesUsed ?? null,
          percentUsed: state.percentUsed,
          thresholdPercent: state.thresholdPercent
        }
      })
    });
    if (!response.ok) throw new Error('brake trip receipt failed (' + response.status + ')');
    // The receipt's own created_at is the truth the summary will read next;
    // until then this state carries the moment it was written.
    state.firstTrippedAt = now().toISOString();
    state.firstTrippedBytes = state.bytesUsed ?? null;
    state.firstTrippedPercent = state.percentUsed;
    return true;
  } catch {
    if (recorded) recorded.delete(key);
    return false;
  }
}

// One summary read per minute per warm function, however many requests ask.
// A failed read is cached briefly too, so a 402 storm does not multiply itself.
export function createCycleEvaluator({ read, onEvaluated = null, ttlMs = 60000, failureTtlMs = 15000, now = () => Date.now() } = {}) {
  let cached = null;
  let pending = null;
  return {
    async evaluate() {
      const at = now();
      if (cached && cached.expiresAt > at) return cached.value;
      if (pending) return pending;
      pending = (async () => {
        let value;
        let ttl = ttlMs;
        try {
          value = evaluateHardBrake(await read());
          if (!value.known) ttl = failureTtlMs;
          // A fresh evaluation only; the cache never re-fires it.
          if (onEvaluated) { try { await onEvaluated(value); } catch { /* never blocks the read */ } }
        } catch {
          value = evaluateHardBrake(null);
          ttl = failureTtlMs;
        }
        cached = { value, expiresAt: now() + ttl };
        return value;
      })();
      try { return await pending; } finally { pending = null; }
    },
    clear() { cached = null; pending = null; }
  };
}

export function hardBrakeBody(state) {
  const until = state && state.cycleEnd ? ` until the cycle resets at ${state.cycleEnd}` : '';
  return {
    error: `Automated WorkerBee reads and publishes are paused at ${EGRESS_HARD_BRAKE_PERCENT}% of this cycle's database bandwidth${until}. Member apps are not affected.`,
    code: EGRESS_HARD_BRAKE_CODE,
    percentUsed: state ? state.percentUsed : null,
    thresholdPercent: EGRESS_HARD_BRAKE_PERCENT,
    cycleEnd: state ? state.cycleEnd || null : null,
    firstTrippedAt: state ? state.firstTrippedAt || null : null,
    firstTrippedBytes: state ? state.firstTrippedBytes ?? null : null,
    firstTrippedPercent: state ? state.firstTrippedPercent ?? null : null
  };
}
