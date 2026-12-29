import { timingSafeEqual } from 'node:crypto';
import { authenticatedAdmin, json } from './_lib/security.js';
import { mailchimpRequest } from './_lib/workerbee-mailchimp.js';
import { readJsonWithBytes, recordResponseBytes, recordSecretRead, createCycleEvaluator, hardBrakeBody, recordBrakeTripOnce, EGRESS_BRAKE_TRIPPED_EVENT } from './_lib/egress-budget.js';

export { EGRESS_BRAKE_TRIPPED_EVENT };
import cmoQuestionsHandler from './_lib/cmo-questions.js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';

const EGRESS_MIN_RECORDED_BYTES = 1024;

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function bearerToken(req) {
  const value = String(req.headers.authorization || '');
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}

async function authorize(req) {
  const supplied = String(req.headers['x-workerbee-secret'] || '');
  const internalSecret = process.env.WORKERBEE_STUDIO_SECRET;
  const chatgptSecret = process.env.WORKERBEE_CHATGPT_SECRET;
  if (internalSecret && internalSecret.length >= 32 && safeEqual(supplied, internalSecret)) {
    return { serverSecret: internalSecret, token: SUPABASE_ANON_KEY };
  }
  if (internalSecret && internalSecret.length >= 32 && chatgptSecret && chatgptSecret.length >= 32 && safeEqual(supplied, chatgptSecret)) {
    return { serverSecret: internalSecret, token: SUPABASE_ANON_KEY, compact: true };
  }
  const admin = await authenticatedAdmin(req);
  return admin ? { serverSecret: null, token: bearerToken(req) } : null;
}

async function rpc(name, body, token) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`WorkerBee database request failed (${response.status}): ${detail.slice(0, 240)}`);
  }
  const { data, bytes } = await readJsonWithBytes(response);
  // WBR-458: the Dashboard's reads are among the biggest in the project, so they
  // count. David's own token carries the event. The anon key is not a member, so
  // a secret caller's read is recorded by the server's own ledger writer (WBR-444).
  // Exactly one branch runs, and neither can fail the read.
  if (token !== SUPABASE_ANON_KEY) {
    if (bytes >= EGRESS_MIN_RECORDED_BYTES) {
      await recordResponseBytes({ supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, userToken: token, route: 'workerbee-api', reader: name, bytes });
    }
  } else {
    await recordSecretRead({ supabaseUrl: SUPABASE_URL, reader: name, bytes, minBytes: EGRESS_MIN_RECORDED_BYTES });
  }
  return data;
}

// WBR-444, 2026-12-24. Page-scoped reads: each Studio page asks for only the
// rows it renders. They need the 2026-12-24 egress-shrink migration; until it
// is applied the database answers "unknown profile" (22023) or "no function"
// (404), and the page gets the full read exactly as before.
export const PAGE_VIEWS = new Set(['dashboard', 'todo', 'analytics', 'momentum300', 'clients', 'journal']);

function missingReader(error) {
  const message = String(error && error.message || error);
  return message.includes('"code":"22023"') || message.includes('PGRST202') || message.includes('failed (404)');
}

// The brake reads one small SQL aggregate, cached per warm function. The first
// time a fresh read finds the brake on with no first trip yet this cycle, it
// writes one studio_egress_brake_tripped receipt with the service key (WBR-444).
export const brakeTripsRecorded = new Set();
export const cycleEvaluator = createCycleEvaluator({
  read: () => rpc('workerbee_egress_cycle_summary', { p_server_secret: process.env.WORKERBEE_STUDIO_SECRET || null }, SUPABASE_ANON_KEY),
  onEvaluated: state => recordBrakeTripOnce({
    supabaseUrl: SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    state,
    recorded: brakeTripsRecorded
  })
});

// Only automated tooling holding the server secret is ever braked, and only on
// its heavy reads and its publishes. David's signed-in pages carry his own
// token and serverSecret null, so they never reach the brake.
const PUBLISH_ACTIONS = new Set(['create_update', 'update_update', 'create_journal', 'update_journal']);

async function brakeRefusal(res, auth) {
  if (!auth.serverSecret) return null;
  const state = await cycleEvaluator.evaluate();
  return state.brake ? json(res, 429, hardBrakeBody(state)) : null;
}

const TASK_TITLE_MAX = 8000;

function cleanText(value, max = 500, required = false) {
  const text = String(value == null ? '' : value).trim().slice(0, max);
  if (required && !text) throw new Error('A title is required.');
  return text || null;
}

function cleanUrl(value) {
  const text = cleanText(value, 1000);
  if (!text) return null;
  const parsed = new URL(text);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Source links must use http or https.');
  return parsed.toString();
}

const ACTIONS = new Set([
  'create_section', 'update_section', 'create_task', 'update_task', 'delete_task', 'restore_task',
  'create_item_note', 'create_task_note', 'acknowledge_task_note',
  'update_client_plan', 'create_client_change', 'create_client_note', 'acknowledge_client_note',
  'set_client_archive', 'set_client_order', 'link_task_client',
  'create_update', 'update_update', 'create_journal', 'update_journal', 'mark_viewed',
  'reorder_outcomes', 'upsert_client', 'upsert_event', 'upsert_product'
]);
// WBR-347. `urgent` and `important` are the quadrant, and both are tri-state:
// true, false, or absent meaning nobody has decided yet. `routed_at` is
// deliberately not here. It is stamped inside workerbee_mutate by the act of
// deciding, so a caller cannot claim an item was routed without saying which
// quadrant it went into.
const TASK_FIELDS = new Set(['id', 'title', 'section_id', 'sort_order', 'status', 'owner', 'due_date', 'follow_up_date', 'work_area', 'source_url', 'urgent', 'important']);
const CLIENT_MUTATION_FIELDS = new Set(['id', 'task_id', 'stable_key', 'body', 'living_plan', 'expected_plan_version', 'summary', 'changed', 'uncertainty', 'source_url', 'source_transcript_id', 'archived', 'display_order', 'client_key']);
// A note carries nothing but the task it belongs to and the words. `author` is
// derived inside workerbee_mutate from the call itself, never from the payload,
// so a note cannot claim to be David's because a caller said so.
const ITEM_NOTE_FIELDS = new Set(['id', 'task_id', 'update_id', 'body']);
const UPDATE_FIELDS = new Set(['id', 'kind', 'title', 'body', 'status', 'action_id', 'due_at', 'metadata']);
const JOURNAL_FIELDS = new Set(['id', 'entry_date', 'category', 'title', 'body', 'fingerprint', 'status', 'evidence', 'reopening_condition', 'metadata']);
const SECTION_FIELDS = new Set(['id', 'title', 'sort_order', 'archived_at']);
const OPERATING_FIELDS = new Set([
  'ids', 'stable_key', 'name', 'family', 'relationship_status', 'current_focus', 'next_meeting_at',
  'follow_up_date', 'nearest_deadline', 'transcript_status', 'commitments', 'drive_url', 'client_thread_url',
  'living_plan_url', 'event_type', 'status', 'starts_at', 'ends_at', 'current_milestone', 'next_action',
  'registration_url', 'meeting_url', 'source_url', 'priority', 'current_objective', 'last_meaningful_change_at',
  'next_review_date', 'next_improvement', 'important_risk', 'route_url', 'repository_url', 'roadmap_url', 'metadata'
]);

function pick(input, fields) {
  return Object.fromEntries(Object.entries(input || {}).filter(([key]) => fields.has(key)));
}

function sanitize(action, input) {
  let payload;
  if (action === 'reorder_outcomes' || action.startsWith('upsert_')) payload = pick(input, OPERATING_FIELDS);
  else if (action.includes('client') || action === 'link_task_client') payload = pick(input, CLIENT_MUTATION_FIELDS);
  else if (action.includes('section')) payload = pick(input, SECTION_FIELDS);
  else if (action.includes('item_note') || action.includes('task_note')) payload = pick(input, ITEM_NOTE_FIELDS);
  else if (action.includes('task')) payload = pick(input, TASK_FIELDS);
  else if (action.includes('journal')) payload = pick(input, JOURNAL_FIELDS);
  else if (action.includes('update')) payload = pick(input, UPDATE_FIELDS);
  else payload = { surface: input.surface === 'todo' ? 'todo' : 'dashboard' };

  if ('title' in payload) {
    // David, 2026-12-12: Todo notes were silently cut at 500 characters, so the
    // end of his instructions never reached any lane. Task titles now hold up
    // to 8000 characters, and anything longer is refused with a message rather
    // than trimmed, so nothing he writes is ever lost without him seeing it.
    const max = action.includes('section') ? 120 : action.includes('task') ? TASK_TITLE_MAX : 300;
    const raw = String(payload.title == null ? '' : payload.title).trim();
    if (action.includes('task') && raw.length > max) throw new Error(`That ToDo is ${raw.length} characters; the limit is ${max}. Nothing was saved, so split it into two.`);
    payload.title = cleanText(payload.title, max, true);
  }
  if (action === 'create_item_note' || action === 'create_task_note') {
    payload.task_id = cleanText(payload.task_id, 64);
    payload.update_id = cleanText(payload.update_id, 64);
    if (Boolean(payload.task_id) === Boolean(payload.update_id)) throw new Error('A note has to belong to exactly one ToDo item.');
    payload.body = cleanText(payload.body, 4000);
    if (!payload.body) throw new Error('A note needs something written in it.');
  }
  if (action === 'acknowledge_task_note') {
    payload.id = cleanText(payload.id, 64);
    if (!payload.id) throw new Error('Acknowledging a note needs the note.');
  }
  if (action === 'create_client_note') {
    payload.stable_key = cleanText(payload.stable_key, 120, true);
    payload.body = cleanText(payload.body, 4000, true);
  }
  if (action === 'update_client_plan') {
    payload.stable_key = cleanText(payload.stable_key, 120, true);
    payload.expected_plan_version = Number(payload.expected_plan_version);
    if (!Number.isInteger(payload.expected_plan_version) || payload.expected_plan_version < 1) throw new Error('Reload this client before saving the plan.');
    if (!payload.living_plan || typeof payload.living_plan !== 'object' || Array.isArray(payload.living_plan)) throw new Error('A Living Plan needs its five sections.');
    const allowed = ['currentGoal', 'clientCommitments', 'davidSupport', 'nextStep', 'nextSessionAgenda', 'privateSummary'];
    payload.living_plan = Object.fromEntries(allowed.map((key) => [key, cleanText(payload.living_plan[key], 8000) || '']));
  }
  if (action === 'create_client_change') {
    payload.stable_key = cleanText(payload.stable_key, 120, true);
    payload.summary = cleanText(payload.summary, 1200, true);
    payload.changed = cleanText(payload.changed, 4000);
    payload.uncertainty = cleanText(payload.uncertainty, 2000);
    payload.source_url = cleanUrl(payload.source_url);
    payload.source_transcript_id = cleanText(payload.source_transcript_id, 200);
  }
  if (action === 'acknowledge_client_note') payload.id = cleanText(payload.id, 64, true);
  if (action === 'set_client_archive' || action === 'set_client_order') {
    payload.stable_key = cleanText(payload.stable_key, 120, true);
    if (action === 'set_client_archive') payload.archived = Boolean(payload.archived);
    if (action === 'set_client_order') payload.display_order = Number(payload.display_order);
  }
  if (action === 'link_task_client') {
    payload.task_id = cleanText(payload.task_id, 64, true);
    payload.client_key = cleanText(payload.client_key, 120);
  }
  if (action === 'create_journal' || (action === 'update_journal' && 'body' in payload)) payload.body = cleanText(payload.body, 30000, true);
  if (action === 'create_update' || action === 'update_update') {
    if ('body' in payload) payload.body = cleanText(payload.body, 10000) || '';
  }
  // A quadrant flag is a decision, so only a real boolean counts as one. Null
  // clears it back to undecided, and anything else is refused rather than
  // quietly coerced into a `false` that reads on the page as "not important".
  for (const flag of ['urgent', 'important']) {
    if (!(flag in payload)) continue;
    const value = payload[flag];
    if (value === null || value === '') { payload[flag] = null; continue; }
    if (typeof value === 'boolean') continue;
    if (value === 'true' || value === 'false') { payload[flag] = value === 'true'; continue; }
    throw new Error(`${flag} has to be true, false, or null for undecided.`);
  }
  if ('source_url' in payload) payload.source_url = cleanUrl(payload.source_url);
  if ('sort_order' in payload) payload.sort_order = Number(payload.sort_order) || 0;
  if ('metadata' in payload && (!payload.metadata || typeof payload.metadata !== 'object' || Array.isArray(payload.metadata))) payload.metadata = {};
  if (action === 'reorder_outcomes') {
    if (!Array.isArray(payload.ids) || payload.ids.length > 3 || payload.ids.some(id => typeof id !== 'string')) throw new Error('A valid outcome order is required.');
  }
  if (action.startsWith('upsert_')) {
    payload.stable_key = cleanText(payload.stable_key, 120, true);
    if ('name' in payload) payload.name = cleanText(payload.name, 160, true);
  }
  return payload;
}

function excerpt(value, max = 900) {
  const text = String(value || '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function compactChatGPTState(result) {
  return {
    generatedAt: result.generatedAt,
    readState: result.readState,
    tasks: (result.tasks || []).filter(item => !item.deleted_at).slice(0, 8).map(item => pick(item, new Set([
      'id', 'title', 'status', 'owner', 'due_date', 'follow_up_date', 'work_area'
    ]))),
    clients: (result.clients || []).filter(item => !item.archived_at).slice(0, 12).map(item => pick(item, new Set([
      'id', 'name', 'relationship_status', 'current_focus', 'next_meeting_at', 'follow_up_date', 'nearest_deadline'
    ]))),
    events: (result.events || []).filter(item => !item.archived_at).slice(0, 12).map(item => pick(item, new Set([
      'id', 'title', 'event_type', 'status', 'starts_at', 'ends_at', 'next_action'
    ]))),
    products: (result.products || []).filter(item => !item.archived_at).slice(0, 12).map(item => pick(item, new Set([
      'id', 'name', 'status', 'priority', 'current_objective', 'next_improvement', 'important_risk'
    ]))),
    updates: (result.updates || []).slice(0, 5).map(item => ({
      id: item.id, kind: item.kind, title: item.title, status: item.status, due_at: item.due_at,
      body: excerpt(item.body, 140)
    })),
    journal: (result.journal || []).slice(0, 2).map(item => ({
      id: item.id, entry_date: item.entry_date, category: item.category, title: item.title,
      status: item.status, body: excerpt(item.body, 120)
    }))
  };
}

export function hubScoreSummary(result) {
  const artifact = (result.updates || []).find((row) => row.metadata?.momentum_hub_artifact)?.metadata.momentum_hub_artifact;
  const allowed = new Set(['storysculpt', 'nsn', 'boardroom', 'certainty']);
  return { apps: (artifact?.apps || []).filter((app) => allowed.has(app.key)).map((app) => {
    const values = ['PASS', 'PART', 'FAIL', 'N/A'].map((key) => app.lastScore?.[key]);
    const valid = values.every((n) => Number.isInteger(n) && n >= 0) && values.reduce((a, b) => a + b, 0) === 300;
    return { key: app.key, lastScoredAt: app.lastScoredAt || null,
      tally: valid ? Object.fromEntries(['PASS', 'PART', 'FAIL', 'N/A'].map((key, i) => [key, values[i]])) : null };
  }) };
}

async function certaintyWeek(token) {
  // certainty_admin_week (2026-10-22 migration) refuses anyone but an admin and
  // returns only when, how, a first name and the calendar state.
  try {
    const sessions = await rpc('certainty_admin_week', {}, token);
    const seats = await rpc('certainty_seat_status', {}, token);
    return { ok: true, checkedAt: new Date().toISOString(), seats, sessions: Array.isArray(sessions) ? sessions : [] };
  } catch (error) {
    return { ok: false, error: String(error.message || error).slice(0, 160), sessions: [] };
  }
}

// David's latest ring vitals. The ring app on his Mac posts them with the bridge
// secret; only his signed-in Dashboard reads them. The ChatGPT secret does neither.
const RING_KINDS = ['hr', 'spo2', 'hrv', 'stress', 'bp'];

export function cleanRingVitals(input) {
  const source = input && typeof input === 'object' ? input : {};
  const number = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const latest = {};
  for (const kind of RING_KINDS) {
    const row = source.latest?.[kind];
    if (number(row?.value) === null || number(row?.t) === null) continue;
    latest[kind] = { value: row.value, t: row.t };
    if (number(row.dia) !== null) latest[kind].dia = row.dia;
  }
  const m = source.measure;
  const measure = m && RING_KINDS.includes(m.kind)
    ? { kind: m.kind, status: 'running', value: null, started: number(m.started) || 0, limit: number(m.limit) || 60 }
    : null;
  return {
    connected: source.connected === true, charging: source.charging === true, measure, latest,
    battery: number(source.battery), steps: number(source.steps), distance: number(source.distance)
  };
}

// One batch of David's timed readings for his private history.
export function cleanRingReadings(input) {
  const now = Date.now() / 1000;
  return (Array.isArray(input) ? input : []).slice(0, 500).flatMap(row => {
    const ok = row && (RING_KINDS.includes(row.kind) || row.kind === 'steps' || row.kind === 'sleep')
      && Number.isFinite(row.value) && Number.isFinite(row.t) && row.t > 1577836800 && row.t < now + 86400;
    if (!ok) return [];
    // WBR-555. A sleep stretch: t is its start, value its end, dia the ring's stage code.
    if (row.kind === 'sleep') {
      const span = row.value - row.t;
      return [1, 2, 3, 4].includes(row.dia) && span > 0 && span <= 43200
        ? [{ kind: 'sleep', t: row.t, value: row.value, dia: row.dia }] : [];
    }
    return [{ kind: row.kind, t: row.t, value: row.value, ...(Number.isFinite(row.dia) ? { dia: row.dia } : {}) }];
  });
}

export default async function handler(req, res) {
  // WBR-464. /api/cmo-questions rewrites here so the Hobby plan stays at 12
  // functions. The CMO handler does its own check (signed-in CMO_EMAILS
  // account, read-only cmo-questions profile) and never reaches David's
  // authorize() path or the bootstrap below.
  if (req.query?.channel === 'cmo-questions') return cmoQuestionsHandler(req, res);
  if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Method not allowed.' });
  const auth = await authorize(req);
  if (!auth) return json(res, 403, { error: 'This private workspace is only available to David.' });
  try {
    if (req.query?.channel === 'mailchimp') {
      const input = req.method === 'GET' ? { method: 'GET', path: '/' } : req.body;
      const response = await mailchimpRequest(input);
      return json(res, response.status, response.body);
    }
    if (req.method === 'GET') {
      // Same admin authorization, only four score summaries cross the wire.
      // Never send private client plans, journal entries, or the 1,200 rows to
      // a Hub home card. Morning's normal publication keeps this source fresh.
      if (req.query?.view === 'hub-scores') {
        const scores = await rpc('workerbee_read_json', { p_profile: 'hub-scores', p_server_secret: auth.serverSecret }, auth.token);
        return json(res, 200, hubScoreSummary(scores));
      }
      // This week's Certainty bookings for the Dashboard, read live so the
      // panel can never show a stale copy (David, 2026-10-22). David's own
      // token; the database function checks he is the admin.
      if (req.query?.view === 'certainty-week') return json(res, 200, await certaintyWeek(auth.token));
      if (req.query?.view === 'ring') {
        if (auth.compact) return json(res, 403, { error: 'Ring vitals are only for the Dashboard.' });
        return json(res, 200, await rpc('workerbee_ring', { p_vitals: null, p_server_secret: auth.serverSecret }, auth.token) || {});
      }
      if (req.query?.view === 'ring-history') {
        if (auth.compact) return json(res, 403, { error: 'Ring vitals are only for the Dashboard.' });
        const days = Number.parseInt(req.query.days, 10) || 30;
        return json(res, 200, await rpc('workerbee_ring_history', { p_rows: null, p_days: days, p_server_secret: auth.serverSecret }, auth.token));
      }
      // Never braked: this is how a run learns the brake is on.
      if (req.query?.view === 'egress-status') {
        if (auth.compact) return json(res, 403, { error: 'Egress status is only for WorkerBee and the Dashboard.' });
        return json(res, 200, await cycleEvaluator.evaluate());
      }
      const pageView = PAGE_VIEWS.has(req.query?.view) ? req.query.view : null;
      const refused = await brakeRefusal(res, auth);
      if (refused) return refused;
      // WBR-444, 2026-12-28. The Board gate's own read: seven fields of the
      // rows js/panels.mjs can show, about 40 KB. Until its migration is
      // applied it falls back to the todo view (1 MB), never the 3.4 MB bootstrap.
      if (req.query?.view === 'board-check' && !auth.compact) {
        try {
          return json(res, 200, await rpc('workerbee_board_check_json', { p_server_secret: auth.serverSecret }, auth.token));
        } catch (error) {
          if (!missingReader(error)) throw error;
        }
        const page = await rpc('workerbee_read_json', { p_profile: 'todo', p_server_secret: auth.serverSecret }, auth.token);
        return json(res, 200, { ...page, _view: 'todo' });
      }
      if (pageView) {
        try {
          const page = await rpc('workerbee_read_json', { p_profile: pageView, p_server_secret: auth.serverSecret }, auth.token);
          return json(res, 200, { ...page, _view: pageView });
        } catch (error) {
          if (!missingReader(error)) throw error;
        }
      }
      const result = await rpc('workerbee_bootstrap_json', { p_server_secret: auth.serverSecret }, auth.token);
      if (pageView && !auth.compact) return json(res, 200, { ...result, _view: 'full' });
      return json(res, 200, auth.compact ? compactChatGPTState(result) : result);
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || '');
    if (action === 'ring_vitals') {
      if (!auth.serverSecret || auth.compact) return json(res, 403, { error: 'Only the ring app can save vitals.' });
      await rpc('workerbee_ring', { p_vitals: cleanRingVitals(body.payload), p_server_secret: auth.serverSecret }, auth.token);
      return json(res, 200, { result: { saved: true } });
    }
    if (action === 'ring_history') {
      if (!auth.serverSecret || auth.compact) return json(res, 403, { error: 'Only the ring app can save vitals.' });
      const rows = cleanRingReadings(body.payload?.readings);
      return json(res, 200, { result: await rpc('workerbee_ring_history', { p_rows: rows, p_server_secret: auth.serverSecret }, auth.token) });
    }
    if (!ACTIONS.has(action)) return json(res, 400, { error: 'Unknown WorkerBee action.' });
    if (PUBLISH_ACTIONS.has(action)) {
      const refused = await brakeRefusal(res, auth);
      if (refused) return refused;
    }
    // WBR-336. `mark_viewed` records that David has seen the board, and the
    // Dashboard's "new since your last visit" marker is computed from it. A
    // caller holding the server secret is a run, not David, so letting it
    // through means a run that opens the page to check it also spends the
    // window it is checking. That is how the empty progress panel stayed
    // invisible to me and not to him. Refuse, rather than attribute a machine's
    // read to a person.
    if (action === 'mark_viewed' && auth.serverSecret) {
      return json(res, 200, { result: { skipped: 'mark_viewed is David\u2019s, not a run\u2019s.' } });
    }
    const payload = sanitize(action, body.payload || {});
    const operatingAction = action === 'reorder_outcomes' || action.startsWith('upsert_');
    const noteAction = action.includes('item_note') || action.includes('task_note');
    const clientAction = action.includes('client') || action === 'link_task_client';
    const mutation = clientAction ? 'workerbee_client_mutate' : noteAction ? 'workerbee_note_mutate' : operatingAction ? 'workerbee_operating_mutate' : 'workerbee_mutate';
    const result = await rpc(mutation, { p_action: action, p_payload: payload, p_server_secret: auth.serverSecret }, auth.token);
    return json(res, 200, { result });
  } catch (error) {
    console.error('WorkerBee API error:', error);
    const message = error.message || 'WorkerBee could not save that change.';
    // WBR-530: a refused note target is the caller's to fix, not a server fault.
    const status = message.includes('changed while you were editing') ? 409
      : message.includes('"code":"P0002"') ? 404
      : message.includes('"code":"22023"') ? 400
      : 500;
    return json(res, status, { error: message });
  }
}
