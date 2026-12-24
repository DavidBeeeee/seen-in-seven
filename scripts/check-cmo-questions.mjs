import assert from 'node:assert/strict';
import fs from 'node:fs';
import cmoHandler, {
  isCmoEmail, mergeCmoUpdates, parseCmoEmails, projectCmoQuestions, projectEmployeeDesk, validateCmoWrite,
} from '../api/_lib/cmo-questions.js';
import workerbeeHandler from '../api/workerbee.js';

function mockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return payload; },
  };
}

const sampleArtifact = {
  generatedAt: '2026-11-16T12:00:00Z',
  updatedAt: '2026-11-16T12:00:00Z',
  cadence: 'one app-day at a time',
  scoredAgainst: 'main',
  lists: [
    { id: 'stranger', label: 'Stranger', asks: 'first impression' },
    { id: 'graduation', label: 'Hundred 5, graduation, guardian, bond and look', asks: 'hundred 5' },
  ],
  apps: [
    { key: 'storysculpt', name: 'StorySculpt', scoredOn: '2026-11-13', status: 'scored' },
    { key: 'ward', name: 'Ward', questionSet: 'ward-five-hundred', questionCount: 500, status: 'needs-score' },
  ],
  scored: {
    storysculpt: {
      tally: { PASS: 1, FAIL: 0 },
      rows: [{ list: 'stranger', number: 1, section: 'A', question: 'StorySculpt Q1', verdict: 'PASS', note: 'ok' }],
    },
    ward: {
      tally: { UNSCORED: 2 },
      rows: [
        { list: 'graduation', number: 31, section: 'C', question: 'Ward H5 Q31 text', verdict: 'UNSCORED', note: 'check 31' },
        { list: 'graduation', number: 100, section: 'J', question: 'Ward H5 Q100 text', verdict: 'PASS', note: 'check 100' },
      ],
    },
  },
  journal: [{ body: 'private journal' }],
  clients: [{ name: 'private client' }],
  tasks: [{ title: 'private task' }],
  employeeDesk: {
    schemaVersion: 1,
    sourceFile: 'state/MUSE_OPERATIONS.json',
    sourceUpdatedAt: '2026-12-01T05:35:00Z',
    lastCheckAt: '2026-12-01T05:35:00Z',
    publishedAt: '2026-12-01T05:40:00Z',
    outboxPendingCount: 0,
    roster: [
      {
        id: 'helper-other',
        name: 'Other',
        role: 'Analyst',
        supervisor: 'WorkerBee',
        sop: { version: '1.0', acknowledged: false },
        allowedActions: ['Read-only'],
        lastCheck: { at: '2026-12-01T05:00:00Z' },
        waitingOnSupervisor: [],
        waitingOnEmployee: [],
        doneItems: [],
        receipts: [],
      },
      {
        id: 'muse',
        name: 'Muse',
        role: 'CMO',
        supervisor: 'WorkerBee (CEO)',
        sop: { version: 'CEO-CMO-1.0', acknowledged: true, acknowledgedAt: '2026-11-10', executable: 'runbooks/muse-operations.md' },
        allowedActions: ['Read CMO desk (read-only)', 'Append handoff doc'],
        lastCheck: { at: '2026-12-01T05:35:00Z' },
        waitingOnSupervisor: [{ key: 'business-cards-newcomer-fixes', task: 'Ship header fix', nextAction: 'Merge branch', owner: 'Studio release lane', status: 'open', sourceUpdatedAt: '2026-12-01T02:25:00Z', stale: false, blocked: true }],
        waitingOnEmployee: [{ key: 'dec3-comm-promo', task: 'Check FB counts', nextAction: 'Report count', owner: 'Muse', status: 'active', sourceUpdatedAt: '2026-11-25T14:26:00Z', stale: true, blocked: false }],
        doneItems: [{ key: 'exact-recruitment-kit', task: 'Review batch', status: 'done' }],
        receipts: [{ at: '2026-12-01T05:35:00Z', task: 'Open items', action: 'Checked branch', evidence: '1afeaeb', nextOwner: 'Morning' }],
        privateSecret: 'must-be-stripped',
      },
    ],
  },
};

// 1. Projection puts Ward first and strips all private fields.
const projected = projectCmoQuestions(sampleArtifact);
assert.equal(projected.apps[0].key, 'ward');
assert.equal(projected.apps[1].key, 'storysculpt');
const wardH5Q31 = projected.apps[0].rows.find((r) => r.list === 'graduation' && r.number === 31);
const wardH5Q100 = projected.apps[0].rows.find((r) => r.list === 'graduation' && r.number === 100);
assert.equal(wardH5Q31.question, 'Ward H5 Q31 text');
assert.equal(wardH5Q31.score, 'UNSCORED');
assert.equal(wardH5Q31.check, 'check 31');
assert.equal(wardH5Q100.question, 'Ward H5 Q100 text');
assert.equal(wardH5Q100.score, 'PASS');
assert.doesNotMatch(JSON.stringify(projected), /private journal|private client|private task|must-be-stripped/);
assert.equal(projected.employeeDesk.status, 'ready');
assert.equal(projected.employeeDesk.roster[0].id, 'muse');
assert.equal(projected.employeeDesk.roster[0].counts.waitingOnSupervisor, 1);
assert.equal(projected.employeeDesk.roster[0].counts.waitingOnEmployee, 1);
assert.equal(projected.employeeDesk.roster[0].counts.done, 1);
assert.equal(projectEmployeeDesk(null).status, 'unavailable');
assert.match(projectEmployeeDesk(null).error, /not published/i);

// 2. Allowlist helper checks.
assert.equal(isCmoEmail('davidkamau.t+cmo@gmail.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), true);
assert.equal(isCmoEmail('member@example.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), false);
assert.equal(isCmoEmail('davidkamau.t@gmail.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), false);

// 2b. WBR-516 write validation: allowed shapes pass, everything else is a 400.
{
  assert.deepEqual(validateCmoWrite({ action: 'update_item', payload: { key: 'dec3-comm-promo', status: 'done', blocked: false } }),
    { action: 'update_item', payload: { key: 'dec3-comm-promo', status: 'done', blocked: false } });
  assert.deepEqual(validateCmoWrite(JSON.stringify({ action: 'add_receipt_note', payload: { key: 'dec3-comm-promo', note: '  Counted 14 \u0007 replies  ' } })),
    { action: 'add_receipt_note', payload: { key: 'dec3-comm-promo', note: 'Counted 14  replies' } });
  assert.deepEqual(validateCmoWrite({ action: 'create_item', payload: { task: 'Draft Jan 7 post' } }),
    { action: 'create_item', payload: { employeeId: 'muse', column: 'employee', task: 'Draft Jan 7 post' } });
  const rejects = [
    ['not an object', 'nope'],
    ['array', []],
    ['unknown action', { action: 'delete_item', payload: { key: 'a' } }],
    ['private action', { action: 'create_task', payload: { title: 'x' } }],
    ['extra top-level field', { action: 'update_item', payload: { key: 'a', task: 'x' }, table: 'workerbee_tasks' }],
    ['score field is out of scope', { action: 'update_item', payload: { key: 'a', score: 'PASS' } }],
    ['owner is not editable', { action: 'update_item', payload: { key: 'a', owner: 'David' } }],
    ['note on update_item', { action: 'update_item', payload: { key: 'a', note: 'x' } }],
    ['no change', { action: 'update_item', payload: { key: 'a' } }],
    ['bad key', { action: 'update_item', payload: { key: '../journal', task: 'x' } }],
    ['missing key', { action: 'add_receipt_note', payload: { note: 'x' } }],
    ['empty task', { action: 'update_item', payload: { key: 'a', task: '   ' } }],
    ['task too long', { action: 'update_item', payload: { key: 'a', task: 'x'.repeat(201) } }],
    ['nextAction too long', { action: 'update_item', payload: { key: 'a', nextAction: 'x'.repeat(501) } }],
    ['evidence too long', { action: 'update_item', payload: { key: 'a', evidenceLatest: 'x'.repeat(501) } }],
    ['note too long', { action: 'add_receipt_note', payload: { key: 'a', note: 'x'.repeat(1001) } }],
    ['empty note', { action: 'add_receipt_note', payload: { key: 'a', note: '' } }],
    ['bad status', { action: 'update_item', payload: { key: 'a', status: 'deleted' } }],
    ['blocked as string', { action: 'update_item', payload: { key: 'a', blocked: 'true' } }],
    ['task as number', { action: 'update_item', payload: { key: 'a', task: 7 } }],
    ['create without task', { action: 'create_item', payload: { nextAction: 'x' } }],
    ['create with key', { action: 'create_item', payload: { key: 'a', task: 'x' } }],
    ['create bad column', { action: 'create_item', payload: { task: 'x', column: 'david' } }],
    ['create bad employee', { action: 'create_item', payload: { task: 'x', employeeId: 'Muse Admin' } }],
    ['oversized body', JSON.stringify({ action: 'add_receipt_note', payload: { key: 'a', note: 'x'.repeat(5000) } })],
    ['malformed JSON', '{"action":'],
  ];
  for (const [label, body] of rejects) {
    assert.throws(() => validateCmoWrite(body), Error, `validateCmoWrite should reject: ${label}`);
  }
}

// 2c. WBR-516 merge precedence: non-null edits win, null keeps the published
// value, done moves to doneItems, created items land in their column, and a
// WorkerBee republish newer than the edit is flagged rather than hidden.
{
  const edits = [
    { key: 'dec3-comm-promo', employeeId: 'muse', origin: 'edit', task: 'Count FB replies', nextAction: null, status: null, blocked: true, evidenceLatest: '14 replies', passNotes: [{ at: '2026-12-05T15:00:00Z', by: 'davidkamau.t+cmo@gmail.com', note: 'counted' }], updatedBy: 'davidkamau.t+cmo@gmail.com', updatedAt: '2026-12-05T15:00:00Z' },
    { key: 'business-cards-newcomer-fixes', employeeId: 'muse', origin: 'edit', task: null, nextAction: null, status: 'done', blocked: false, evidenceLatest: null, passNotes: [], updatedBy: 'davidkamau.t+cmo@gmail.com', updatedAt: '2026-11-30T00:00:00Z' },
    { key: 'muse-0123456789ab', employeeId: 'muse', column: 'supervisor', origin: 'created', task: 'Approve Jan 7 caption', nextAction: 'Read draft', status: 'open', blocked: false, evidenceLatest: null, passNotes: [], updatedBy: 'davidkamau.t+cmo@gmail.com', updatedAt: '2026-12-05T15:05:00Z', createdAt: '2026-12-05T15:05:00Z' },
    { key: 'muse-ghost', employeeId: 'nobody', column: 'employee', origin: 'created', task: 'Orphan', status: 'open', updatedBy: 'x', updatedAt: '2026-12-05T15:05:00Z' },
    { key: 'unknown-base', employeeId: 'muse', origin: 'edit', task: 'Edit with no base', updatedBy: 'x', updatedAt: '2026-12-05T15:05:00Z' },
  ];
  const merged = projectCmoQuestions({ ...sampleArtifact, cmoUpdates: edits });
  assert.deepEqual(merged.cmoEdits, { status: 'ready', count: 5, error: null });
  const muse = merged.employeeDesk.roster.find((e) => e.id === 'muse');
  const promo = muse.waitingOnEmployee.find((i) => i.key === 'dec3-comm-promo');
  assert.equal(promo.task, 'Count FB replies', 'non-null edit wins');
  assert.equal(promo.nextAction, 'Report count', 'null edit keeps the published value');
  assert.equal(promo.status, 'active', 'null status keeps the published value');
  assert.equal(promo.blocked, true);
  assert.equal(promo.evidenceLatest, '14 replies');
  assert.equal(promo.edited, true);
  assert.equal(promo.passNotes.length, 1);
  assert.equal(promo.baseUpdatedAfterEdit, false);
  assert.equal(muse.waitingOnSupervisor.some((i) => i.key === 'business-cards-newcomer-fixes'), false, 'done edit leaves the open column');
  const movedDone = muse.doneItems.find((i) => i.key === 'business-cards-newcomer-fixes');
  assert.equal(movedDone.status, 'done');
  assert.equal(movedDone.task, 'Ship header fix');
  assert.equal(movedDone.baseUpdatedAfterEdit, true, 'newer WorkerBee publish is flagged');
  const created = muse.waitingOnSupervisor.find((i) => i.key === 'muse-0123456789ab');
  assert.equal(created.task, 'Approve Jan 7 caption');
  assert.equal(created.origin, 'created');
  assert.deepEqual(muse.counts, { waitingOnSupervisor: 1, waitingOnEmployee: 1, waitingOnDavid: 0, done: 2 });
  assert.doesNotMatch(JSON.stringify(merged), /Orphan|Edit with no base|must-be-stripped/);
  // Reopening a done item returns it to the employee's column.
  const reopened = mergeCmoUpdates(projectEmployeeDesk(sampleArtifact.employeeDesk), [
    { key: 'exact-recruitment-kit', employeeId: 'muse', origin: 'edit', status: 'active', updatedBy: 'x', updatedAt: '2026-12-05T15:00:00Z' },
  ]);
  assert.ok(reopened.roster[0].waitingOnEmployee.some((i) => i.key === 'exact-recruitment-kit'));
  assert.equal(reopened.roster[0].counts.done, 0);
  // Momentum 300 rows are identical with or without edits.
  assert.deepEqual(merged.apps, projectCmoQuestions(sampleArtifact).apps);
  // Before the migration is applied, editing reports unavailable and the desk is untouched.
  const before = projectCmoQuestions(sampleArtifact);
  assert.equal(before.cmoEdits.status, 'unavailable');
  assert.match(before.cmoEdits.error, /2026-12-05-cmo-desk-edits\.sql/);
  assert.equal(mergeCmoUpdates(projectEmployeeDesk(null), edits).status, 'unavailable');
}

// 3. Handler authorization matrix: CMO caller, anonymous caller, non-CMO member, admin caller.
const priorFetch = globalThis.fetch;
const priorSecret = process.env.WORKERBEE_STUDIO_SECRET;
const priorCmoEmails = process.env.CMO_EMAILS;
process.env.WORKERBEE_STUDIO_SECRET = 'test-only-secret-not-a-real-credential-1234';
process.env.CMO_EMAILS = 'davidkamau.t+cmo@gmail.com';

const TOKENS = {
  'cmo-token': { user: { id: 'u-cmo', email: 'davidkamau.t+cmo@gmail.com' }, isAdmin: false },
  'member-token': { user: { id: 'u-mem', email: 'member@example.com' }, isAdmin: false },
  'admin-token': { user: { id: 'u-adm', email: 'davidkamau.t@gmail.com' }, isAdmin: true },
};

const writeCalls = [];
let nextWriteReply = null;

try {
  globalThis.fetch = async (url, options = {}) => {
    const authHeader = String(options.headers?.Authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const actor = TOKENS[token] || null;
    if (url.endsWith('/auth/v1/user')) {
      if (!actor) return { ok: false, status: 401, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => actor.user };
    }
    if (url.endsWith('/rest/v1/rpc/is_admin')) {
      return { ok: true, status: 200, json: async () => Boolean(actor?.isAdmin) };
    }
    if (url.endsWith('/rest/v1/rpc/workerbee_read')) {
      const body = JSON.parse(options.body || '{}');
      assert.equal(body.p_profile, 'cmo-questions');
      return { ok: true, status: 200, text: async () => JSON.stringify(sampleArtifact), json: async () => sampleArtifact };
    }
    if (url.endsWith('/rest/v1/rpc/cmo_desk_write')) {
      const body = JSON.parse(options.body || '{}');
      writeCalls.push({ token, body });
      const reply = nextWriteReply || { ok: true, status: 200, data: { key: body.p_payload.key || 'muse-0123456789ab', employeeId: 'muse', origin: 'edit', task: body.p_payload.task ?? null, passNotes: [], updatedBy: body.p_actor, updatedAt: '2026-12-05T15:00:00Z', extra: 'stripped' } };
      nextWriteReply = null;
      return { ok: reply.ok, status: reply.status, text: async () => JSON.stringify(reply.data), json: async () => reply.data };
    }
    if (url.endsWith('/rest/v1/rpc/workerbee_bootstrap_json')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ sections: [], tasks: [], updates: [], journal: [{ id: 'j1' }] }),
        json: async () => ({ sections: [], tasks: [], updates: [], journal: [{ id: 'j1' }] }),
      };
    }
    throw new Error(`Unexpected fetch URL in test: ${url}`);
  };

  // CMO caller reads Ward Hundred 5 question 31 and question 100 text.
  {
    const res = mockRes();
    await cmoHandler({ method: 'GET', headers: { authorization: 'Bearer cmo-token' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.apps[0].key, 'ward');
    const q31 = res.body.apps[0].rows.find((r) => r.list === 'graduation' && r.number === 31);
    const q100 = res.body.apps[0].rows.find((r) => r.list === 'graduation' && r.number === 100);
    assert.equal(q31.question, 'Ward H5 Q31 text');
    assert.equal(q100.question, 'Ward H5 Q100 text');
  }

  // Same read through the production path: /api/cmo-questions rewrites to
  // /api/workerbee?channel=cmo-questions (12-function Hobby limit).
  {
    const res = mockRes();
    await workerbeeHandler({ method: 'GET', query: { channel: 'cmo-questions' }, headers: { authorization: 'Bearer cmo-token' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.apps[0].key, 'ward');
    assert.equal(res.body.journal, undefined);
  }

  // CMO caller gets 403 on default bootstrap GET, view=hub-scores, and every POST action.
  for (const req of [
    { method: 'GET', query: {}, headers: { authorization: 'Bearer cmo-token' } },
    { method: 'GET', query: { view: 'hub-scores' }, headers: { authorization: 'Bearer cmo-token' } },
    { method: 'POST', query: {}, headers: { authorization: 'Bearer cmo-token' }, body: { action: 'create_task', payload: { title: 'x' } } },
    { method: 'POST', query: {}, headers: { authorization: 'Bearer cmo-token' }, body: { action: 'create_journal', payload: { body: 'x' } } },
    { method: 'POST', query: {}, headers: { authorization: 'Bearer cmo-token' }, body: { action: 'mark_viewed', payload: { surface: 'dashboard' } } },
  ]) {
    const res = mockRes();
    await workerbeeHandler(req, res);
    assert.equal(res.statusCode, 403, `Expected 403 for CMO caller on ${req.method} ${req.query?.view || req.body?.action || 'bootstrap'}`);
  }

  // Anonymous caller gets 403 on both CMO and WorkerBee endpoints.
  {
    const cmoAnon = mockRes();
    await cmoHandler({ method: 'GET', headers: {} }, cmoAnon);
    assert.equal(cmoAnon.statusCode, 403);

    const wbAnon = mockRes();
    await workerbeeHandler({ method: 'GET', query: {}, headers: {} }, wbAnon);
    assert.equal(wbAnon.statusCode, 403);
  }

  // Non-CMO member gets 403 on CMO endpoint.
  {
    const res = mockRes();
    await cmoHandler({ method: 'GET', headers: { authorization: 'Bearer member-token' } }, res);
    assert.equal(res.statusCode, 403);
  }

  // Admin caller still gets the full bootstrap on /api/workerbee, and the same CMO projection on /api/cmo-questions.
  {
    const wbAdmin = mockRes();
    await workerbeeHandler({ method: 'GET', query: {}, headers: { authorization: 'Bearer admin-token' } }, wbAdmin);
    assert.equal(wbAdmin.statusCode, 200);
    assert.ok(Array.isArray(wbAdmin.body.journal));

    // Admins (David) can open the CMO page too, to see what Muse sees.
    const cmoAdmin = mockRes();
    await cmoHandler({ method: 'GET', headers: { authorization: 'Bearer admin-token' } }, cmoAdmin);
    assert.equal(cmoAdmin.statusCode, 200);
    assert.equal(cmoAdmin.body.apps[0].key, 'ward');
    assert.equal(cmoAdmin.body.journal, undefined);
  }

  // WBR-516 POST matrix on /api/cmo-questions and the production rewrite path.
  {
    const post = (token, body, method = 'POST') => ({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body });
    const good = { action: 'update_item', payload: { key: 'dec3-comm-promo', task: 'Count FB replies' } };

    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const res = mockRes();
      await cmoHandler(post('cmo-token', good, method), res);
      assert.equal(res.statusCode, 405, `${method} is 405`);
    }
    for (const token of [null, 'member-token', 'forged-token']) {
      const res = mockRes();
      await cmoHandler(post(token, good), res);
      assert.equal(res.statusCode, 403, `POST by ${token || 'anonymous'} is 403`);
    }
    assert.equal(writeCalls.length, 0, 'no RPC write before authorization');

    for (const body of [
      { action: 'create_task', payload: { title: 'x' } },
      { action: 'update_item', payload: { key: 'a', score: 'PASS' } },
      { action: 'add_receipt_note', payload: { key: 'a', note: 'x'.repeat(1001) } },
      '{"action":',
      JSON.stringify({ action: 'add_receipt_note', payload: { key: 'a', note: 'x'.repeat(5000) } }),
    ]) {
      const res = mockRes();
      await cmoHandler(post('cmo-token', body), res);
      assert.equal(res.statusCode, 400, `malformed POST is 400: ${JSON.stringify(body).slice(0, 60)}`);
    }
    assert.equal(writeCalls.length, 0, 'no RPC write for invalid payloads');

    {
      const res = mockRes();
      await cmoHandler(post('cmo-token', good), res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.update.key, 'dec3-comm-promo');
      assert.equal(res.body.update.extra, undefined, 'RPC reply is projected');
      const call = writeCalls.at(-1);
      assert.equal(call.token, 'cmo-token', 'write runs as the signed-in caller');
      assert.equal(call.body.p_action, 'update_item');
      assert.equal(call.body.p_actor, 'davidkamau.t+cmo@gmail.com', 'actor comes from the verified session, not the body');
      assert.equal(call.body.p_server_secret, process.env.WORKERBEE_STUDIO_SECRET);
      assert.deepEqual(call.body.p_payload, good.payload);
    }
    {
      const res = mockRes();
      await workerbeeHandler({ method: 'POST', query: { channel: 'cmo-questions' }, headers: { authorization: 'Bearer admin-token' }, body: { action: 'add_receipt_note', payload: { key: 'dec3-comm-promo', note: 'David checked' } } }, res);
      assert.equal(res.statusCode, 200, 'admin POST through the rewrite path is 200');
      assert.equal(writeCalls.at(-1).body.p_actor, 'davidkamau.t@gmail.com');
    }
    {
      const res = mockRes();
      await workerbeeHandler({ method: 'POST', query: { channel: 'cmo-questions' }, headers: { authorization: 'Bearer cmo-token' }, body: { action: 'create_item', payload: { task: 'New CMO item', column: 'supervisor' } } }, res);
      assert.equal(res.statusCode, 200, 'CMO create_item through the rewrite path is 200');
      assert.deepEqual(writeCalls.at(-1).body.p_payload, { employeeId: 'muse', column: 'supervisor', task: 'New CMO item' });
    }
    for (const [reply, expected] of [
      [{ ok: false, status: 400, data: { code: '22023', message: 'status is not allowed' } }, 400],
      [{ ok: false, status: 404, data: { code: 'P0002', message: 'Unknown CMO desk item' } }, 404],
      [{ ok: false, status: 403, data: { code: '42501', message: 'CMO desk access denied' } }, 403],
      [{ ok: false, status: 500, data: { code: 'XX000', message: 'boom' } }, 500],
    ]) {
      nextWriteReply = reply;
      const res = mockRes();
      const prevError = console.error;
      console.error = () => {};
      try { await cmoHandler(post('cmo-token', good), res); } finally { console.error = prevError; }
      assert.equal(res.statusCode, expected, `RPC ${reply.data.code} maps to ${expected}`);
    }
    // David's private POST actions stay 403 for the CMO account.
    const res = mockRes();
    await workerbeeHandler({ method: 'POST', query: {}, headers: { authorization: 'Bearer cmo-token' }, body: good }, res);
    assert.equal(res.statusCode, 403);
  }
} finally {
  globalThis.fetch = priorFetch;
  if (priorSecret === undefined) delete process.env.WORKERBEE_STUDIO_SECRET;
  else process.env.WORKERBEE_STUDIO_SECRET = priorSecret;
  if (priorCmoEmails === undefined) delete process.env.CMO_EMAILS;
  else process.env.CMO_EMAILS = priorCmoEmails;
}

// 4. Static boundary checks.
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const cmoHtml = read('cmo.html');
const cmoJs = read('js/cmo.js');
const cmoApi = read('api/_lib/cmo-questions.js');
const vercel = JSON.parse(read('vercel.json'));
const migration = read('supabase_migrations/2026-11-16-workerbee-cmo-questions.sql');
const deskMigration = read('supabase_migrations/2026-12-01-workerbee-cmo-desk.sql');

assert.match(cmoHtml, /data-workerbee-surface="cmo"/);
assert.match(cmoHtml, /noindex,nofollow/);
assert.doesNotMatch(cmoHtml, /href="\/(dashboard|todo|analytics|momentum300)"/);
for (const id of ['cmo-desk', 'cmo-refresh', 'cmo-desk-error', 'cmo-roster', 'cmo-employee-meta', 'cmo-col-supervisor-list', 'cmo-col-employee-list', 'cmo-desk-done']) {
  assert.match(cmoHtml, new RegExp(`id="${id}"`), `cmo.html missing #${id}`);
}
for (const [label, src] of [['cmo.html', cmoHtml], ['js/cmo.js', cmoJs], ['api/_lib/cmo-questions.js', cmoApi], ['deskMigration', deskMigration], ['editMigration', read('supabase_migrations/2026-12-05-cmo-desk-edits.sql')]]) {
  assert.doesNotMatch(src, /\u2014/, `${label} must not contain em dashes`);
}
assert.doesNotMatch(cmoJs, /\.innerHTML\s*=/);
assert.doesNotMatch(cmoJs, /SERVICE_ROLE|SUPABASE_SECRET|WORKERBEE_STUDIO_SECRET/);
assert.match(cmoJs, /Source refresh failed/);
assert.match(cmoJs, /lastGoodDesk/);
assert.doesNotMatch(cmoApi, /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|is_admin|provision_admin_account/);
// WBR-553. The page is named Employee Dashboard; the old /cmo address still opens it.
for (const source of ['/cmo', '/cmo/', '/employee-dashboard', '/employee-dashboard/']) {
  assert.ok(vercel.rewrites.some((r) => r.source === source && r.destination === '/cmo.html'), `${source} must open cmo.html`);
}
assert.match(cmoHtml, /<title>Employee Dashboard<\/title>/);
assert.doesNotMatch(cmoHtml, /CMO desk|AI Employee Desk/);
assert.doesNotMatch(cmoJs, /CMO desk|on \/cmo by/);
assert.match(cmoHtml, /\/js\/cmo\.js\?v=employee-dashboard-desk-extras-1/);
// WBR-557 WBR-559. Accountability strip, handoff feed and card search are wired, read-only and escaped.
for (const id of ['cmo-accountability', 'cmo-handoff-feed', 'cmo-desk-search']) {
  assert.match(cmoHtml, new RegExp(`id="${id}"`), `cmo.html missing #${id}`);
}
assert.match(cmoHtml, /workerbee\.css\?v=desk-extras-1/);
assert.match(cmoJs, /import \{ renderAccountabilityStrip, renderHandoffFeed, filterDeskItems \} from '\/js\/cmo-desk-extras\.js\?v=desk-extras-1'/);
assert.match(cmoJs, /renderAccountabilityStrip\(current\.accountability\)/);
assert.match(cmoJs, /renderHandoffFeed\(activeDesk\.handoffFeed\)/);
assert.match(cmoJs, /filterDeskItems\(current\.waitingOnSupervisor, deskSearchQuery\)/);
assert.match(cmoJs, /filterDeskItems\(current\.waitingOnEmployee, deskSearchQuery\)/);
assert.match(cmoJs, /new DOMParser\(\)\.parseFromString\(markup, 'text\/html'\)/);
{
  const extras = read('js/cmo-desk-extras.js');
  assert.doesNotMatch(extras, /fetch\(|addEventListener|postDeskChange|innerHTML/, 'desk extras stay pure and read-only');
}
const headerActions = cmoHtml.match(/<div class="header-actions">[\s\S]*?<\/div>/)?.[0] || '';
assert.match(headerActions, /<button class="quiet-button" id="cmo-back-button" type="button">Back<\/button>/);
assert.match(headerActions, /<a class="quiet-button" id="cmo-studio-link" href="\/">Studio<\/a>/);
assert.match(headerActions, /id="cmo-sign-out"/);

// Run the shipped Back handler against fake pages rather than matching its text.
const backSource = cmoJs.match(/function canGoBack\([\s\S]*?\n}\n[\s\S]*?el\('cmo-back-button'\)\?\.addEventListener\('click', [\s\S]*?\n}\);/)?.[0];
assert.ok(backSource, 'js/cmo.js must wire #cmo-back-button');
function clickBack(referrer, historyLength) {
  let handler = null;
  let result = null;
  const fakeWindow = {
    location: { origin: 'https://studio.test', assign: (url) => { result = url; } },
    history: { length: historyLength, back: () => { result = 'history.back'; } },
  };
  new Function('el', 'document', 'window', backSource)(
    (id) => (id === 'cmo-back-button' ? { addEventListener: (type, fn) => { handler = fn; } } : null),
    { referrer },
    fakeWindow,
  );
  handler();
  return result;
}
assert.equal(clickBack('https://studio.test/', 3), 'history.back');
assert.equal(clickBack('https://studio.test/network?tab=1', 2), 'history.back');
assert.equal(clickBack('https://studio.test/', 1), '/');
assert.equal(clickBack('', 5), '/');
assert.equal(clickBack('not a url', 5), '/');
assert.equal(clickBack('https://elsewhere.test/', 5), '/');
assert.equal(clickBack('https://studio.test.evil.test/', 5), '/');
for (const self of ['/cmo', '/cmo/', '/cmo.html', '/employee-dashboard', '/employee-dashboard/', '/cmo?x=1', '/employee-dashboard#cmo-m300']) {
  assert.equal(clickBack(`https://studio.test${self}`, 5), '/', `Back from ${self} must go to Studio`);
}
assert.match(migration, /elsif p_profile = 'cmo-questions' then/);
assert.match(deskMigration, /'employeeDesk', desk_data/);
assert.match(deskMigration, /metadata \? 'ai_employee_desk'/);

// WBR-516 migration and UI boundaries.
const editMigration = read('supabase_migrations/2026-12-05-cmo-desk-edits.sql');
const editSql = editMigration.replace(/--[^\n]*/g, '');
const workerbeeCss = read('css/workerbee.css');
assert.match(editSql, /create table if not exists public\.cmo_desk_updates/);
assert.match(editSql, /pass_notes jsonb not null default '\[\]'::jsonb/);
for (const column of ['item_key', 'task', 'next_action', 'status', 'blocked', 'evidence_latest', 'updated_by', 'updated_at']) {
  assert.match(editSql, new RegExp(`\\n  ${column} `), `cmo_desk_updates missing ${column}`);
}
assert.match(editSql, /alter table public\.cmo_desk_updates enable row level security/);
assert.match(editSql, /revoke all on table public\.cmo_desk_updates from public, anon, authenticated/);
assert.match(editSql, /create or replace function public\.cmo_desk_write\(\s*p_action text,\s*p_payload jsonb,\s*p_server_secret text default null,\s*p_actor text default null\s*\)/);
assert.match(editSql, /security definer set search_path = ''/);
assert.match(editSql, /if not public\.workerbee_authorized\(p_server_secret\) then/);
assert.match(editSql, /revoke all on function public\.cmo_desk_write\(text, jsonb, text, text\) from public, anon;/);
assert.match(editSql, /grant execute on function public\.cmo_desk_write\(text, jsonb, text, text\) to authenticated, service_role;/);
const PRIVATE_TABLES = /workerbee_tasks|workerbee_clients|workerbee_journal|workerbee_task_notes|workerbee_sections|studio_entitlements|studio_access_grants|is_admin|provision_admin_account/;
{
  const tableAndWriter = editSql.slice(0, editSql.indexOf('create or replace function public.workerbee_read'));
  assert.doesNotMatch(tableAndWriter, PRIVATE_TABLES, 'table and writer never touch private David tables');
  const cmoBranch = editSql.slice(editSql.indexOf("elsif p_profile = 'cmo-questions' then"), editSql.indexOf("elsif p_profile in ('full', 'updates', 'operations') then"));
  assert.ok(cmoBranch.length > 200);
  assert.doesNotMatch(cmoBranch, PRIVATE_TABLES, 'cmo-questions read branch adds no private rows');
}
{
  const writer = editSql.slice(editSql.indexOf('create or replace function public.cmo_desk_write'), editSql.indexOf('create or replace function public.workerbee_read'));
  const writes = [...writer.matchAll(/\b(insert into|update|delete from)\s+public\.([a-z_]+)/g)].map((m) => m[2]);
  assert.ok(writes.length >= 3);
  assert.deepEqual([...new Set(writes)], ['cmo_desk_updates'], 'cmo_desk_write writes only cmo_desk_updates');
  assert.doesNotMatch(writer, /\bdelete from\b|\btruncate\b|\bdrop\b|\balter\b/);
}
assert.match(editSql, /'employeeDesk', desk_data,\s*'cmoUpdates', updates_data/);
assert.match(editSql, /from public\.cmo_desk_updates u;/);
// Every other workerbee_read profile is carried forward byte for byte from 2026-12-01.
for (const profile of ["if p_profile in ('notes', 'revisions', 'captures', 'tasks') then", "elsif p_profile = 'hub-scores' then", "elsif p_profile in ('full', 'updates', 'operations') then", "revoke all on function public.workerbee_read(text,text) from public;"]) {
  assert.ok(editMigration.includes(profile) && deskMigration.includes(profile), `workerbee_read profile carried: ${profile}`);
}
assert.match(cmoHtml, /id="cmo-save-status" role="status"/);
assert.match(cmoHtml, /id="cmo-edit-note"/);
assert.match(cmoJs, /method: 'POST'/);
for (const action of ['update_item', 'create_item', 'add_receipt_note']) assert.match(cmoJs, new RegExp(`'${action}'`));
for (const label of ["'Edit'", "'Add note'", "'Add item'", 'Saving...', 'Not saved: ', 'stored and reloaded']) assert.ok(cmoJs.includes(label), `cmo.js missing ${label}`);
{
  const questions = cmoJs.slice(cmoJs.indexOf('function renderQuestions()'), cmoJs.indexOf('function render()'));
  assert.doesNotMatch(questions, /appendEditControls|postDeskChange|buildEditorForm|method: 'POST'|<input|createElement\('(input|textarea)'\)/, 'Momentum 300 stays read-only');
}
{
  const cssBlock = workerbeeCss.slice(workerbeeCss.indexOf('/* WBR-516'));
  assert.ok(cssBlock.length > 0);
  assert.doesNotMatch(cssBlock, /\u2014/);
  assert.match(cssBlock, /\.cmo-edit-field input, \.cmo-edit-field textarea, \.cmo-edit-field select \{[^}]*max-width: 100%/);
}


// Studio sidebar shows the CMO link only to CMO_EMAILS accounts (display only).
const studioHtml = read('index.html');
const studioJs = read('js/studio.js');
assert.match(studioHtml, /id="cmo-nav-item" href="\/employee-dashboard" hidden>[\s\S]{0,120}?<span>Employee Dashboard<\/span>/);
assert.match(studioJs, /const CMO_EMAILS = \['davidkamau\.t\+cmo@gmail\.com'\]/);
assert.match(studioJs, /el\('cmo-nav-item'\)\.hidden = !\(signedIn && \(isAdmin \|\| CMO_EMAILS\.includes/);
for (const email of parseCmoEmails(undefined)) assert.ok(studioJs.includes(`'${email}'`), `studio.js CMO_EMAILS missing ${email}`);

// Hobby plan caps Vercel at 12 functions (the a8afcfd production deploy failed
// at 13). The CMO route rides /api/workerbee and must branch before authorize().
const functionCount = fs.readdirSync(new URL('../api/', import.meta.url)).filter((f) => /\.(js|mjs|ts)$/.test(f)).length;
assert.ok(functionCount <= 12, `api/ has ${functionCount} functions; Hobby allows 12`);
assert.ok(vercel.rewrites.some((r) => r.source === '/api/cmo-questions' && r.destination === '/api/workerbee?channel=cmo-questions'));
const workerbeeApi = read('api/workerbee.js');
assert.ok(workerbeeApi.indexOf("channel === 'cmo-questions'") > -1 && workerbeeApi.indexOf("channel === 'cmo-questions'") < workerbeeApi.indexOf('await authorize(req)'));
{
  const res = { statusCode: 0, body: null, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end(b) { this.body = b; return this; } };
  await workerbeeHandler({ method: 'GET', query: { channel: 'cmo-questions' }, headers: {} }, res);
  assert.equal(res.statusCode, 403, 'anonymous caller on the CMO channel gets 403');
}

console.log('CMO questions route, Employee Dashboard page (/employee-dashboard and /cmo), Back and Studio buttons, desk edit writes (405/403/400/200), merge precedence, and 403 isolation checks passed.');
