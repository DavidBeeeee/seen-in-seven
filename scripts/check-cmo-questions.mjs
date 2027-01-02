import assert from 'node:assert/strict';
import fs from 'node:fs';
import cmoHandler, {
  buildTeamDesk, deskItemOwner, filterEmployeeDesk, isCmoEmail, mergeCmoUpdates, parseAgentFilter, parseCmoEmails, parseScope,
  parseTeamDeskAgents, projectCmoDesk, projectCmoQuestions, projectEmployeeDesk, teamAgentForEmail, TEAM_DESK_SEATS, validateCmoWrite,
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
assert.deepEqual(projectEmployeeDesk(null).handoffFeed, []);

// 1b. WBR-557 WBR-559. Accountability and handoffFeed pass through projection,
// merges, and agent filters with strict allowlisting and safe bounds.
{
  const feedItems = Array.from({ length: 15 }, (_, idx) => ({
    speaker: idx === 0 ? 'workerbee' : idx === 1 ? 'constructor' : 'muse',
    at: `2026-12-27T0${idx % 9}:00:00Z`,
    heading: `Entry ${idx}`,
    summary: `Summary ${idx}`,
    secretInsideFeed: 'must-be-stripped-feed',
  }));
  const deskWithExtras = {
    ...sampleArtifact,
    employeeDesk: {
      ...sampleArtifact.employeeDesk,
      handoffFeed: feedItems,
      roster: sampleArtifact.employeeDesk.roster.map((entry) => entry.id === 'muse' ? {
        ...entry,
        accountability: {
          demeritCount: 0,
          demerits: [{
            id: 'demerit-2026-12-23-carrd-embed',
            date: '2026-12-23',
            boardId: 'WBR-559',
            issuedBy: 'WorkerBee (CEO)',
            reason: 'Unverified embed claim',
            rule: 'Platform Constraints Proof',
            secretInsideDemerit: 'must-be-stripped-demerit',
          }],
          probation: {
            active: true,
            requiredPasses: 3,
            completedPasses: 9,
            scope: 'External platforms',
            rule: 'Post proof first',
            secretInsideProbation: 'must-be-stripped-probation',
          },
          secretInsideAccountability: 'must-be-stripped-acct',
        },
      } : entry),
    },
    cmoUpdates: [{ key: 'dec3-comm-promo', employeeId: 'muse', origin: 'edit', status: 'active', updatedBy: 'davidkamau.t+cmo@gmail.com', updatedAt: '2026-12-27T00:00:00Z' }],
  };
  const extrasProjected = projectCmoQuestions(deskWithExtras, { agentFilter: 'muse' });
  const museExtras = extrasProjected.employeeDesk.roster[0];
  assert.equal(museExtras.accountability.demeritCount, 1, 'demeritCount is at least demerits.length');
  assert.equal(museExtras.accountability.demerits[0].date, '2026-12-23');
  assert.equal(museExtras.accountability.demerits[0].reason, 'Unverified embed claim');
  assert.deepEqual(museExtras.accountability.probation, {
    active: true,
    requiredPasses: 3,
    completedPasses: 3,
    scope: 'External platforms',
    rule: 'Post proof first',
  });
  assert.equal(extrasProjected.employeeDesk.handoffFeed.length, 12, 'handoffFeed caps at 12');
  assert.equal(extrasProjected.employeeDesk.handoffFeed[0].speaker, 'workerbee');
  assert.equal(extrasProjected.employeeDesk.handoffFeed[1].speaker, 'team', 'unknown speakers normalize to team');
  assert.equal(extrasProjected.employeeDesk.handoffFeed[0].at, '2026-12-27T00:00:00Z');
  assert.doesNotMatch(JSON.stringify(extrasProjected), /must-be-stripped-/);

  const missingDefaults = projectCmoQuestions(sampleArtifact);
  assert.deepEqual(missingDefaults.employeeDesk.handoffFeed, []);
  assert.deepEqual(missingDefaults.employeeDesk.roster[0].accountability, {
    demeritCount: 0,
    demerits: [],
    probation: { active: false, requiredPasses: 0, completedPasses: 0, scope: '', rule: '' },
  });
}

// 2. Allowlist helper checks.
assert.equal(isCmoEmail('davidkamau.t+cmo@gmail.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), true);
assert.equal(isCmoEmail('member@example.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), false);
assert.equal(isCmoEmail('davidkamau.t@gmail.com', parseCmoEmails('davidkamau.t+cmo@gmail.com')), false);

// 2a. WBR-550 Team Desk: agent mapping, filter, seats and Muse compatibility.
{
  assert.deepEqual([...parseCmoEmails(undefined)], ['davidkamau.t+cmo@gmail.com', 'davidkamau.t+cto@gmail.com']);
  const agents = parseTeamDeskAgents(undefined);
  assert.equal(agents.get('davidkamau.t+cmo@gmail.com'), 'muse');
  assert.equal(agents.get('davidkamau.t+cto@gmail.com'), 'duet');
  assert.equal(teamAgentForEmail(' DavidKamau.T+CTO@gmail.com ', { agents, allowlist: parseCmoEmails(undefined) }), 'duet');
  assert.equal(teamAgentForEmail('davidkamau.t+cmo@gmail.com', { agents, allowlist: parseCmoEmails(undefined) }), 'muse');
  assert.equal(teamAgentForEmail('member@example.com', { agents, allowlist: parseCmoEmails(undefined) }), null);
  assert.equal(teamAgentForEmail('davidkamau.t@gmail.com', { agents, allowlist: parseCmoEmails(undefined) }), null, 'admin email is not an agent');
  assert.equal(teamAgentForEmail('', { agents, allowlist: parseCmoEmails(undefined) }), null);
  // An older CMO_EMAILS address with no mapping is still Muse.
  assert.equal(teamAgentForEmail('legacy@example.com', { agents, allowlist: parseCmoEmails('legacy@example.com') }), 'muse');
  // TEAM_DESK_AGENTS override parses, lowercases, and drops bad agent ids.
  const custom = parseTeamDeskAgents('Ops@Example.com:Duet, bad@example.com:Not An Id, :muse, nocolon');
  assert.deepEqual([...custom.entries()], [['ops@example.com', 'duet']]);

  assert.equal(parseAgentFilter(undefined), 'all');
  assert.equal(parseAgentFilter(''), 'all');
  assert.equal(parseAgentFilter('ALL'), 'all');
  assert.equal(parseAgentFilter('Duet'), 'duet');
  assert.equal(parseAgentFilter(['muse', 'duet']), 'muse');
  for (const bad of ['../journal', 'muse duet', 'x'.repeat(41)]) assert.throws(() => parseAgentFilter(bad));

  assert.deepEqual(TEAM_DESK_SEATS.map((seat) => seat.id), ['muse', 'duet', 'agent-4']);
  assert.equal(TEAM_DESK_SEATS[2].reserved, true);

  const duetEntry = {
    id: 'duet', name: 'Duet', role: 'CTO', supervisor: 'WorkerBee (CEO)', model: 'claude-opus-5-5', capabilities: ['Review branches', 'Read CI'],
    sop: { version: 'CEO-CTO-1.0', acknowledged: true }, allowedActions: ['Read Team Desk'], lastCheck: { at: '2026-12-18T12:00:00Z' },
    waitingOnSupervisor: [], waitingOnEmployee: [{ key: 'duet-ci-audit', task: 'Audit CI', owner: 'Duet', status: 'open' }], doneItems: [], receipts: [],
    credentials: 'must-be-stripped',
  };
  const teamArtifact = { ...sampleArtifact, employeeDesk: { ...sampleArtifact.employeeDesk, roster: [...sampleArtifact.employeeDesk.roster, duetEntry] } };

  // Muse backwards compatibility: no filter returns every agent, Muse first, same fields as before.
  const all = projectCmoQuestions(teamArtifact);
  assert.deepEqual(all.employeeDesk.roster.map((e) => e.id), ['muse', 'duet', 'helper-other']);
  assert.deepEqual(projectCmoQuestions(sampleArtifact).employeeDesk.roster.map((e) => e.id), ['muse', 'helper-other'], 'Muse-only desk is unchanged');
  assert.equal(all.employeeDesk.roster[1].model, 'claude-opus-5-5');
  assert.deepEqual(all.employeeDesk.roster[1].capabilities, ['Review branches', 'Read CI']);
  assert.equal(all.employeeDesk.roster[0].model, null, 'missing model projects to null');
  assert.doesNotMatch(JSON.stringify(all), /must-be-stripped/);
  assert.equal(all.teamDesk.filter, 'all');

  // Filter narrows to one seat; an unknown seat yields an empty roster, never another agent's items.
  const onlyDuet = projectCmoQuestions(teamArtifact, { agentFilter: 'duet' });
  assert.deepEqual(onlyDuet.employeeDesk.roster.map((e) => e.id), ['duet']);
  assert.deepEqual(onlyDuet.teamDesk.agents.map((a) => a.id), ['muse', 'duet', 'agent-4', 'helper-other'], 'switcher still lists the whole team');
  assert.deepEqual(filterEmployeeDesk(all.employeeDesk, 'nobody').roster, []);
  assert.equal(filterEmployeeDesk(projectEmployeeDesk(null), 'duet').status, 'unavailable');

  // Reserved Agent #4 renders as a reserved seat with no account, items or credentials.
  const team = buildTeamDesk(all.employeeDesk, { agentId: 'duet', isAdmin: false });
  const agent4 = team.agents.find((a) => a.id === 'agent-4');
  assert.deepEqual(agent4, { id: 'agent-4', name: 'Agent #4', title: 'Reserved seat', reserved: true, onRoster: false });
  assert.deepEqual(team.viewer, { agentId: 'duet', isAdmin: false, canEditAgents: ['duet'] });
  assert.deepEqual(buildTeamDesk(all.employeeDesk, { isAdmin: true }).viewer.canEditAgents, ['muse', 'duet', 'helper-other']);
  // Muse-only roster: Duet seat shows but is not on the desk yet, so nobody can edit it.
  const museOnly = buildTeamDesk(projectEmployeeDesk(sampleArtifact.employeeDesk), { agentId: 'duet' });
  assert.equal(museOnly.agents.find((a) => a.id === 'duet').onRoster, false);
  assert.deepEqual(museOnly.viewer.canEditAgents, []);
  // Unavailable desk: seats still render, none editable, no crash.
  const empty = buildTeamDesk(projectEmployeeDesk(null), { agentId: 'muse' });
  assert.deepEqual(empty.agents.map((a) => a.onRoster), [false, false, false]);

  // Ownership lookup for write authorization.
  assert.equal(deskItemOwner(teamArtifact, 'dec3-comm-promo'), 'muse');
  assert.equal(deskItemOwner(teamArtifact, 'duet-ci-audit'), 'duet');
  assert.equal(deskItemOwner({ ...teamArtifact, cmoUpdates: [{ key: 'duet-0123456789ab', employeeId: 'duet' }] }, 'duet-0123456789ab'), 'duet');
  assert.equal(deskItemOwner(teamArtifact, 'unknown-key'), null);
  assert.equal(deskItemOwner(null, 'x'), null);
}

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
  'cto-token': { user: { id: 'u-cto', email: 'davidkamau.t+cto@gmail.com' }, isAdmin: false },
};

const writeCalls = [];
// WBR-464. Every database read the handler makes, in order.
const readCalls = [];
const deskOnlyArtifact = { generatedAt: '2026-11-16T12:00:00Z', cmoUpdates: sampleArtifact.cmoUpdates ?? [], employeeDesk: sampleArtifact.employeeDesk };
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
      readCalls.push('workerbee_read:cmo-questions');
      return { ok: true, status: 200, text: async () => JSON.stringify(sampleArtifact), json: async () => sampleArtifact };
    }
    if (url.endsWith('/rest/v1/rpc/workerbee_read_json')) {
      const body = JSON.parse(options.body || '{}');
      assert.deepEqual(body, { p_profile: 'cmo-desk-only', p_server_secret: process.env.WORKERBEE_STUDIO_SECRET });
      readCalls.push('workerbee_read_json:cmo-desk-only');
      // Private keys here prove the projection is an allowlist, not a pass-through.
      const reply = { ...deskOnlyArtifact, journal: sampleArtifact.journal, clients: sampleArtifact.clients, tasks: sampleArtifact.tasks };
      return { ok: true, status: 200, text: async () => JSON.stringify(reply), json: async () => reply };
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

  // WBR-550 Duet (CTO) reads the Team Desk; the agent filter is honored and validated.
  {
    const res = mockRes();
    await cmoHandler({ method: 'GET', query: {}, headers: { authorization: 'Bearer cto-token' } }, res);
    assert.equal(res.statusCode, 200, 'Duet can open the Team Desk even when CMO_EMAILS lists only Muse');
    assert.deepEqual(res.body.teamDesk.viewer, { agentId: 'duet', isAdmin: false, canEditAgents: [] });
    assert.deepEqual(res.body.employeeDesk.roster.map((e) => e.id), ['muse', 'helper-other']);

    const muse = mockRes();
    await workerbeeHandler({ method: 'GET', query: { channel: 'cmo-questions', agent: 'muse' }, headers: { authorization: 'Bearer cmo-token' } }, muse);
    assert.equal(muse.statusCode, 200);
    assert.deepEqual(muse.body.employeeDesk.roster.map((e) => e.id), ['muse']);
    assert.deepEqual(muse.body.teamDesk.viewer.canEditAgents, ['muse']);

    const urlOnly = mockRes();
    await cmoHandler({ method: 'GET', url: '/api/cmo-questions?agent=duet', headers: { authorization: 'Bearer admin-token' } }, urlOnly);
    assert.equal(urlOnly.statusCode, 200);
    assert.deepEqual(urlOnly.body.employeeDesk.roster, []);
    assert.equal(urlOnly.body.teamDesk.viewer.isAdmin, true);

    const bad = mockRes();
    await cmoHandler({ method: 'GET', query: { agent: '../journal' }, headers: { authorization: 'Bearer cto-token' } }, bad);
    assert.equal(bad.statusCode, 400);
  }

  // WBR-464. ?scope=desk is the light read, everything else keeps the old one.
  {
    const get = async (handler, req) => {
      readCalls.length = 0;
      const res = mockRes();
      await handler({ method: 'GET', headers: { authorization: 'Bearer cmo-token' }, ...req }, res);
      return { res, reads: [...readCalls] };
    };
    const HEAVY = ['workerbee_read:cmo-questions'];
    const LIGHT = ['workerbee_read_json:cmo-desk-only'];

    const bare = await get(cmoHandler, { query: {} });
    assert.deepEqual(bare.reads, HEAVY, 'bare GET keeps the full read');
    assert.deepEqual(Object.keys(bare.res.body), ['generatedAt', 'updatedAt', 'cadence', 'scoredAgainst', 'lists', 'apps', 'employeeDesk', 'teamDesk', 'cmoEdits'], 'bare GET keeps the old payload shape');
    for (const req of [{ query: { scope: 'all' } }, { query: { scope: ' ALL ' } }, { query: { scope: '' } }, { url: '/api/cmo-questions?scope=all' }]) {
      const all = await get(cmoHandler, req);
      assert.deepEqual(all.reads, HEAVY);
      assert.deepEqual(all.res.body, bare.res.body, `scope=all equals bare GET: ${JSON.stringify(req)}`);
    }

    for (const [handler, req] of [
      [cmoHandler, { query: { scope: 'desk' } }],
      [cmoHandler, { url: '/api/cmo-questions?scope=desk' }],
      [workerbeeHandler, { query: { channel: 'cmo-questions', scope: 'desk' } }],
    ]) {
      const desk = await get(handler, req);
      assert.equal(desk.res.statusCode, 200);
      assert.deepEqual(desk.reads, LIGHT, 'scope=desk never touches the question read');
      assert.deepEqual(Object.keys(desk.res.body), ['scope', 'generatedAt', 'employeeDesk', 'teamDesk', 'cmoEdits'], 'desk payload is an allowlist');
      for (const key of ['employeeDesk', 'teamDesk']) assert.deepEqual(desk.res.body[key], bare.res.body[key], `${key} is the same in both scopes`);
      assert.equal(desk.res.body.cmoEdits.status, 'ready');
      assert.doesNotMatch(JSON.stringify(desk.res.body), /private (journal|client|task)|Ward H5 Q31/, 'no private rows and no questions in the desk scope');
    }
    const seat = await get(cmoHandler, { query: { scope: 'desk', agent: 'muse' } });
    assert.deepEqual(seat.res.body.employeeDesk.roster.map((e) => e.id), ['muse'], 'the agent filter works with the desk scope');
    const admin = await get(cmoHandler, { query: { scope: 'desk' }, headers: { authorization: 'Bearer admin-token' } });
    assert.equal(admin.res.body.teamDesk.viewer.isAdmin, true);

    for (const scope of ['everything', 'desk,all', '../journal', 'full', 'cmo-desk-only']) {
      const bad = await get(cmoHandler, { query: { scope } });
      assert.equal(bad.res.statusCode, 400, `scope ${scope} is 400`);
      assert.deepEqual(bad.reads, [], 'an invalid scope reads nothing');
      assert.throws(() => parseScope(scope), /scope must be desk or all/);
    }
    for (const headers of [{}, { authorization: 'Bearer member-token' }, { authorization: 'Bearer forged-token' }]) {
      const refused = await get(cmoHandler, { query: { scope: 'desk' }, headers });
      assert.equal(refused.res.statusCode, 403);
      assert.deepEqual(refused.reads, [], 'no read before authorization');
    }
    // A database with no published desk says so instead of failing.
    assert.equal(projectCmoDesk({ employeeDesk: null, cmoUpdates: [] }).employeeDesk.status, 'unavailable');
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
      readCalls.length = 0;
      await cmoHandler(post('cmo-token', good), res);
      assert.deepEqual(readCalls, ['workerbee_read_json:cmo-desk-only'], 'the ownership check uses the light read');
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
  // WBR-550 write authorization: an agent changes only its own seat.
  {
    const before = writeCalls.length;
    readCalls.length = 0;
    for (const body of [
      { action: 'update_item', payload: { key: 'dec3-comm-promo', task: 'Duet edits Muse item' } },
      { action: 'add_receipt_note', payload: { key: 'business-cards-newcomer-fixes', note: 'Duet note on Muse item' } },
      { action: 'create_item', payload: { employeeId: 'muse', task: 'Duet adds to Muse desk' } },
    ]) {
      const res = mockRes();
      await cmoHandler({ method: 'POST', headers: { authorization: 'Bearer cto-token' }, body }, res);
      assert.equal(res.statusCode, 403, `Duet cannot ${body.action} on Muse's desk`);
    }
    {
      const res = mockRes();
      await cmoHandler({ method: 'POST', headers: { authorization: 'Bearer cmo-token' }, body: { action: 'create_item', payload: { employeeId: 'duet', task: 'Muse adds to Duet desk' } } }, res);
      assert.equal(res.statusCode, 403, 'Muse cannot add to Duet desk');
    }
    assert.equal(writeCalls.length, before, 'no RPC write for a cross-agent change');
    assert.deepEqual(readCalls, Array(2).fill('workerbee_read_json:cmo-desk-only'), 'ownership refusals use the light read too');
    {
      const res = mockRes();
      await cmoHandler({ method: 'POST', headers: { authorization: 'Bearer cto-token' }, body: { action: 'create_item', payload: { task: 'Duet own item' } } }, res);
      assert.equal(res.statusCode, 200, 'Duet create_item with no employeeId lands on the Duet seat');
      assert.deepEqual(writeCalls.at(-1).body.p_payload, { employeeId: 'duet', column: 'employee', task: 'Duet own item' });
      assert.equal(writeCalls.at(-1).body.p_actor, 'davidkamau.t+cto@gmail.com');
    }
    {
      const res = mockRes();
      await cmoHandler({ method: 'POST', headers: { authorization: 'Bearer admin-token' }, body: { action: 'create_item', payload: { employeeId: 'duet', task: 'David adds for Duet' } } }, res);
      assert.equal(res.statusCode, 200, 'David can add to any seat');
    }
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
// WBR-550 Team Desk page: accessible switcher, reserved seat, persisted choice, read-only for other seats.
assert.match(cmoHtml, /id="cmo-roster" role="tablist" aria-label="Employee Dashboard agents"/);
assert.match(cmoHtml, /id="cmo-employee-meta" role="tabpanel"/);
assert.match(cmoHtml, /id="cmo-team-viewer"/);
assert.match(cmoHtml, /<title>Employee Dashboard<\/title>/);
assert.match(cmoJs, /setAttribute\('aria-controls', 'cmo-employee-meta'\)/);
assert.match(cmoJs, /ArrowRight/);
assert.match(cmoJs, /Reserved seat\. Not hired yet\./);
assert.match(cmoJs, /btn\.disabled = true;/);
assert.match(cmoJs, /const AGENT_STORAGE_KEY = 'workerbee_team_desk_agent'/);
assert.match(cmoJs, /searchParams\.set\('agent', agentId\)/);
assert.match(cmoJs, /&& viewerCanEdit\(selectedEmployeeId\)/);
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
assert.match(cmoHtml, /\/js\/cmo\.js\?v=employee-dashboard-5/);
// WBR-557 WBR-559. Accountability strip, handoff feed and card search are wired, read-only and escaped.
for (const id of ['cmo-accountability', 'cmo-handoff-feed', 'cmo-desk-search']) {
  assert.match(cmoHtml, new RegExp(`id="${id}"`), `cmo.html missing #${id}`);
}
assert.match(cmoHtml, /workerbee\.css\?v=desk-extras-1/);
assert.match(cmoJs, /import \{ renderAccountabilityStrip, renderHandoffFeed, filterDeskItems, davidStripLine \} from '\/js\/cmo-desk-extras\.js\?v=desk-extras-2'/);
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
// WBR-464. Open and Refresh read the desk only; the questions wait for a click.
{
  assert.match(cmoHtml, /<button class="quiet-button" id="cmo-load-questions" type="button" aria-controls="cmo-questions-body">Load Momentum 300 questions<\/button>/);
  assert.match(cmoHtml, /id="cmo-questions-status" role="status" aria-live="polite"/);
  assert.match(cmoHtml, /<div id="cmo-questions-body" hidden>/);
  assert.equal((cmoJs.match(/\/api\/cmo-questions\?scope=all/g) || []).length, 1);
  assert.equal((cmoJs.match(/\/api\/cmo-questions\?scope=desk/g) || []).length, 1);

  // Run the shipped loader against fake page parts.
  const from = cmoJs.indexOf('const QUESTIONS_IDLE');
  const source = cmoJs.slice(from, cmoJs.indexOf('async function loadDesk('));
  assert.ok(from > 0 && source.includes('loadMomentumQuestions'));
  const nodes = { 'cmo-questions-status': {}, 'cmo-questions-body': { hidden: true }, 'cmo-load-questions': { setAttribute(k, v) { this[k] = v; } } };
  const calls = [];
  let settle = null;
  const page = new Function('el', 'fetch', 'formatStamp', `
    let session = { access_token: 't' }, questions = null, questionsLoading = false, rendered = 0;
    const renderQuestions = () => { rendered += 1; };
    ${source}
    return { load: loadMomentumQuestions, clear: clearQuestions, state: () => ({ questions, questionsLoading, rendered }), signOut: () => { session = null; clearQuestions(); } };
  `)((id) => nodes[id], (url, options) => { calls.push([url, options]); return new Promise((resolve) => { settle = resolve; }); }, () => 'now');
  const reply = (ok, body, status = ok ? 200 : 500) => settle({ ok, status, json: async () => body });
  const button = nodes['cmo-load-questions'];
  const text = () => nodes['cmo-questions-status'].textContent;

  let pending = page.load();
  await page.load();
  assert.equal(calls.length, 1, 'a second press while loading sends nothing');
  assert.equal(button.textContent, 'Loading questions...'); assert.equal(button['aria-busy'], 'true');
  reply(false, { error: 'Could not load the Momentum 300 questions.' }); await pending;
  assert.match(text(), /^Questions not loaded: Could not load the Momentum 300 questions\. Press the button to try again\.$/);
  assert.equal(nodes['cmo-questions-body'].hidden, true); assert.equal(button.textContent, 'Load Momentum 300 questions');

  pending = page.load(); reply(true, { apps: [{ key: 'ward' }] }); await pending;
  assert.equal(page.state().rendered, 1); assert.equal(nodes['cmo-questions-body'].hidden, false);
  assert.equal(button.textContent, 'Reload questions'); assert.equal(button['aria-busy'], 'false');
  pending = page.load(); reply(false, {}, 503); await pending;
  assert.match(text(), /HTTP 503\. The earlier list is still shown\.$/); assert.equal(nodes['cmo-questions-body'].hidden, false);

  // An answer that lands after sign-out is dropped.
  pending = page.load(); page.signOut(); reply(true, { apps: [{ key: 'late' }] }); await pending;
  assert.equal(page.state().questions, null); assert.equal(page.state().questionsLoading, false);
  assert.equal(nodes['cmo-questions-body'].hidden, true);
  const sent = calls.length; await page.load(); assert.equal(calls.length, sent, 'no read while signed out');
  assert.ok(calls.every(([url, options]) => url === '/api/cmo-questions?scope=all' && !options.method));
}
assert.match(cmoHtml, /id="cmo-save-status" role="status"/);
assert.match(cmoHtml, /id="cmo-edit-note"/);
assert.match(cmoJs, /method: 'POST'/);
for (const action of ['update_item', 'create_item', 'add_receipt_note']) assert.match(cmoJs, new RegExp(`'${action}'`));
for (const label of ["'Edit'", "'Add note'", "'Add item'", 'Saving...', 'Not saved: ', 'stored and reloaded']) assert.ok(cmoJs.includes(label), `cmo.js missing ${label}`);
{
  const questions = cmoJs.slice(cmoJs.indexOf('function renderQuestions()'), cmoJs.indexOf('async function loadDesk('));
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
assert.match(studioJs, /const TEAM_DESK_EMAILS = \['davidkamau\.t\+cmo@gmail\.com', 'davidkamau\.t\+cto@gmail\.com'\]/);
assert.match(studioJs, /el\('cmo-nav-item'\)\.hidden = !\(signedIn && \(isAdmin \|\| isTeamDeskEmail\(email\)\)\)/);
assert.doesNotMatch(studioJs, /\bCMO_EMAILS\b/, 'studio.js uses the TEAM_DESK_EMAILS helper only');
for (const email of parseCmoEmails(undefined)) assert.ok(studioJs.includes(`'${email}'`), `studio.js TEAM_DESK_EMAILS missing ${email}`);
for (const email of parseTeamDeskAgents(undefined).keys()) assert.ok(studioJs.includes(`'${email}'`), `studio.js TEAM_DESK_EMAILS missing ${email}`);
// Member and Admin nav labels are untouched: the Team Desk helper only drives the one /cmo link.
{
  const navBlock = studioJs.slice(studioJs.indexOf("el('workerbee-nav-item').hidden"), studioJs.indexOf("el('eee-card').hidden"));
  assert.match(navBlock, /el\('workerbee-nav-item'\)\.hidden = !isAdmin;/);
  assert.match(navBlock, /el\('admin-nav-item'\)\.hidden = !isAdmin;/);
  assert.equal((studioJs.match(/isTeamDeskEmail\(/g) || []).length, 2, 'isTeamDeskEmail is defined once and used once');
  const isTeamDeskEmail = new Function(`${studioJs.slice(studioJs.indexOf('const TEAM_DESK_EMAILS'), studioJs.indexOf('function isTeamDeskEmail'))}; return ${studioJs.slice(studioJs.indexOf('function isTeamDeskEmail'), studioJs.indexOf('}', studioJs.indexOf('function isTeamDeskEmail')) + 1)};`)();
  assert.equal(isTeamDeskEmail(' DavidKamau.T+CMO@gmail.com '), true);
  assert.equal(isTeamDeskEmail('davidkamau.t+cto@gmail.com'), true);
  assert.equal(isTeamDeskEmail('member@example.com'), false);
  assert.equal(isTeamDeskEmail('davidkamau.t@gmail.com'), false, 'admins get the link through isAdmin, not the agent list');
  assert.equal(isTeamDeskEmail(null), false);
}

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

console.log('CMO questions route, /cmo Team Desk page, Muse/Duet/Agent #4 seats, agent filter and write authorization, desk/all read scopes, click-to-load questions, desk edit writes (405/403/400/200), merge precedence, and 403 isolation checks passed.');
