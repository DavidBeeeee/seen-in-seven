import { authenticatedAdmin, authenticatedUser, json } from './security.js';
import { readJsonWithBytes, recordResponseBytes } from './egress-budget.js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';
// WBR-550. The desk is now a Team Desk: Muse (CMO) and Duet (CTO) each sign in
// with their own Studio account. Both addresses are on the default allowlist.
const DEFAULT_CMO_EMAILS = ['davidkamau.t+cmo@gmail.com', 'davidkamau.t+cto@gmail.com'];
const EGRESS_MIN_RECORDED_BYTES = 1024;

// Which agent each signed-in desk account is. TEAM_DESK_AGENTS can override it
// as "email:agentId,email:agentId". Any CMO_EMAILS address without a mapping
// stays Muse, so older single-agent setups keep working unchanged.
export const DEFAULT_TEAM_DESK_AGENTS = Object.freeze({
  'davidkamau.t+cmo@gmail.com': 'muse',
  'davidkamau.t+cto@gmail.com': 'duet',
});

// The seats shown on the Team Desk, in order. A seat that is not in the
// published roster yet still renders, labelled as not on the desk yet. The
// fourth seat is reserved and never has an account or credentials.
export const TEAM_DESK_SEATS = Object.freeze([
  Object.freeze({ id: 'muse', name: 'Muse', title: 'CMO', reserved: false }),
  Object.freeze({ id: 'duet', name: 'Duet', title: 'CTO', reserved: false }),
  Object.freeze({ id: 'agent-4', name: 'Agent #4', title: 'Reserved seat', reserved: true }),
]);
const TEAM_AGENT_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function parseCmoEmails(raw = process.env.CMO_EMAILS) {
  const source = raw === undefined ? DEFAULT_CMO_EMAILS : String(raw).split(',');
  return new Set(
    source
      .map((entry) => String(entry || '').trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isCmoEmail(email, allowlist = parseCmoEmails()) {
  const normalized = String(email || '').trim().toLowerCase();
  return Boolean(normalized && allowlist.has(normalized));
}

export function parseTeamDeskAgents(raw = process.env.TEAM_DESK_AGENTS) {
  const map = new Map();
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    for (const [email, agentId] of Object.entries(DEFAULT_TEAM_DESK_AGENTS)) map.set(email, agentId);
    return map;
  }
  for (const pair of String(raw).split(',')) {
    const index = pair.lastIndexOf(':');
    if (index < 1) continue;
    const email = pair.slice(0, index).trim().toLowerCase();
    const agentId = pair.slice(index + 1).trim().toLowerCase();
    if (email && TEAM_AGENT_PATTERN.test(agentId)) map.set(email, agentId);
  }
  return map;
}

// Returns the agent id for a signed-in desk account, or null for anyone else.
export function teamAgentForEmail(email, { agents = parseTeamDeskAgents(), allowlist = parseCmoEmails() } = {}) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return null;
  if (agents.has(normalized)) return agents.get(normalized);
  if (allowlist.has(normalized)) return 'muse';
  return null;
}

// ?agent=muse|duet|all. Missing means all, which is exactly the old payload.
export function parseAgentFilter(value) {
  if (value === undefined || value === null || value === '') return 'all';
  const text = String(Array.isArray(value) ? value[0] : value).trim().toLowerCase();
  if (text === 'all') return 'all';
  if (!TEAM_AGENT_PATTERN.test(text)) throw new Error('agent must be all or a desk agent id.');
  return text;
}

// WBR-464. ?scope=desk reads only the employee desk (about 73 KB). Missing or
// "all" keeps the old payload with every Momentum 300 question (about 860 KB).
export const CMO_SCOPES = Object.freeze(['all', 'desk']);

export function parseScope(value) {
  if (value === undefined || value === null || value === '') return 'all';
  const text = String(Array.isArray(value) ? value[0] : value).trim().toLowerCase();
  if (!CMO_SCOPES.includes(text)) throw new Error('scope must be desk or all.');
  return text;
}

function requestQuery(req) {
  if (req?.query && typeof req.query === 'object') return req.query;
  try {
    return Object.fromEntries(new URL(String(req?.url || ''), 'http://local').searchParams);
  } catch {
    return {};
  }
}

// Seats plus anyone else on the published roster. Seats come first in their
// fixed order; Muse stays first, matching the single-agent desk.
export function buildTeamDesk(employeeDesk, viewer = {}, filter = 'all') {
  const roster = employeeDesk?.status === 'ready' && Array.isArray(employeeDesk.roster) ? employeeDesk.roster : [];
  const byId = new Map(roster.map((entry) => [entry.id, entry]));
  const agents = TEAM_DESK_SEATS.map((seat) => {
    const entry = byId.get(seat.id);
    return {
      id: seat.id,
      name: entry?.name || seat.name,
      title: entry?.role || seat.title,
      reserved: Boolean(seat.reserved && !entry),
      onRoster: Boolean(entry),
    };
  });
  for (const entry of roster) {
    if (TEAM_DESK_SEATS.some((seat) => seat.id === entry.id)) continue;
    agents.push({ id: entry.id, name: entry.name || entry.id, title: entry.role || '', reserved: false, onRoster: true });
  }
  return {
    agents,
    filter,
    viewer: {
      agentId: viewer.agentId || null,
      isAdmin: Boolean(viewer.isAdmin),
      canEditAgents: viewer.isAdmin
        ? agents.filter((agent) => agent.onRoster).map((agent) => agent.id)
        : agents.filter((agent) => agent.onRoster && agent.id === viewer.agentId).map((agent) => agent.id),
    },
  };
}

// Limits the desk to one agent's seat when asked. 'all' returns it unchanged.
export function filterEmployeeDesk(employeeDesk, filter = 'all') {
  if (!employeeDesk || employeeDesk.status !== 'ready' || filter === 'all') return employeeDesk;
  return { ...employeeDesk, roster: employeeDesk.roster.filter((entry) => entry.id === filter) };
}

// Which desk agent owns an item key, from the published roster and any
// CMO-created rows. Null when the key is unknown (the RPC then answers 404).
export function deskItemOwner(artifact, key) {
  const desk = artifact?.employeeDesk;
  for (const entry of Array.isArray(desk?.roster) ? desk.roster : []) {
    for (const list of ['waitingOnSupervisor', 'waitingOnEmployee', 'waitingOnDavid', 'doneItems']) {
      if (Array.isArray(entry?.[list]) && entry[list].some((item) => item?.key === key)) return String(entry.id || '') || null;
    }
  }
  const created = Array.isArray(artifact?.cmoUpdates) ? artifact.cmoUpdates.find((row) => row?.key === key) : null;
  return created?.employeeId ? String(created.employeeId) : null;
}

function bearerToken(req) {
  const value = String(req.headers?.authorization || '');
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}

function projectRow(row) {
  return {
    list: row?.list ?? null,
    number: row?.number ?? null,
    section: row?.section ?? null,
    question: String(row?.question || ''),
    score: String(row?.score ?? row?.verdict ?? 'UNSCORED'),
    check: String(row?.check ?? row?.note ?? ''),
  };
}

function projectDeskItem(item) {
  return {
    key: String(item?.key || ''),
    track: item?.track ? String(item.track) : null,
    task: String(item?.task || ''),
    nextAction: String(item?.nextAction || ''),
    owner: String(item?.owner || ''),
    status: String(item?.status || 'open'),
    sourceUpdatedAt: item?.sourceUpdatedAt ?? null,
    stale: Boolean(item?.stale),
    blocked: Boolean(item?.blocked),
    evidenceLatest: String(item?.evidenceLatest || ''),
  };
}

function projectDeskReceipt(receipt) {
  return {
    at: receipt?.at ?? null,
    mode: String(receipt?.mode || ''),
    museRead: String(receipt?.museRead || ''),
    track: String(receipt?.track || ''),
    task: String(receipt?.task || ''),
    decision: String(receipt?.decision || ''),
    action: String(receipt?.action || ''),
    evidence: String(receipt?.evidence || ''),
    blocker: receipt?.blocker ? String(receipt.blocker) : null,
    nextOwner: String(receipt?.nextOwner || ''),
  };
}

const HANDOFF_SPEAKERS = new Set(['workerbee', 'muse', 'duet', 'team']);

function safeCount(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

function projectAccountability(raw) {
  const a = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const demerits = (Array.isArray(a.demerits) ? a.demerits : [])
    .filter((d) => d && typeof d === 'object' && !Array.isArray(d))
    .map((d) => ({
      id: String(d.id || ''),
      date: String(d.date || ''),
      boardId: String(d.boardId || ''),
      issuedBy: String(d.issuedBy || ''),
      reason: String(d.reason || ''),
      rule: String(d.rule || ''),
    }));
  const p = a.probation && typeof a.probation === 'object' && !Array.isArray(a.probation) ? a.probation : {};
  const requiredPasses = safeCount(p.requiredPasses);
  return {
    demeritCount: Math.max(safeCount(a.demeritCount), demerits.length),
    demerits,
    probation: {
      active: p.active === true,
      requiredPasses,
      completedPasses: Math.min(safeCount(p.completedPasses), requiredPasses),
      scope: String(p.scope || ''),
      rule: String(p.rule || ''),
    },
  };
}

function projectHandoffFeed(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .slice(0, 12)
    .map((item) => {
      const speaker = typeof item.speaker === 'string' ? item.speaker.trim().toLowerCase() : '';
      return {
        speaker: HANDOFF_SPEAKERS.has(speaker) ? speaker : 'team',
        at: typeof item.at === 'string' ? item.at : (item.at == null ? '' : String(item.at)),
        heading: String(item.heading || ''),
        summary: String(item.summary || ''),
      };
    });
}

function projectEmployee(entry) {
  const waitingOnSupervisor = Array.isArray(entry?.waitingOnSupervisor) ? entry.waitingOnSupervisor.map(projectDeskItem) : [];
  const waitingOnEmployee = Array.isArray(entry?.waitingOnEmployee) ? entry.waitingOnEmployee.map(projectDeskItem) : [];
  const waitingOnDavid = Array.isArray(entry?.waitingOnDavid) ? entry.waitingOnDavid.map(projectDeskItem) : [];
  const doneItems = Array.isArray(entry?.doneItems) ? entry.doneItems.map(projectDeskItem) : [];
  const receipts = Array.isArray(entry?.receipts) ? entry.receipts.map(projectDeskReceipt) : [];
  const sop = entry?.sop && typeof entry.sop === 'object' ? entry.sop : {};
  const lastCheck = entry?.lastCheck && typeof entry.lastCheck === 'object' ? entry.lastCheck : {};
  return {
    id: String(entry?.id || ''),
    name: String(entry?.name || ''),
    role: String(entry?.role || ''),
    supervisor: String(entry?.supervisor || ''),
    model: entry?.model ? String(entry.model) : null,
    capabilities: Array.isArray(entry?.capabilities) ? entry.capabilities.map((c) => String(c || '')).filter(Boolean) : [],
    sop: {
      version: sop.version ?? null,
      status: sop.status ?? null,
      acknowledged: Boolean(sop.acknowledged),
      acknowledgedAt: sop.acknowledgedAt ?? null,
      executable: sop.executable ?? null,
    },
    allowedActions: Array.isArray(entry?.allowedActions) ? entry.allowedActions.map((a) => String(a || '')).filter(Boolean) : [],
    lastCheck: {
      at: lastCheck.at ?? null,
      museLastEntry: lastCheck.museLastEntry ?? null,
      lastWorkerBeeEntry: lastCheck.lastWorkerBeeEntry ?? null,
      mode: lastCheck.mode ?? null,
      nextOwner: lastCheck.nextOwner ?? null,
    },
    counts: {
      waitingOnSupervisor: waitingOnSupervisor.length,
      waitingOnEmployee: waitingOnEmployee.length,
      waitingOnDavid: waitingOnDavid.length,
      done: doneItems.length,
    },
    accountability: projectAccountability(entry?.accountability),
    waitingOnSupervisor,
    waitingOnEmployee,
    waitingOnDavid,
    doneItems,
    receipts,
  };
}

export function projectEmployeeDesk(rawDesk) {
  const desk = rawDesk && typeof rawDesk === 'object' ? rawDesk : null;
  if (!desk || !Array.isArray(desk.roster)) {
    return {
      status: 'unavailable',
      schemaVersion: 1,
      sourceFile: 'state/MUSE_OPERATIONS.json',
      sourceUpdatedAt: null,
      lastCheckAt: null,
      publishedAt: null,
      outboxPendingCount: null,
      error: 'AI employee desk data is not published in the database yet (migration 2026-12-01-workerbee-cmo-desk.sql pending integration).',
      handoffFeed: [],
      roster: [],
    };
  }
  const roster = desk.roster.filter((entry) => entry && entry.id).map(projectEmployee);
  // Muse first, then Duet and the other Team Desk seats, then everyone else
  // in published order (Array.prototype.sort is stable).
  const seatRank = (id) => {
    const index = TEAM_DESK_SEATS.findIndex((seat) => seat.id === id);
    return index === -1 ? TEAM_DESK_SEATS.length : index;
  };
  roster.sort((left, right) => seatRank(left.id) - seatRank(right.id));
  return {
    status: 'ready',
    schemaVersion: Number(desk.schemaVersion || 1),
    sourceFile: String(desk.sourceFile || 'state/MUSE_OPERATIONS.json'),
    sourceUpdatedAt: desk.sourceUpdatedAt ?? null,
    lastCheckAt: desk.lastCheckAt ?? null,
    publishedAt: desk.publishedAt ?? null,
    outboxPendingCount: Number.isFinite(Number(desk.outboxPendingCount)) ? Number(desk.outboxPendingCount) : null,
    error: null,
    handoffFeed: projectHandoffFeed(desk.handoffFeed),
    roster,
  };
}

// WBR-516. CMO desk edits. Muse (CMO_EMAILS) and Studio admins can edit the
// open items on the published AI employee desk, add their own items, and add
// pass notes. Edits live in cmo_desk_updates and are written only through the
// cmo_desk_write RPC; Momentum 300 rows are never writable from here.
export const CMO_WRITE_ACTIONS = Object.freeze(['update_item', 'create_item', 'add_receipt_note']);
export const CMO_STATUSES = Object.freeze(['open', 'active', 'waiting', 'blocked', 'done']);
export const CMO_FIELD_LIMITS = Object.freeze({ task: 200, nextAction: 500, evidenceLatest: 500, note: 1000 });
const CMO_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
const CMO_EMPLOYEE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CMO_BODY_MAX_BYTES = 4096;
const ACTION_FIELDS = Object.freeze({
  update_item: ['key', 'task', 'nextAction', 'status', 'blocked', 'evidenceLatest'],
  create_item: ['employeeId', 'column', 'task', 'nextAction', 'status', 'blocked', 'evidenceLatest'],
  add_receipt_note: ['key', 'note'],
});
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanText(value, field, { required = false } = {}) {
  if (typeof value !== 'string') throw new Error(`${field} must be text.`);
  const text = value.replace(CONTROL_CHARS, '').trim();
  if (required && !text) throw new Error(`${field} cannot be empty.`);
  if (text.length > CMO_FIELD_LIMITS[field]) throw new Error(`${field} must be at most ${CMO_FIELD_LIMITS[field]} characters.`);
  return text;
}

// Returns { action, payload } or throws with a message safe to show Muse.
export function validateCmoWrite(body) {
  let source = body;
  if (typeof source === 'string') {
    if (source.length > CMO_BODY_MAX_BYTES) throw new Error('Request is too large.');
    try { source = JSON.parse(source); } catch { throw new Error('Request body must be JSON.'); }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('Request body must be an object.');
  if (JSON.stringify(source).length > CMO_BODY_MAX_BYTES) throw new Error('Request is too large.');
  for (const field of Object.keys(source)) {
    if (field !== 'action' && field !== 'payload') throw new Error(`Field ${field} is not allowed.`);
  }
  const action = String(source.action || '');
  if (!CMO_WRITE_ACTIONS.includes(action)) throw new Error('Unknown CMO desk action.');
  const input = source.payload;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('payload must be an object.');
  const allowed = ACTION_FIELDS[action];
  for (const field of Object.keys(input)) {
    if (!allowed.includes(field)) throw new Error(`Field ${field} is not allowed for ${action}.`);
  }

  const payload = {};
  if (action !== 'create_item') {
    const key = typeof input.key === 'string' ? input.key.trim() : '';
    if (!CMO_KEY_PATTERN.test(key)) throw new Error('A valid item key is required.');
    payload.key = key;
  }
  if (action === 'add_receipt_note') {
    payload.note = cleanText(input.note, 'note', { required: true });
    return { action, payload };
  }
  if (action === 'create_item') {
    const employeeId = input.employeeId === undefined ? 'muse' : String(input.employeeId || '').trim();
    if (!CMO_EMPLOYEE_PATTERN.test(employeeId)) throw new Error('employeeId is not allowed.');
    const column = input.column === undefined ? 'employee' : String(input.column || '');
    if (!['employee', 'supervisor'].includes(column)) throw new Error('column must be employee or supervisor.');
    payload.employeeId = employeeId;
    payload.column = column;
    if (input.task === undefined) throw new Error('task is required.');
  }
  if (input.task !== undefined) payload.task = cleanText(input.task, 'task', { required: true });
  if (input.nextAction !== undefined) payload.nextAction = cleanText(input.nextAction, 'nextAction');
  if (input.evidenceLatest !== undefined) payload.evidenceLatest = cleanText(input.evidenceLatest, 'evidenceLatest');
  if (input.status !== undefined) {
    if (!CMO_STATUSES.includes(input.status)) throw new Error('status is not allowed.');
    payload.status = input.status;
  }
  if (input.blocked !== undefined) {
    if (typeof input.blocked !== 'boolean') throw new Error('blocked must be true or false.');
    payload.blocked = input.blocked;
  }
  if (action === 'update_item' && Object.keys(payload).length < 2) throw new Error('Change at least one field.');
  return { action, payload };
}

function optionalText(value) {
  return value === null || value === undefined ? null : String(value);
}

export function projectCmoUpdate(row) {
  const notes = Array.isArray(row?.passNotes) ? row.passNotes : [];
  return {
    key: String(row?.key || ''),
    employeeId: String(row?.employeeId || 'muse'),
    column: row?.column === 'supervisor' ? 'supervisor' : row?.column === 'employee' ? 'employee' : null,
    origin: row?.origin === 'created' ? 'created' : 'edit',
    task: optionalText(row?.task),
    nextAction: optionalText(row?.nextAction),
    status: CMO_STATUSES.includes(row?.status) ? row.status : null,
    blocked: typeof row?.blocked === 'boolean' ? row.blocked : null,
    evidenceLatest: optionalText(row?.evidenceLatest),
    passNotes: notes.slice(-50).map((note) => ({
      at: note?.at ?? null,
      by: String(note?.by || ''),
      note: String(note?.note || ''),
    })),
    updatedBy: String(row?.updatedBy || ''),
    updatedAt: row?.updatedAt ?? null,
    createdAt: row?.createdAt ?? null,
  };
}

const DESK_LISTS = ['waitingOnSupervisor', 'waitingOnEmployee', 'waitingOnDavid', 'doneItems'];

function applyUpdate(item, update) {
  const merged = { ...item };
  for (const field of ['task', 'nextAction', 'status', 'evidenceLatest']) {
    if (update[field] !== null) merged[field] = update[field];
  }
  if (update.blocked !== null) merged.blocked = update.blocked;
  merged.edited = true;
  merged.editedBy = update.updatedBy;
  merged.editedAt = update.updatedAt;
  merged.passNotes = update.passNotes;
  merged.origin = update.origin;
  // A WorkerBee republish newer than the CMO edit stays visible as a flag.
  const baseTime = Date.parse(item.sourceUpdatedAt || '');
  const editTime = Date.parse(update.updatedAt || '');
  merged.baseUpdatedAfterEdit = Number.isFinite(baseTime) && Number.isFinite(editTime) && baseTime > editTime;
  return merged;
}

// Merge precedence: a non-null CMO edit field wins over the published item;
// null keeps the published value. Items marked done move to doneItems, a
// reopened done item returns to the employee's own column, and CMO-created
// items join the column they were created in.
export function mergeCmoUpdates(employeeDesk, rawUpdates) {
  const updates = Array.isArray(rawUpdates) ? rawUpdates.map(projectCmoUpdate).filter((u) => u.key) : [];
  if (!employeeDesk || employeeDesk.status !== 'ready' || !updates.length) return employeeDesk;
  const byKey = new Map(updates.map((update) => [update.key, update]));
  const used = new Set();
  const roster = employeeDesk.roster.map((employee) => {
    const lists = Object.fromEntries(DESK_LISTS.map((name) => [name, []]));
    for (const name of DESK_LISTS) {
      for (const item of employee[name] || []) {
        const update = byKey.get(item.key);
        if (!update) { lists[name].push(item); continue; }
        used.add(item.key);
        const merged = applyUpdate(item, update);
        if (name !== 'doneItems' && merged.status === 'done') lists.doneItems.push(merged);
        else if (name === 'doneItems' && merged.status !== 'done') lists.waitingOnEmployee.push(merged);
        else lists[name].push(merged);
      }
    }
    for (const update of updates) {
      if (used.has(update.key) || update.origin !== 'created' || update.employeeId !== employee.id) continue;
      used.add(update.key);
      const created = applyUpdate(projectDeskItem({
        key: update.key,
        task: update.task || '',
        owner: update.column === 'supervisor' ? (employee.supervisor || 'WorkerBee') : employee.name,
        status: update.status || 'open',
        sourceUpdatedAt: update.createdAt,
      }), update);
      const target = created.status === 'done' ? 'doneItems' : update.column === 'supervisor' ? 'waitingOnSupervisor' : 'waitingOnEmployee';
      lists[target].push(created);
    }
    return {
      ...employee,
      ...lists,
      counts: {
        waitingOnSupervisor: lists.waitingOnSupervisor.length,
        waitingOnEmployee: lists.waitingOnEmployee.length,
        waitingOnDavid: lists.waitingOnDavid.length,
        done: lists.doneItems.length,
      },
    };
  });
  return { ...employeeDesk, roster };
}

export function projectCmoQuestions(artifact, { viewer = null, agentFilter = 'all' } = {}) {
  const source = artifact && typeof artifact === 'object' ? artifact : {};
  const metaApps = Array.isArray(source.apps) ? source.apps : [];
  const scoredMap = source.scored && typeof source.scored === 'object' ? source.scored : {};
  const metaByKey = new Map(metaApps.filter((app) => app && app.key).map((app) => [app.key, app]));

  const keys = [];
  for (const app of metaApps) {
    if (app?.key && !keys.includes(app.key)) keys.push(app.key);
  }
  for (const key of Object.keys(scoredMap)) {
    if (!keys.includes(key)) keys.push(key);
  }
  // Ward first, then the remaining Momentum Hub apps in their existing order.
  keys.sort((left, right) => (left === 'ward' ? -1 : right === 'ward' ? 1 : 0));

  const apps = keys.map((key) => {
    const meta = metaByKey.get(key) || {};
    const entry = scoredMap[key] || {};
    const rows = Array.isArray(entry.rows) ? entry.rows.map(projectRow) : [];
    return {
      key,
      name: meta.name || key,
      questionSet: meta.questionSet || null,
      questionCount: meta.questionCount ?? rows.length,
      scoredOn: meta.scoredOn || null,
      status: meta.status || null,
      tally: entry.tally && typeof entry.tally === 'object' ? entry.tally : {},
      rows,
    };
  });

  const lists = Array.isArray(source.lists)
    ? source.lists.map((item) => ({
      id: item?.id ?? null,
      label: item?.label ?? null,
      asks: item?.asks ?? null,
    }))
    : [];

  return {
    generatedAt: source.generatedAt ?? null,
    updatedAt: source.updatedAt ?? null,
    cadence: source.cadence ?? null,
    scoredAgainst: source.scoredAgainst ?? null,
    lists,
    apps,
    ...projectTeamDeskFields(source, viewer, agentFilter),
    cmoEdits: projectCmoEdits(source),
  };
}

// The desk half of the payload, field for field the same as in the full one.
// It has no apps or lists keys, so a caller cannot mistake "not loaded" for
// "no question sets published".
export function projectCmoDesk(artifact, { viewer = null, agentFilter = 'all' } = {}) {
  const source = artifact && typeof artifact === 'object' ? artifact : {};
  return {
    scope: 'desk',
    generatedAt: source.generatedAt ?? null,
    ...projectTeamDeskFields(source, viewer, agentFilter),
    cmoEdits: projectCmoEdits(source),
  };
}

function projectCmoEdits(source) {
  return Array.isArray(source.cmoUpdates)
    ? { status: 'ready', count: source.cmoUpdates.length, error: null }
    : { status: 'unavailable', count: 0, error: 'Desk editing turns on once migration 2026-12-05-cmo-desk-edits.sql is applied.' };
}

function projectTeamDeskFields(source, viewer, agentFilter) {
  const fullDesk = mergeCmoUpdates(projectEmployeeDesk(source.employeeDesk), source.cmoUpdates);
  const fields = { employeeDesk: filterEmployeeDesk(fullDesk, agentFilter) };
  // teamDesk is additive: callers that ignore it see the old payload shape.
  fields.teamDesk = buildTeamDesk(fullDesk, viewer || {}, agentFilter);
  return fields;
}

const readCmoQuestions = (token, serverSecret) => readCmoProfile('workerbee_read', 'cmo-questions', token, serverSecret);
const readCmoDesk = (token, serverSecret) => readCmoProfile('workerbee_read_json', 'cmo-desk-only', token, serverSecret);

async function readCmoProfile(rpc, profile, token, serverSecret) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpc}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_profile: profile, p_server_secret: serverSecret }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`CMO ${profile} read failed (${response.status}): ${detail.slice(0, 240)}`);
  }
  const { data, bytes } = await readJsonWithBytes(response);
  if (bytes >= EGRESS_MIN_RECORDED_BYTES && token !== SUPABASE_ANON_KEY) {
    await recordResponseBytes({
      supabaseUrl: SUPABASE_URL,
      anonKey: SUPABASE_ANON_KEY,
      userToken: token,
      route: 'cmo-questions-api',
      reader: `${rpc}:${profile}`,
      bytes,
    });
  }
  return data;
}

async function writeCmoDesk(token, serverSecret, actor, action, payload) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/cmo_desk_write`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_action: action, p_payload: payload, p_server_secret: serverSecret, p_actor: actor }),
  });
  const text = await response.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) {
    const code = String(data?.code || '');
    const message = String(data?.message || '').slice(0, 200);
    if (code === '22023') return { status: 400, body: { error: message || 'That change is not allowed.' } };
    if (code === 'P0002') return { status: 404, body: { error: message || 'That desk item was not found.' } };
    if (code === '42501') return { status: 403, body: { error: 'CMO access requires a signed-in CMO account.' } };
    throw new Error(`CMO desk write failed (${response.status}): ${text.slice(0, 240)}`);
  }
  return { status: 200, body: { ok: true, update: projectCmoUpdate(data) } };
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });

  // Team Desk accounts (Muse +cmo, Duet +cto, any CMO_EMAILS address), plus
  // Studio admins so David can see exactly what the agents see (David,
  // 2026-11-17: "GIVE ME ACCESS TO HER CMO PAGEEEE!").
  const user = await authenticatedUser(req);
  const agentId = user ? teamAgentForEmail(user.email) : null;
  const isAdmin = Boolean(user && !agentId && await authenticatedAdmin(req));
  if (!user || (!agentId && !isAdmin)) {
    return json(res, 403, { error: 'CMO access requires a signed-in CMO account.' });
  }
  const viewer = { agentId, isAdmin };

  const serverSecret = process.env.WORKERBEE_STUDIO_SECRET;
  if (!serverSecret || serverSecret.length < 32) {
    return json(res, 500, { error: 'CMO question feed is not configured.' });
  }

  if (req.method === 'POST') {
    let write;
    try {
      write = validateCmoWrite(req.body);
    } catch (error) {
      return json(res, 400, { error: error.message || 'That change is not allowed.' });
    }
    try {
      // An agent writes only to its own seat. Admins can write to any seat.
      if (!isAdmin) {
        if (write.action === 'create_item') {
          if (write.payload.employeeId === 'muse' && agentId !== 'muse' && !hasExplicitEmployee(req.body)) {
            write.payload.employeeId = agentId;
          }
          if (write.payload.employeeId !== agentId) {
            return json(res, 403, { error: 'Team Desk agents can only add items to their own desk.' });
          }
        } else {
          const artifact = await readCmoDesk(bearerToken(req), serverSecret);
          const owner = deskItemOwner(artifact, write.payload.key);
          if (owner && owner !== agentId) {
            return json(res, 403, { error: 'Team Desk agents can only change their own desk items.' });
          }
        }
      }
      const actor = String(user.email || user.id || '').trim().toLowerCase().slice(0, 200);
      const result = await writeCmoDesk(bearerToken(req), serverSecret, actor, write.action, write.payload);
      return json(res, result.status, result.body);
    } catch (error) {
      console.error('CMO desk write error:', error);
      return json(res, 500, { error: 'Could not save that desk change.' });
    }
  }

  let agentFilter;
  let scope;
  try {
    const query = requestQuery(req);
    agentFilter = parseAgentFilter(query.agent);
    scope = parseScope(query.scope);
  } catch (error) {
    return json(res, 400, { error: error.message });
  }

  try {
    if (scope === 'desk') {
      const desk = await readCmoDesk(bearerToken(req), serverSecret);
      return json(res, 200, projectCmoDesk(desk, { viewer, agentFilter }));
    }
    const artifact = await readCmoQuestions(bearerToken(req), serverSecret);
    return json(res, 200, projectCmoQuestions(artifact, { viewer, agentFilter }));
  } catch (error) {
    console.error('CMO questions API error:', error);
    return json(res, 500, { error: scope === 'desk' ? 'Could not load the Employee Dashboard desk.' : 'Could not load the Momentum 300 questions.' });
  }
}

function hasExplicitEmployee(body) {
  let source = body;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { return false; }
  }
  return Boolean(source?.payload && Object.prototype.hasOwnProperty.call(source.payload, 'employeeId'));
}
