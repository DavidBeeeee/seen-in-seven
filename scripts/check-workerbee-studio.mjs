import assert from 'node:assert/strict';
import fs from 'node:fs';
import workerbeeHandler, { hubScoreSummary, cleanRingVitals, cleanRingReadings, cycleEvaluator, PAGE_VIEWS, brakeTripsRecorded, EGRESS_BRAKE_TRIPPED_EVENT } from '../api/workerbee.js';
import vm from 'node:vm';

const scoreProjection = hubScoreSummary({ journal: [{ body: 'private' }], clients: [{ name: 'private' }], updates: [{ metadata: { momentum_hub_artifact: { apps: [
  { key: 'storysculpt', lastScoredAt: '2026-10-08T11:45:00Z', lastScore: { PASS: 104, PART: 143, FAIL: 42, 'N/A': 11 }, privateNote: 'private' },
  { key: 'nsn', lastScore: { PASS: 999 } }, { key: 'unrelated', lastScore: {} }
] } } }] });
assert.equal(scoreProjection.apps.length, 2);
assert.equal(scoreProjection.apps[0].tally.PASS, 104);
assert.equal(scoreProjection.apps[1].tally, null);
assert.doesNotMatch(JSON.stringify(scoreProjection), /private|unrelated|journal|clients/);
assert.deepEqual(hubScoreSummary({}), { apps: [] });

// Execute the API branches: a small response after a full DB download does not
// save Supabase egress. Each small view must skip bootstrap altogether.
const priorFetch = globalThis.fetch;
const priorSecret = process.env.WORKERBEE_STUDIO_SECRET;
process.env.WORKERBEE_STUDIO_SECRET = 'test-only-secret-not-a-real-credential-1234';
try {
  for (const [view, expected] of [['certainty-week', 'certainty_admin_week'], ['hub-scores', 'workerbee_read_json']]) {
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => expected === 'workerbee_read_json' ? {updates: []} : [] };
    };
    const res = { setHeader() {}, status(code) { assert.equal(code,200); return this; }, json(body) { return body; } };
    await workerbeeHandler({ method:'GET', query:{view}, headers:{'x-workerbee-secret':process.env.WORKERBEE_STUDIO_SECRET} },res);
    assert.equal(calls.length,view === 'certainty-week' ? 2 : 1);
    if (view === 'certainty-week') assert.ok(calls[1].url.endsWith('/rpc/certainty_seat_status'));
    assert.ok(calls[0].url.endsWith(`/rpc/${expected}`));
    if (view === 'hub-scores') assert.equal(calls[0].body.p_profile,'hub-scores');
  }
} finally {
  globalThis.fetch = priorFetch;
  if (priorSecret === undefined) delete process.env.WORKERBEE_STUDIO_SECRET;
  else process.env.WORKERBEE_STUDIO_SECRET = priorSecret;
}

const scoreLines = [];
let scoreFetches = 0;
const homeContext = vm.createContext({ Intl, Date, EEEStudio: { initialize() {} },
  document: { querySelector: () => ({ closest: () => ({ appendChild: (node) => scoreLines.push(node) }) }), createElement: () => ({ setAttribute() {} }) },
  fetch: async () => { scoreFetches++; return { ok: true, json: async () => ({ apps: scoreProjection.apps }) }; }
});
vm.runInContext(fs.readFileSync(new URL('../js/eee.js', import.meta.url), 'utf8'), homeContext);
await homeContext.renderHubScoreDates({ is_admin: false }, {});
assert.equal(scoreFetches, 0, 'Member home must not fetch private audit data.');
await homeContext.renderHubScoreDates({ is_admin: true }, { access_token: 'fixture-only' });
assert.equal(scoreLines.length, 4);
assert.doesNotMatch(scoreLines[0].textContent, /partial/, 'PART was retired into FAIL on 2026-10-21; the Hub must not print a partial count.');
assert.match(scoreLines[0].textContent, /Oct 8, 2026: 104 pass, 185 fail, 11 N\/A/);
assert.match(scoreLines[1].textContent, /no verified published score/);
homeContext.fetch = async () => ({ ok: false });
await homeContext.renderHubScoreDates({ is_admin: true }, { access_token: 'fixture-only' });
assert.match(scoreLines[4].textContent, /audit unavailable/);

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const migration = read('supabase_migrations/2026-08-10-add-private-workerbee-studio.sql');
const privateApiMigration = read('supabase_migrations/2026-08-10-add-workerbee-private-api.sql');
const operatingMigration = read('supabase_migrations/2026-08-10-add-workerbee-operating-modules.sql');
const diagnosticMigration = read('supabase_migrations/2026-08-11-allow-workerbee-diagnostic-updates.sql');
const itemNotesMigration = read('supabase_migrations/2026-09-14-generalize-workerbee-item-notes.sql');
const clientWorkspaceMigration = read('supabase_migrations/2026-09-24-workerbee-client-workspace.sql');
const clientPlanContinuityMigration = read('supabase_migrations/2026-09-24-workerbee-client-plan-continuity.sql');
const api = read('api/workerbee.js');
const client = read('js/workerbee.js');
const dashboard = read('dashboard.html');
const todo = read('todo.html');
const analytics = read('analytics.html');
const vercel = JSON.parse(read('vercel.json'));
const momentumHubImages = [
  '1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg',
  '6.jpg', '7.jpg', '8.jpg', '9.jpg', '10.jpg',
  'boardroom-perspectives.jpg', 'certainty-app.jpg',
  'certainty-session.jpg', 'creator-economy.jpg', 'david-portrait.jpg',
  'decision-branches.jpg', 'expertise-paths.jpg', 'first-week.jpg',
  'hero-momentum.jpg', 'hub-home.jpg', 'it-works.jpg',
  'jenny-evening.jpg', 'momentum-month.jpg', 'navigator-output.jpg',
  'session-calendar.jpg', 'storysculpt-flow.jpg', 'value-stack.jpg',
  'waiting-cost.jpg', 'who-its-for.jpg',
];

for (const table of ['workerbee_sections', 'workerbee_tasks', 'workerbee_updates', 'workerbee_journal', 'workerbee_read_state', 'workerbee_change_history']) {
  assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`), `${table} must enable RLS.`);
  assert.match(migration, new RegExp(`revoke all on table public\\.${table} from anon, authenticated`), `${table} must deny direct browser grants.`);
  assert.match(migration, new RegExp(`on public\\.${table} for all to anon, authenticated using \\(false\\) with check \\(false\\)`), `${table} needs a deny policy.`);
}

for (const table of ['workerbee_clients', 'workerbee_events', 'workerbee_products']) {
  assert.match(operatingMigration, new RegExp(`alter table public\.${table} enable row level security`), `${table} must enable RLS.`);
  assert.match(operatingMigration, new RegExp(`revoke all on table public\.${table} from anon, authenticated`), `${table} must deny direct browser grants.`);
}

assert.match(api, /authenticatedAdmin\(req\)/, 'The API must verify David through the existing admin boundary.');
assert.match(api, /WORKERBEE_STUDIO_SECRET/, 'The provider-neutral bridge must use a server-only secret.');
assert.match(api, /WORKERBEE_CHATGPT_SECRET/, 'The private ChatGPT Action must use a dedicated secret rather than sharing the internal Studio secret.');
assert.match(api, /serverSecret: internalSecret/, 'The dedicated ChatGPT Action secret must never be forwarded to the database authorizer.');
assert.match(api, /workerbee_bootstrap/, 'Reads must use the narrow WorkerBee database function.');
assert.match(api, /workerbee_mutate/, 'Writes must use the narrow WorkerBee database function.');
assert.match(api, /workerbee_note_mutate/, 'Notes on either ToDo item type must use the narrow note function.');
assert.match(api, /workerbee_client_mutate/, 'Private client workspace writes must use their narrow mutation function.');
// WBR-444, 2026-12-25: the one exception is the optional brake-trip receipt,
// which writes a single logs row the same way the egress warning receipt does.
// Nothing requires the key: without it no receipt is written and every read,
// write and the brake itself behave exactly as before. No read or mutation and
// no authorization path may ever see it.
{
  const masterKey = /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY/g;
  const uses = [...api.matchAll(masterKey)].map(m => m.index);
  const receipt = api.indexOf('onEvaluated: state => recordBrakeTripOnce({');
  const receiptEnd = api.indexOf('})', receipt);
  assert(receipt > 0 && receiptEnd > receipt, 'the brake-trip receipt is wired in one place');
  assert(uses.length === 2 && uses.every(at => at > receipt && at < receiptEnd), 'The WorkerBee API must not require a database master key; only the optional brake-trip receipt may read it.');
  const authorizeFn = api.slice(api.indexOf('async function authorize('), api.indexOf('async function rpc('));
  const rpcFn = api.slice(api.indexOf('async function rpc('), api.indexOf('// WBR-444, 2026-12-24. Page-scoped reads'));
  assert.doesNotMatch(authorizeFn + rpcFn, masterKey, 'authorization and every database read or mutation stay on the member or anon key.');
}
assert.doesNotMatch(client, /SERVICE_ROLE|SUPABASE_SECRET|WORKERBEE_STUDIO_SECRET/, 'No server credential may enter browser code.');
assert.match(client, /onAuthStateChange[\s\S]*setTimeout\(\(\) => (activate|handleSession)\(/, 'Auth hydration must leave the Supabase callback before database work.');
// WBR-444: a token refresh or tab focus must not reload the ~4 MB state.
assert.match(client, /function handleSession\(nextSession\)[\s\S]*userId === activeUserId[\s\S]*session = nextSession;\s*return;[\s\S]*activate\(nextSession\)/, 'The Dashboard reloads state only when the signed-in user changes.');
assert.doesNotMatch(client, /\.innerHTML\s*=/, 'WorkerBee client rendering must not inject untrusted HTML.');
assert.match(todo, /data-workerbee-surface="todo"/, '/todo must use the focused todo surface.');
assert.match(analytics, /data-workerbee-surface="analytics"/, '/analytics must remain a first-class WorkerBee surface.');
assert.match(analytics, /id="analytics-chart"/, '/analytics must retain its delivery chart.');
assert.match(analytics, /id="analytics-demerits"/, '/analytics must retain the demerit ledger.');
for (const page of [dashboard, todo, analytics]) assert.match(page, /href="\/analytics"/, 'Every WorkerBee surface must link to Analytics.');
assert.doesNotMatch(todo, /Needs David|Journal|deadlines|progress/i, '/todo must not become a dashboard.');
// David-facing decisions live on /todo's DavidBee tab now (David, 2026-10-22).
assert.match(dashboard, /id="journal"/, 'Journal must live inside /dashboard.');
assert.match(dashboard, /id="lessons-link" href="https:\/\/github\.com\/DavidBeeeee\/WorkerBee\/blob\/master\/state\/LESSONS_LEARNED\.md"/, 'David must have a full readable Lessons link beside Journal.');
assert.doesNotMatch(client, /journalView|toggle-lessons/, 'Lessons must not become a filtered view of the personal Journal.');
assert.match(client, /journalExpanded \? state\.journal\.slice\(0, 20\)/, 'Journal View all must remain available.');
// David, 2026-10-22: the Dashboard is lean. Clients live on /todo's Clients tab,
// and every panel left on /dashboard is dated by a real system.
assert.doesNotMatch(dashboard, /Clients and meetings|Three outcomes|Needs David|Commitments and deadlines|Phase 7|Phase 8/, 'Retired Dashboard panels must not come back.');
assert.match(dashboard, /id="this-week"/, 'The Dashboard carries the This week panel.');
assert.match(client, /view=certainty-week/, 'This week reads Certainty bookings live.');
assert.match(client, /reorder_outcomes/, 'Daily outcomes must be directly reorderable.');
assert.match(client, /setOutcomeStatus/, 'Daily outcomes must support direct status changes.');
assert.match(client, /itemThread\(item, \{ update_id: item\.id \}\)/, 'Published Board cards must expose the same instruction thread as editable tasks.');
assert.match(client, /itemThread\(task, \{ task_id: task\.id \}\)/, 'Editable tasks must retain their instruction thread.');
assert.ok(dashboard.indexOf('id="this-week"') < dashboard.indexOf('aria-label="WorkerBee operating health and grade"'), 'Health and grade must sit below the primary business dashboard.');
const ringVitals = fs.readFileSync(new URL('../js/ring-vitals.js', import.meta.url), 'utf8');
assert.ok(dashboard.indexOf('id="health-lights"') < dashboard.indexOf('id="ring-vitals"') && dashboard.indexOf('id="ring-vitals"') < dashboard.indexOf('panel grade-panel'), 'Ring vitals sit below the WorkerBee vitals, inside operating health.');
assert.doesNotMatch(ringVitals, /fetch\(|supabase|\.innerHTML/, 'The ring panel reads only through the private WorkerBee client.');
const ringMigration = read('supabase_migrations/2026-12-10-workerbee-ring-vitals.sql');
assert.match(ringMigration, /enable row level security/, 'Ring vitals must retain RLS.');
assert.match(ringMigration, /revoke all on table public\.workerbee_ring_vitals from public, anon, authenticated/, 'Ring vitals must deny direct table access.');
assert.match(ringMigration, /if not public\.workerbee_authorized\(p_server_secret\)/, 'Ring vitals must use the WorkerBee authorization.');
const ringHistory = read('supabase_migrations/2026-12-10-workerbee-ring-history.sql');
assert.match(ringHistory, /enable row level security/, 'Ring history must retain RLS.');
assert.match(ringHistory, /revoke all on table public\.workerbee_ring_readings from public, anon, authenticated/, 'Ring history must deny direct table access.');
assert.match(ringHistory, /if not public\.workerbee_authorized\(p_server_secret\)/, 'Ring history must use the WorkerBee authorization.');
assert.match(api, /action === 'ring_history'[\s\S]{0,60}!auth\.serverSecret \|\| auth\.compact/, 'Only the bridge may save ring history, never the ChatGPT secret.');
assert.deepEqual(cleanRingReadings([{ kind: 'bp', value: 122, dia: 61, t: 1790000000, x: 1 }, { kind: 'evil', value: 1, t: 1790000000 }, { kind: 'hr', value: '9', t: 1790000000 }]),
  [{ kind: 'bp', t: 1790000000, value: 122, dia: 61 }], 'Ring history accepts only known numbers.');
assert.match(api, /action === 'ring_vitals'[\s\S]{0,60}!auth\.serverSecret \|\| auth\.compact/, 'Only the bridge may save ring vitals, never the ChatGPT secret.');
assert.deepEqual(cleanRingVitals({ latest: { hr: { value: 66, t: 5, note: 'x' }, evil: { value: 1, t: 1 }, bp: { value: 122, dia: 61, t: 6 } }, steps: 'many' }),
  { connected: false, charging: false, measure: null, latest: { hr: { value: 66, t: 5 }, bp: { value: 122, t: 6, dia: 61 } }, battery: null, steps: null, distance: null }, 'Ring vitals are reduced to known numbers.');
assert.match(ringVitals, /ws:\/\/127\.0\.0\.1:8770/, 'Ring vitals read only the local ring app.');
assert.match(dashboard, /id="daily-report"/, 'The dashboard must expose a durable same-day morning and afternoon report.');
assert.match(client, /source === 'daily-report'/, 'The dashboard must render the canonical daily report independently of last-visit filtering.');
assert.match(dashboard, /Four-cycle operating reports/, 'The Dashboard must expose both retained four-cycle WorkerBee reports.');
assert.match(dashboard, /Today \+ Yesterday/, 'The retained report window must be unmistakably labeled.');
assert.match(client, /period\.updatedAt/, 'Each Daily Report cycle must render its own timestamp.');
assert.match(client, /function dailyReportUpdates[\s\S]*slice\(0, 2\)/, 'The Dashboard must render both Today and Yesterday rather than only the newest report.');
assert.match(client, /reportDayLabel[\s\S]*Yesterday/, 'The prior report must be labeled Yesterday rather than looking current.');
assert.match(client, /renderReportPeriod\('Moltbook'/, 'The Moltbook fieldwork slot must render independently.');
assert.match(client, /renderReportPeriod\('Late night'/, 'The Late Night build slot must render independently.');
assert.match(client, /Array\.isArray\(period\.publicActions\)/, 'Daily report periods must render their structured public actions.');
assert.match(client, /link\.href = item\.url/, 'Public actions must link to their canonical recorded URL.');
assert.match(client, /noopener noreferrer/, 'Public action links must open without sharing opener access.');
assert.match(client, /function formatDateTime/, 'Dashboard records must share one explicit date and time formatter.');
assert.match(client, /Latest session/, 'Client cards must show when the latest session happened.');
assert.match(client, /Record updated/, 'Dashboard modules must expose when their source record last changed.');
assert.match(diagnosticMigration, /'diagnostic'/, 'The repository must preserve the live diagnostic update kind.');
assert.match(privateApiMigration, /workerbee_authorized/, 'The private API must check the admin session or bridge secret.');
assert.match(privateApiMigration, /extensions\.digest\(coalesce\(p_server_secret/, 'The bridge secret must be compared by digest.');
assert.match(privateApiMigration, /revoke all on function public\.workerbee_bootstrap\(text\) from public/, 'The read function must not retain PUBLIC execution.');
assert.match(privateApiMigration, /revoke all on function public\.workerbee_mutate\(text, jsonb, text\) from public/, 'The write function must not retain PUBLIC execution.');
assert.match(itemNotesMigration, /num_nonnulls\(task_id, update_id\) = 1/, 'Every note must belong to exactly one ToDo item.');
assert.match(itemNotesMigration, /alter table public\.workerbee_task_notes enable row level security/, 'Generalized notes must retain RLS.');
assert.match(itemNotesMigration, /revoke all on table public\.workerbee_task_notes from anon, authenticated/, 'Generalized notes must retain denied direct access.');
assert.match(itemNotesMigration, /revoke all on function public\.workerbee_note_mutate\(text, jsonb, text\) from public, anon, authenticated/, 'The note function must not retain PUBLIC execution.');
assert.match(itemNotesMigration, /where n\.update_id = u\.id/, 'Bootstrap must return Board-item notes with their item.');
assert.match(clientWorkspaceMigration, /alter table public\.workerbee_client_notes enable row level security/, 'Private client notes must retain RLS.');
assert.match(clientWorkspaceMigration, /revoke all on table public\.workerbee_client_notes from anon, authenticated/, 'Client notes must deny direct browser access.');
assert.match(clientWorkspaceMigration, /workerbee_client_mutate/, 'Client workspace mutations need a dedicated, authorized function.');
assert.match(clientWorkspaceMigration, /revoke all on function public\.workerbee_client_mutate\(text, jsonb, text\) from public, anon, authenticated/, 'Client mutations must not retain PUBLIC execution.');
assert.match(clientWorkspaceMigration, /'clients', coalesce/, 'Bootstrap must return the private client workspace in its one authorized read.');
assert.match(clientPlanContinuityMigration, /plan_version integer not null default 1/, 'Client plans need a durable version for safe concurrent saves.');
assert.match(clientPlanContinuityMigration, /workerbee_client_changes enable row level security/, 'Private client changes must retain RLS.');
assert.match(clientPlanContinuityMigration, /revoke all on table public\.workerbee_client_changes from anon, authenticated/, 'Client changes must deny direct browser access.');
assert.match(clientPlanContinuityMigration, /'create_client_change'/, 'Client updates need a dated change action.');
assert.match(clientPlanContinuityMigration, /plan_version = v_expected_version/, 'A stale client-plan save must be refused rather than overwriting current work.');
assert.match(api, /create_client_change/, 'The private API must route dated client changes through the narrow client mutation path.');
assert.match(api, /expected_plan_version/, 'The private API must require an expected version before saving a client plan.');
assert.match(todo, /data-todo-owner="clients"/, 'The Todo page must expose the third private Clients tab.');
assert.match(client, /function renderClientWorkspace/, 'The client tab must render private Living Plans and notes.');
assert.match(client, /link_task_client/, 'New manual Todos must be linkable to a specific client.');
assert.match(client, /Active commitments/, 'Client cards must render structured commitments instead of a second editable checklist.');
assert.match(client, /Waiting and future paths/, 'Held client history must stay visible without inflating active workload.');
assert.match(client, /=== 'active'/, 'Only active commitments may count as active workload.');
assert.match(client, /Recent changes/, 'Client cards must show a dated history of plan-changing evidence.');

const rewriteMap = Object.fromEntries(vercel.rewrites.map(item => [item.source, item.destination]));
assert.equal(rewriteMap['/dashboard'], '/dashboard.html');
assert.equal(rewriteMap['/todo'], '/todo.html');
assert.equal(rewriteMap['/analytics'], '/analytics.html');
assert.match(client, /surface === 'analytics'\) renderAnalytics/, 'The shared client must hydrate the Analytics surface.');
assert.match(client, /function metricSnapshots/, 'Analytics must read the published metrics snapshots.');

// These are public media dependencies for the Momentum Hub sales-page source.
// They existed only on a divergent branch and every production URL returned
// 404 on 2026-09-14. A page-reference check cannot catch a missing binary, so
// require the complete uploaded library and verify that every file is a JPEG.
for (const image of momentumHubImages) {
  const bytes = fs.readFileSync(new URL(`../assets/eee/${image}`, import.meta.url));
  assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], `${image} must remain a valid JPEG asset.`);
}

// WBR-444, 2026-12-24: page views and the 60% hard brake, executed through the
// real handler. The brake must refuse only automated server-secret heavy reads
// and publishes; David's own token, small views and egress-status stay open.
{
  const priorFetch2 = globalThis.fetch;
  const priorSecret2 = process.env.WORKERBEE_STUDIO_SECRET;
  const secret = 'test-only-secret-not-a-real-credential-1234';
  process.env.WORKERBEE_STUDIO_SECRET = secret;
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  let summary = reply(200, { percentUsed: 70, cycleEnd: '2026-12-27T00:00:00.000Z' });
  let pageAnswer = profile => reply(200, { updates: [{ id: 'u1' }], generatedAt: 'now', profile });
  let logsAnswer = reply(201, null);
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const name = String(url).split('/').pop();
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ name, body });
    if (String(url).includes('/auth/v1/user')) return reply(200, { id: 'david-fixture', email: 'admin@example.invalid' });
    if (name === 'is_admin') return reply(200, true);
    if (name === 'workerbee_egress_cycle_summary') return summary;
    if (name === 'workerbee_read_json') return body.p_profile === 'hub-scores' ? reply(200, { updates: [] }) : pageAnswer(body.p_profile);
    if (name === 'workerbee_bootstrap_json') return reply(200, { sections: [], tasks: [], updates: [], journal: [], clients: [], events: [], products: [], generatedAt: 'now' });
    if (name.startsWith('workerbee_') && name.endsWith('mutate')) return reply(200, { ok: true });
    if (name === 'record_log_event') return reply(200, null);
    if (name === 'logs') return logsAnswer;
    throw new Error('unexpected fetch ' + url);
  };
  const call = async ({ method = 'GET', query = {}, body, david = false }) => {
    calls.length = 0;
    let status = 0;
    const res = { setHeader() {}, status(code) { status = code; return this; }, json(payload) { return payload; } };
    const headers = david ? { authorization: 'Bearer david-session-fixture' } : { 'x-workerbee-secret': secret };
    const payload = await workerbeeHandler({ method, query, body, headers }, res);
    return { status, payload, names: calls.map(c => c.name), calls: [...calls] };
  };
  try {
    assert.deepEqual([...PAGE_VIEWS].sort(), ['analytics', 'clients', 'dashboard', 'journal', 'momentum300', 'todo']);
    // Brake on (70%).
    cycleEvaluator.clear();
    let r = await call({});
    assert.equal(r.status, 429);
    assert.equal(r.payload.code, 'egress_hard_brake');
    assert(!r.names.includes('workerbee_bootstrap_json'), 'a braked read must not download the bootstrap');
    r = await call({ query: { view: 'analytics' } });
    assert.equal(r.status, 429);
    assert(!r.names.includes('workerbee_read_json'));
    r = await call({ method: 'POST', body: { action: 'create_update', payload: { kind: 'summary', title: 'x' } } });
    assert.equal(r.status, 429, 'a braked publish is refused');
    assert(!r.names.some(n => n.endsWith('mutate')), 'and never reaches the database');
    r = await call({ method: 'POST', body: { action: 'create_task_note', payload: { task_id: 't1', body: 'note' } } });
    assert.equal(r.status, 200, 'small task writes are not publishes and stay open');
    r = await call({ query: { view: 'egress-status' } });
    assert.equal(r.status, 200);
    assert.equal(r.payload.brake, true);
    assert.equal(r.payload.percentUsed, 70);
    r = await call({ query: { view: 'hub-scores' } });
    assert.equal(r.status, 200, 'the small hub-scores view is not braked');
    r = await call({ david: true });
    assert.equal(r.status, 200, "David's signed-in Dashboard is never braked");
    assert(r.names.includes('workerbee_bootstrap_json'));
    assert(!r.names.includes('workerbee_egress_cycle_summary'), 'his read does not even consult the brake');
    r = await call({ david: true, method: 'POST', body: { action: 'create_update', payload: { kind: 'summary', title: 'x' } } });
    assert.equal(r.status, 200, "David's own publish is never braked");

    // Brake off (12%): a page view reads only its profile.
    summary = reply(200, { percentUsed: 12 });
    cycleEvaluator.clear();
    r = await call({ query: { view: 'analytics' } });
    assert.equal(r.status, 200);
    assert.equal(r.payload._view, 'analytics');
    const read = r.calls.find(c => c.name === 'workerbee_read_json');
    assert.equal(read.body.p_profile, 'analytics');
    assert.equal(read.body.p_server_secret, secret);
    assert(!r.names.includes('workerbee_bootstrap_json'), 'a scoped page must skip the full bootstrap');
    r = await call({ query: { view: 'not-a-page' } });
    assert.equal(r.status, 200);
    assert(r.names.includes('workerbee_bootstrap_json') && !r.names.includes('workerbee_read_json'), 'an unknown view is the old full read');

    // Migration not applied yet: 22023 or a missing function falls back to the full read.
    for (const missing of [reply(400, { code: '22023', message: 'Unknown WorkerBee profile' }), reply(404, { code: 'PGRST202', message: 'no function' })]) {
      pageAnswer = () => missing;
      r = await call({ query: { view: 'todo' } });
      assert.equal(r.status, 200);
      assert.equal(r.payload._view, 'full');
      assert(r.names.indexOf('workerbee_read_json') < r.names.indexOf('workerbee_bootstrap_json'));
    }
    // Any other failure is still an error, never a silent full download.
    pageAnswer = () => reply(500, { message: 'boom' });
    r = await call({ query: { view: 'todo' } });
    assert.equal(r.status, 500);
    assert(!r.names.includes('workerbee_bootstrap_json'));

    // Summary unreachable (the 402 outage): unknown never brakes.
    summary = reply(402, { message: 'exceed_egress_quota' });
    cycleEvaluator.clear();
    r = await call({});
    assert.equal(r.status, 200);
    r = await call({ query: { view: 'egress-status' } });
    assert.equal(r.payload.known, false);
    assert.equal(r.payload.brake, false);

    // WBR-444, 2026-12-25: the first fresh evaluation that finds the brake on
    // with no first trip this cycle writes exactly one receipt, by service key.
    const priorService = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const priorSecretKey = process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-fixture-not-a-real-key';
    try {
      assert.equal(EGRESS_BRAKE_TRIPPED_EVENT, 'studio_egress_brake_tripped');
      brakeTripsRecorded.clear();
      summary = reply(200, { percentUsed: 61.5, bytesUsed: 3300000000, cycleStart: '2026-11-27T00:00:00.000Z', cycleEnd: '2026-12-27T00:00:00.000Z', firstTrippedAt: null });
      cycleEvaluator.clear();
      r = await call({ query: { view: 'egress-status' } });
      const writes = r.calls.filter(c => c.name === 'logs');
      assert.equal(writes.length, 1, 'one brake-trip receipt on the first trip');
      assert.equal(writes[0].body.event_type, 'studio_egress_brake_tripped');
      assert.equal(writes[0].body.user_id, null);
      assert.deepEqual(writes[0].body.detail, { schema: 1, cycleStart: '2026-11-27T00:00:00.000Z', bytesUsed: 3300000000, percentUsed: 61.5, thresholdPercent: 60 });
      assert.equal(r.payload.brake, true);
      assert.match(r.payload.firstTrippedAt, /^\d{4}-\d\d-\d\dT/, 'egress-status surfaces the trip at once');
      assert.equal(r.payload.firstTrippedPercent, 61.5);
      assert.equal(r.payload.firstTrippedBytes, 3300000000);
      // The cached answer never re-fires it.
      r = await call({ query: { view: 'egress-status' } });
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 0);
      // A fresh read before the summary sees the receipt: same cycle, no second write.
      cycleEvaluator.clear();
      r = await call({});
      assert.equal(r.status, 429);
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 0, 'once per cycle per warm function');
      assert.equal(r.payload.firstTrippedAt, null, 'the 429 body reports the summary as read, never an invented time');
      // The summary already has a first trip: nothing written, and the body carries it.
      brakeTripsRecorded.clear();
      summary = reply(200, { percentUsed: 75, cycleStart: '2026-11-27T00:00:00.000Z', cycleEnd: '2026-12-27T00:00:00.000Z', firstTrippedAt: '2026-12-20T14:03:11.000Z', firstTrippedBytes: 3221225472, firstTrippedPercent: 60.02 });
      cycleEvaluator.clear();
      r = await call({});
      assert.equal(r.status, 429);
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 0);
      assert.equal(r.payload.firstTrippedAt, '2026-12-20T14:03:11.000Z');
      assert.equal(r.payload.firstTrippedPercent, 60.02);
      // Below the brake: nothing written.
      summary = reply(200, { percentUsed: 12, cycleStart: '2026-12-27T00:00:00.000Z', firstTrippedAt: null });
      cycleEvaluator.clear();
      r = await call({ query: { view: 'egress-status' } });
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 0);
      // A refused write (the 402 outage) forgets the cycle so a later read retries once.
      logsAnswer = reply(402, { message: 'exceed_egress_quota' });
      summary = reply(200, { percentUsed: 66, cycleStart: '2026-12-27T00:00:00.000Z', firstTrippedAt: null });
      cycleEvaluator.clear();
      r = await call({ query: { view: 'egress-status' } });
      assert.equal(r.status, 200, 'a failed receipt never blocks the status read');
      assert.equal(r.payload.firstTrippedAt, null);
      assert.equal(brakeTripsRecorded.has('2026-12-27T00:00:00.000Z'), false);
      logsAnswer = reply(201, null);
      cycleEvaluator.clear();
      r = await call({ query: { view: 'egress-status' } });
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 1);
      // No service key: no write is attempted at all.
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      brakeTripsRecorded.clear();
      cycleEvaluator.clear();
      r = await call({ query: { view: 'egress-status' } });
      assert.equal(r.calls.filter(c => c.name === 'logs').length, 0);
    } finally {
      brakeTripsRecorded.clear();
      if (priorService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorService;
      if (priorSecretKey !== undefined) process.env.SUPABASE_SECRET_KEY = priorSecretKey;
    }
  } finally {
    cycleEvaluator.clear();
    globalThis.fetch = priorFetch2;
    if (priorSecret2 === undefined) delete process.env.WORKERBEE_STUDIO_SECRET;
    else process.env.WORKERBEE_STUDIO_SECRET = priorSecret2;
  }

  // The page loader: only surfaces whose scoped profile covers every key they
  // render are scoped, and a short answer falls back to the full read.
  const loader = fs.readFileSync(new URL('../js/workerbee.js', import.meta.url), 'utf8');
  const start = loader.indexOf('export const SCOPED_SURFACES');
  const end = loader.indexOf('async function readState');
  assert(start > 0 && end > start);
  const sandbox = {};
  vm.runInNewContext(loader.slice(start, end).replace(/export /g, '') + '\nthis.SCOPED_SURFACES = SCOPED_SURFACES; this.scopedStateUsable = scopedStateUsable; this.fillState = fillState; this.fullClientRecord = fullClientRecord;', sandbox);
  assert.deepEqual(Object.keys(sandbox.SCOPED_SURFACES).sort(), ['analytics', 'dashboard', 'momentum300', 'todo']);
  assert.deepEqual(Array.from(sandbox.SCOPED_SURFACES.dashboard).sort(), ['clients', 'events', 'journal', 'products', 'sections', 'tasks', 'updates']);
  assert.deepEqual(Array.from(sandbox.SCOPED_SURFACES.todo).sort(), ['clients', 'sections', 'tasks', 'updates']);
  assert.equal(sandbox.scopedStateUsable('analytics', { updates: [] }), true);
  assert.equal(sandbox.scopedStateUsable('analytics', { generatedAt: 'x' }), false);
  assert.equal(sandbox.scopedStateUsable('dashboard', { updates: [] }), false, 'a slim answer without clients, events or products falls back');
  assert.equal(sandbox.scopedStateUsable('momentum300', null), false);
  const dash = { updates: [], sections: [], tasks: [], clients: [{ stable_key: 'c1', name: 'C' }], events: [], products: [], journal: [] };
  assert.equal(sandbox.scopedStateUsable('dashboard', dash), true, 'the Dashboard needs only its keys, not full client records');
  assert.equal(sandbox.scopedStateUsable('dashboard', { ...dash, journal: undefined }), false);
  const fullClient = { stable_key: 'c1', name: 'C', plan_version: 3, living_plan: {}, notes: [], changes: [] };
  const todo = { updates: [], sections: [], tasks: [], clients: [fullClient] };
  assert.equal(sandbox.scopedStateUsable('todo', todo), true);
  assert.equal(sandbox.scopedStateUsable('todo', { ...todo, clients: [] }), true, 'no clients is still a complete answer');
  for (const missing of ['plan_version', 'living_plan', 'notes', 'changes', 'stable_key']) {
    const { [missing]: _drop, ...trimmed } = fullClient;
    assert.equal(sandbox.scopedStateUsable('todo', { ...todo, clients: [fullClient, trimmed] }), false, `a Todo client without ${missing} falls back to the full read`);
  }
  assert.equal(sandbox.scopedStateUsable('todo', { ...todo, clients: [{ ...fullClient, notes: 'x' }] }), false);
  assert.equal(sandbox.scopedStateUsable('todo', { ...todo, tasks: undefined }), false);
  assert.equal(sandbox.fullClientRecord(null), false);
  const filled = sandbox.fillState({ updates: [{ id: 1 }], _view: 'analytics' });
  for (const key of ['sections', 'tasks', 'journal', 'clients', 'events', 'products', 'changes']) assert.deepEqual(Array.from(filled[key]), []);
  assert.equal(filled.updates.length, 1);
  assert.match(loader, /state = await readState\(\);/);
  assert.match(loader, /const next = await readState\(readOptions\);/);
  assert.match(loader, /\/api\/workerbee\?view=\$\{encodeURIComponent\(readOptions\.view\)\}/);
}

console.log('WorkerBee Studio boundaries, routes, private data rules, and focused Todo contract passed.');
