// WBR-557 WBR-559. Escaped, read-only render helpers for accountability, handoff feed and card search.
import { renderAccountabilityStrip, renderHandoffFeed, filterDeskItems, davidStripLine } from '/js/cmo-desk-extras.js?v=desk-extras-2';

const SUPABASE_URL = 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const el = (id) => document.getElementById(id);

let session = null;
let activeUserId = null;
// WBR-464. payload is the light desk read. The Momentum 300 questions are a
// separate, much larger read that happens only when someone asks for it.
let payload = null;
let questions = null;
let questionsLoading = false;
let lastGoodDesk = null;
let lastDeskRefreshAt = null;
let deskRefreshError = null;
// WBR-550. The Team Desk remembers which agent you were looking at across
// refreshes and reloads: ?agent= in the address wins, then this browser's
// last choice, then the signed-in agent's own seat, then the first seat.
const AGENT_STORAGE_KEY = 'workerbee_team_desk_agent';
const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
let selectedEmployeeId = readStoredAgent();
let deskSearchQuery = '';

// The helpers return escaped markup; DOMParser never runs scripts, so nothing here assigns innerHTML.
function mountMarkup(target, markup) {
  if (!target) return;
  if (!markup) { target.replaceChildren(); return; }
  const doc = new DOMParser().parseFromString(markup, 'text/html');
  target.replaceChildren(...doc.body.childNodes);
}
let selectedApp = null;
let selectedList = 'all';
let selectedScore = 'all';
let searchText = '';
let lastSaveMessage = '';
let openEditor = null;

function readStoredAgent() {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('agent');
    if (fromUrl && AGENT_ID_PATTERN.test(fromUrl)) return fromUrl;
    const stored = window.localStorage?.getItem(AGENT_STORAGE_KEY);
    return stored && AGENT_ID_PATTERN.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

function rememberAgent(agentId) {
  if (!agentId || !AGENT_ID_PATTERN.test(agentId)) return;
  try {
    window.localStorage?.setItem(AGENT_STORAGE_KEY, agentId);
    const url = new URL(window.location.href);
    if (url.searchParams.get('agent') !== agentId) {
      url.searchParams.set('agent', agentId);
      window.history?.replaceState(window.history.state, '', url);
    }
  } catch {
    // Ignore storage or history restrictions; the choice still holds for this visit.
  }
}

// The seats to show. Uses the server's Team Desk list when present, and
// falls back to the plain roster for an older API response.
function teamSeats(roster) {
  const agents = Array.isArray(payload?.teamDesk?.agents) ? payload.teamDesk.agents : null;
  if (agents && agents.length) {
    return agents.map((agent) => ({
      ...agent,
      onRoster: roster.some((entry) => entry.id === agent.id),
    }));
  }
  return roster.map((entry) => ({ id: entry.id, name: entry.name, title: entry.role, reserved: false, onRoster: true }));
}

function viewerCanEdit(agentId) {
  const viewer = payload?.teamDesk?.viewer;
  if (!viewer) return true;
  return Array.isArray(viewer.canEditAgents) && viewer.canEditAgents.includes(agentId);
}

function cacheKey(userId) {
  return userId ? `workerbee_cmo_desk:${userId}` : '';
}

function readCachedDesk(userId) {
  const key = cacheKey(userId);
  if (!key) return null;
  try {
    const raw = window.sessionStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.desk && Array.isArray(parsed.desk.roster) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedDesk(userId, desk, refreshedAt) {
  const key = cacheKey(userId);
  if (!key || !desk) return;
  try {
    window.sessionStorage?.setItem(key, JSON.stringify({ desk, refreshedAt }));
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
}

function clearCachedDesk(userId) {
  const key = cacheKey(userId);
  if (!key) return;
  try {
    window.sessionStorage?.removeItem(key);
  } catch {
    // Ignore storage errors on sign-out.
  }
}

function showOnly(name) {
  for (const id of ['cmo-auth-card', 'cmo-recovery-card', 'cmo-loading', 'cmo-error-card', 'cmo-app']) {
    const node = el(id);
    if (node) node.hidden = id !== name;
  }
  const signOutBtn = el('cmo-sign-out');
  if (signOutBtn) signOutBtn.hidden = !session;
}

function formatStamp(value) {
  if (!value) return 'Unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function scoreChip(score) {
  const chip = document.createElement('span');
  const label = String(score || 'UNSCORED');
  chip.className = 'count-badge m300-chip m300-' + label.replace('/', '').toLowerCase();
  chip.textContent = label;
  return chip;
}

// WBR-516. Inline desk editing. Writes go through POST /api/cmo-questions,
// which accepts only update_item, create_item and add_receipt_note. Momentum 300
// rows below have no edit controls at all.
const STATUS_OPTIONS = ['open', 'active', 'waiting', 'blocked', 'done'];
const LIMITS = { task: 200, nextAction: 500, evidenceLatest: 500, note: 1000 };

function canEditDesk() {
  return Boolean(
    session
    && payload?.cmoEdits?.status === 'ready'
    && payload?.employeeDesk?.status === 'ready'
    && !deskRefreshError
    && viewerCanEdit(selectedEmployeeId)
  );
}

function setSaveStatus(message, tone = '') {
  lastSaveMessage = message;
  const node = el('cmo-save-status');
  if (!node) return;
  node.textContent = message;
  node.className = 'cmo-save-status' + (tone ? ` is-${tone}` : '');
}

async function postDeskChange(action, changes) {
  const response = await fetch('/api/cmo-questions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, payload: changes }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Save returned HTTP ${response.status}.`);
  return body;
}

function labeledField(labelText, control) {
  const wrap = document.createElement('label');
  wrap.className = 'cmo-edit-field';
  const span = document.createElement('span');
  span.textContent = labelText;
  wrap.append(span, control);
  return wrap;
}

function textInput(value, max, multiline = false) {
  const input = document.createElement(multiline ? 'textarea' : 'input');
  if (!multiline) input.type = 'text';
  else input.rows = 3;
  input.maxLength = max;
  input.value = value || '';
  return input;
}

function buildEditorForm({ mode, item, column }) {
  const form = document.createElement('form');
  form.className = 'cmo-edit-form';
  form.noValidate = true;
  const fields = {};

  if (mode === 'note') {
    fields.note = textInput('', LIMITS.note, true);
    form.append(labeledField('Pass note', fields.note));
  } else {
    fields.task = textInput(item?.task, LIMITS.task);
    fields.nextAction = textInput(item?.nextAction, LIMITS.nextAction, true);
    fields.status = document.createElement('select');
    for (const value of STATUS_OPTIONS) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      fields.status.append(opt);
    }
    fields.status.value = STATUS_OPTIONS.includes(item?.status) ? item.status : 'open';
    fields.blocked = document.createElement('input');
    fields.blocked.type = 'checkbox';
    fields.blocked.checked = Boolean(item?.blocked);
    fields.evidenceLatest = textInput(item?.evidenceLatest, LIMITS.evidenceLatest, true);
    const blockedWrap = document.createElement('label');
    blockedWrap.className = 'cmo-edit-check';
    const blockedText = document.createElement('span');
    blockedText.textContent = 'Blocked';
    blockedWrap.append(fields.blocked, blockedText);
    form.append(
      labeledField('Task', fields.task),
      labeledField('Next action', fields.nextAction),
      labeledField('Status', fields.status),
      blockedWrap,
      labeledField('Latest note', fields.evidenceLatest),
    );
  }

  const actions = document.createElement('div');
  actions.className = 'cmo-edit-actions';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'primary-button';
  save.textContent = mode === 'note' ? 'Save note' : mode === 'create' ? 'Add item' : 'Save';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'quiet-button';
  cancel.textContent = 'Cancel';
  const status = document.createElement('p');
  status.className = 'cmo-edit-status';
  status.setAttribute('role', 'status');
  actions.append(save, cancel, status);
  form.append(actions);

  cancel.addEventListener('click', () => {
    openEditor = null;
    renderEmployeeDesk();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    let action;
    let changes;
    if (mode === 'note') {
      action = 'add_receipt_note';
      changes = { key: item.key, note: fields.note.value.trim() };
      if (!changes.note) {
        status.textContent = 'Write a note first.';
        return;
      }
    } else {
      const task = fields.task.value.trim();
      if (!task) {
        status.textContent = 'Task cannot be empty.';
        return;
      }
      const next = {
        task,
        nextAction: fields.nextAction.value.trim(),
        status: fields.status.value,
        blocked: fields.blocked.checked,
        evidenceLatest: fields.evidenceLatest.value.trim(),
      };
      if (mode === 'create') {
        action = 'create_item';
        changes = { employeeId: selectedEmployeeId || 'muse', column, ...next };
        if (!changes.nextAction) delete changes.nextAction;
        if (!changes.evidenceLatest) delete changes.evidenceLatest;
      } else {
        action = 'update_item';
        changes = { key: item.key };
        for (const [field, value] of Object.entries(next)) {
          const before = field === 'blocked' ? Boolean(item[field]) : String(item[field] || '');
          if (value !== before) changes[field] = value;
        }
        if (Object.keys(changes).length < 2) {
          status.textContent = 'Nothing changed.';
          return;
        }
      }
    }
    save.disabled = true;
    cancel.disabled = true;
    status.textContent = 'Saving...';
    setSaveStatus('Saving...', 'pending');
    try {
      await postDeskChange(action, changes);
      openEditor = null;
      setSaveStatus(`Saved ${formatStamp(new Date().toISOString())}. Reloading the desk...`, 'ok');
      await loadDesk({ isRefresh: true });
      setSaveStatus(`Saved ${formatStamp(new Date().toISOString())}. Your change is stored and reloaded.`, 'ok');
    } catch (error) {
      save.disabled = false;
      cancel.disabled = false;
      status.textContent = `Not saved: ${error.message || 'unknown error'}`;
      setSaveStatus(`Not saved: ${error.message || 'unknown error'}`, 'error');
    }
  });
  return form;
}

function editorKey(mode, key) {
  return `${mode}:${key}`;
}

function appendEditControls(card, item) {
  if (!canEditDesk()) return;
  const isOpen = (mode) => openEditor === editorKey(mode, item.key);
  const bar = document.createElement('div');
  bar.className = 'cmo-edit-bar';
  for (const [mode, label] of [['edit', 'Edit'], ['note', 'Add note']]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiet-button cmo-edit-button';
    btn.textContent = label;
    btn.setAttribute('aria-expanded', String(isOpen(mode)));
    btn.addEventListener('click', () => {
      openEditor = isOpen(mode) ? null : editorKey(mode, item.key);
      renderEmployeeDesk();
    });
    bar.append(btn);
  }
  card.append(bar);
  if (isOpen('edit')) card.append(buildEditorForm({ mode: 'edit', item }));
  if (isOpen('note')) card.append(buildEditorForm({ mode: 'note', item }));
}

function appendPassNotes(card, item) {
  const notes = Array.isArray(item.passNotes) ? item.passNotes : [];
  if (item.edited) {
    const edited = document.createElement('p');
    edited.className = 'cmo-desk-item-edited';
    edited.textContent = `${item.origin === 'created' ? 'Added' : 'Edited'} on Employee Dashboard by ${item.editedBy || 'CMO'} · ${formatStamp(item.editedAt)}`
      + (item.baseUpdatedAfterEdit ? ' · WorkerBee republished this item after your edit' : '');
    card.append(edited);
  }
  if (!notes.length) return;
  const list = document.createElement('ul');
  list.className = 'cmo-pass-notes';
  for (const note of notes.slice(-3).reverse()) {
    const li = document.createElement('li');
    li.textContent = `${formatStamp(note.at)} · ${note.by || 'CMO'}: ${note.note}`;
    list.append(li);
  }
  card.append(list);
}

function renderCreateControl(listEl, column) {
  if (!canEditDesk() || !listEl) return;
  const key = editorKey('create', column);
  if (openEditor === key) {
    const wrap = document.createElement('article');
    wrap.className = 'cmo-desk-item cmo-create-card';
    wrap.append(buildEditorForm({ mode: 'create', item: null, column }));
    listEl.prepend(wrap);
    return;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'quiet-button cmo-add-item';
  btn.textContent = 'Add item';
  btn.addEventListener('click', () => {
    openEditor = key;
    renderEmployeeDesk();
  });
  listEl.prepend(btn);
}

function renderDeskColumn(listEl, countEl, timeEl, items, sourceTime, { staleDesk, unavailableMessage }) {
  if (!listEl || !countEl || !timeEl) return;
  listEl.replaceChildren();
  const list = Array.isArray(items) ? items : [];
  countEl.textContent = unavailableMessage ? '!' : String(list.length);
  timeEl.textContent = unavailableMessage
    ? 'Source refresh unavailable'
    : `Source: ${formatStamp(sourceTime)}${staleDesk ? ' (showing last known rows, stale)' : ''}`;

  if (unavailableMessage) {
    const empty = document.createElement('p');
    empty.className = 'cmo-desk-empty is-error';
    empty.textContent = unavailableMessage;
    listEl.append(empty);
    return;
  }

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'cmo-desk-empty';
    empty.textContent = 'No open items on this side.';
    listEl.append(empty);
    return;
  }

  for (const item of list) {
    const card = document.createElement('article');
    card.className = 'cmo-desk-item' + (item.blocked ? ' is-blocked' : '') + (item.stale || staleDesk ? ' is-stale' : '');

    const head = document.createElement('div');
    head.className = 'cmo-desk-item-head';

    const keyTag = document.createElement('span');
    keyTag.className = 'status-chip';
    keyTag.textContent = item.key || 'item';
    head.append(keyTag);

    const statusTag = document.createElement('span');
    statusTag.className = 'status-chip' + (item.blocked ? ' handed-off' : '');
    statusTag.textContent = item.status || 'open';
    head.append(statusTag);

    if (item.stale || staleDesk) {
      const staleTag = document.createElement('span');
      staleTag.className = 'status-chip cmo-stale-badge';
      staleTag.textContent = 'Stale';
      head.append(staleTag);
    }
    card.append(head);

    const task = document.createElement('h3');
    task.className = 'cmo-desk-item-task';
    task.textContent = item.task || 'Untitled item';
    card.append(task);

    if (item.nextAction) {
      const next = document.createElement('p');
      next.className = 'cmo-desk-item-next';
      next.textContent = item.nextAction;
      card.append(next);
    }

    const meta = document.createElement('div');
    meta.className = 'cmo-desk-item-meta';

    const ownerSpan = document.createElement('span');
    ownerSpan.textContent = `Owner: ${item.owner || 'Unassigned'}`;
    meta.append(ownerSpan);

    if (item.track) {
      const trackSpan = document.createElement('span');
      trackSpan.textContent = `Track: ${item.track}`;
      meta.append(trackSpan);
    }

    const timeSpan = document.createElement('span');
    timeSpan.textContent = `Updated: ${formatStamp(item.sourceUpdatedAt)}`;
    meta.append(timeSpan);

    card.append(meta);

    if (item.evidenceLatest) {
      const ev = document.createElement('p');
      ev.className = 'cmo-desk-item-evidence';
      ev.textContent = `Latest note: ${item.evidenceLatest}`;
      card.append(ev);
    }

    appendPassNotes(card, item);
    appendEditControls(card, item);
    listEl.append(card);
  }
}

function renderEmployeeDesk() {
  const timestampsEl = el('cmo-desk-timestamps');
  const staleBadge = el('cmo-desk-stale');
  const alertEl = el('cmo-desk-error');
  const rosterEl = el('cmo-roster');
  const metaEl = el('cmo-employee-meta');
  const supTitle = el('cmo-col-supervisor-title');
  const empTitle = el('cmo-col-employee-title');
  const davidStrip = el('cmo-waiting-david');
  const doneDetails = el('cmo-desk-done');
  const doneSummary = el('cmo-desk-done-summary');
  const doneList = el('cmo-desk-done-list');
  if (!timestampsEl || !alertEl || !rosterEl || !metaEl) return;

  rosterEl.replaceChildren();
  metaEl.replaceChildren();
  mountMarkup(el('cmo-accountability'), '');
  mountMarkup(el('cmo-handoff-feed'), '');
  if (davidStrip) {
    davidStrip.replaceChildren();
    davidStrip.hidden = true;
  }
  if (doneList) doneList.replaceChildren();
  if (doneDetails) doneDetails.hidden = true;

  const liveDesk = payload?.employeeDesk?.status === 'ready' ? payload.employeeDesk : null;
  const activeDesk = liveDesk || lastGoodDesk;
  const isStaleDesk = Boolean(deskRefreshError || (!liveDesk && lastGoodDesk));

  if (staleBadge) staleBadge.hidden = !isStaleDesk;

  if (deskRefreshError) {
    alertEl.hidden = false;
    alertEl.textContent = `Source refresh failed (${formatStamp(deskRefreshError.at)}): ${deskRefreshError.message}`
      + (lastDeskRefreshAt ? ` Last successful refresh: ${formatStamp(lastDeskRefreshAt)}. Showing last known items labelled stale.` : '');
  } else if (payload?.employeeDesk?.status === 'unavailable' && !lastGoodDesk) {
    alertEl.hidden = false;
    alertEl.textContent = `Source refresh failed: ${payload.employeeDesk.error || 'AI employee desk source is unavailable.'}`;
  } else {
    alertEl.hidden = true;
    alertEl.textContent = '';
  }

  if (!activeDesk || !Array.isArray(activeDesk.roster) || !activeDesk.roster.length) {
    timestampsEl.textContent = 'Source unavailable. Refresh did not return an AI employee roster.';
    const unavailableMsg = payload?.employeeDesk?.error || deskRefreshError?.message || 'AI employee desk data has not been published yet.';
    renderDeskColumn(el('cmo-col-supervisor-list'), el('cmo-col-supervisor-count'), el('cmo-col-supervisor-time'), [], null, {
      staleDesk: true,
      unavailableMessage: unavailableMsg,
    });
    renderDeskColumn(el('cmo-col-employee-list'), el('cmo-col-employee-count'), el('cmo-col-employee-time'), [], null, {
      staleDesk: true,
      unavailableMessage: unavailableMsg,
    });
    return;
  }

  timestampsEl.textContent = [
    `Source: ${activeDesk.sourceFile || 'state/MUSE_OPERATIONS.json'}`,
    `Source updated: ${formatStamp(activeDesk.sourceUpdatedAt)}`,
    `Last check: ${formatStamp(activeDesk.lastCheckAt)}`,
    `Desk published: ${formatStamp(activeDesk.publishedAt)}`,
    lastDeskRefreshAt ? `Last refreshed: ${formatStamp(lastDeskRefreshAt)}` : null,
  ].filter(Boolean).join(' · ');

  const roster = activeDesk.roster;
  const seats = teamSeats(roster);
  const viewer = payload?.teamDesk?.viewer || null;
  if (!selectedEmployeeId || !roster.some((entry) => entry.id === selectedEmployeeId)) {
    const ownSeat = viewer?.agentId && roster.some((entry) => entry.id === viewer.agentId) ? viewer.agentId : null;
    selectedEmployeeId = ownSeat || roster[0].id;
  }
  const current = roster.find((entry) => entry.id === selectedEmployeeId) || roster[0];
  rememberAgent(current.id);

  const viewerLine = el('cmo-team-viewer');
  if (viewerLine) {
    const own = viewer?.agentId ? seats.find((seat) => seat.id === viewer.agentId) : null;
    viewerLine.textContent = viewer?.isAdmin
      ? 'Signed in as David. You can work every desk.'
      : own
        ? `Signed in as ${own.name}${own.title ? ` (${own.title})` : ''}. You can edit your own desk and read the rest of the team.`
        : '';
  }

  const tabButtons = [];
  for (const seat of seats) {
    const emp = roster.find((entry) => entry.id === seat.id) || null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = `cmo-agent-tab-${seat.id}`;
    const isActive = Boolean(emp && emp.id === current.id);
    btn.className = 'cmo-roster-card' + (isActive ? ' active' : '') + (emp ? '' : ' is-reserved');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));
    btn.setAttribute('aria-controls', 'cmo-employee-meta');
    btn.tabIndex = isActive ? 0 : -1;
    btn.dataset.agent = seat.id;

    const name = document.createElement('strong');
    name.textContent = `${seat.name}${seat.title ? ` (${seat.title})` : ''}`;
    const counts = document.createElement('small');
    if (emp) {
      const c = emp.counts || {};
      counts.textContent = `Supervisor: ${c.waitingOnSupervisor ?? 0} · ${emp.name}: ${c.waitingOnEmployee ?? 0} · SOP ${emp.sop?.version || 'unversioned'}`;
    } else {
      // A seat with no published desk yet: no account, no items, nothing to click into.
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
      counts.textContent = seat.reserved ? 'Reserved seat. Not hired yet.' : 'Not on the desk yet.';
    }
    btn.append(name, counts);
    if (emp) {
      btn.addEventListener('click', () => {
        selectedEmployeeId = emp.id;
        openEditor = null;
        renderEmployeeDesk();
        el(`cmo-agent-tab-${emp.id}`)?.focus();
      });
      tabButtons.push(btn);
    }
    rosterEl.append(btn);
  }
  // Arrow keys move between the agents who have a desk (WAI-ARIA tabs pattern).
  rosterEl.onkeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !tabButtons.length) return;
    const index = tabButtons.findIndex((btn) => btn.dataset.agent === current.id);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabButtons.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + tabButtons.length) % tabButtons.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabButtons.length - 1;
    event.preventDefault();
    tabButtons[next].click();
  };
  metaEl.setAttribute('aria-labelledby', `cmo-agent-tab-${current.id}`);

  const metaGrid = document.createElement('div');
  metaGrid.className = 'cmo-meta-grid';

  const makeMetaBlock = (label, lines) => {
    const box = document.createElement('div');
    box.className = 'cmo-meta-block';
    const heading = document.createElement('p');
    heading.className = 'eyebrow';
    heading.textContent = label;
    box.append(heading);
    for (const line of lines) {
      if (!line) continue;
      const p = document.createElement('p');
      p.textContent = line;
      box.append(p);
    }
    return box;
  };

  metaGrid.append(
    makeMetaBlock('Role and Supervisor', [
      `${current.name}: ${current.role}`,
      `Supervisor: ${current.supervisor || 'WorkerBee'}`,
      `Last check: ${formatStamp(current.lastCheck?.at)}`,
    ]),
    makeMetaBlock('Model and Capabilities', [
      `Model: ${current.model || 'Not published'}`,
      (current.capabilities || []).length ? `Can do: ${current.capabilities.join(', ')}` : 'Capabilities: not published yet',
    ]),
    makeMetaBlock('SOP and Acknowledgement', [
      `Version: ${current.sop?.version || 'Unknown'}`,
      `Status: ${current.sop?.acknowledged ? 'Acknowledged' : 'Pending acknowledgement'}${current.sop?.acknowledgedAt ? ` (${current.sop.acknowledgedAt})` : ''}`,
      current.sop?.executable ? `Runbook: ${current.sop.executable}` : null,
    ])
  );

  const actionsBox = document.createElement('div');
  actionsBox.className = 'cmo-meta-block';
  const actionsHead = document.createElement('p');
  actionsHead.className = 'eyebrow';
  actionsHead.textContent = 'Allowed Actions (Read-Only Visibility)';
  actionsBox.append(actionsHead);
  const actionsList = document.createElement('ul');
  actionsList.className = 'cmo-allowed-list';
  for (const act of current.allowedActions || []) {
    const li = document.createElement('li');
    li.textContent = act;
    actionsList.append(li);
  }
  actionsBox.append(actionsList);
  metaGrid.append(actionsBox);
  metaEl.append(metaGrid);

  if (Array.isArray(current.receipts) && current.receipts.length) {
    const receiptsDetails = document.createElement('details');
    receiptsDetails.className = 'cmo-receipts-details';
    const receiptsSummary = document.createElement('summary');
    receiptsSummary.textContent = `Recent check receipts (${current.receipts.length})`;
    receiptsDetails.append(receiptsSummary);

    const receiptsList = document.createElement('div');
    receiptsList.className = 'cmo-receipts-list';
    for (const r of current.receipts) {
      const row = document.createElement('article');
      row.className = 'cmo-receipt-row';
      const head = document.createElement('p');
      head.className = 'cmo-receipt-head';
      head.textContent = `${formatStamp(r.at)} · ${r.track || r.mode || 'Check'}`;
      const body = document.createElement('p');
      body.textContent = [r.task ? `Task: ${r.task}` : null, r.action ? `Action: ${r.action}` : null, r.evidence ? `Evidence: ${r.evidence}` : null, r.nextOwner ? `Next: ${r.nextOwner}` : null].filter(Boolean).join(' | ');
      row.append(head, body);
      receiptsList.append(row);
    }
    receiptsDetails.append(receiptsList);
    metaEl.append(receiptsDetails);
  }

  if (supTitle) supTitle.textContent = `Waiting on ${current.supervisor?.split(' ')[0] || 'WorkerBee'}`;
  if (empTitle) empTitle.textContent = `Waiting on ${current.name || 'Muse'}`;

  const sourceTime = activeDesk.sourceUpdatedAt || activeDesk.lastCheckAt;
  mountMarkup(el('cmo-accountability'), renderAccountabilityStrip(current.accountability));
  mountMarkup(el('cmo-handoff-feed'), renderHandoffFeed(activeDesk.handoffFeed));
  renderDeskColumn(el('cmo-col-supervisor-list'), el('cmo-col-supervisor-count'), el('cmo-col-supervisor-time'), filterDeskItems(current.waitingOnSupervisor, deskSearchQuery), sourceTime, {
    staleDesk: isStaleDesk,
    unavailableMessage: null,
  });
  renderDeskColumn(el('cmo-col-employee-list'), el('cmo-col-employee-count'), el('cmo-col-employee-time'), filterDeskItems(current.waitingOnEmployee, deskSearchQuery), sourceTime, {
    staleDesk: isStaleDesk,
    unavailableMessage: null,
  });
  renderCreateControl(el('cmo-col-supervisor-list'), 'supervisor');
  renderCreateControl(el('cmo-col-employee-list'), 'employee');

  const editNote = el('cmo-edit-note');
  if (editNote) {
    editNote.textContent = canEditDesk()
      ? 'You can edit these desk items, add items and add pass notes. Momentum 300 scores stay read-only.'
      : (payload?.cmoEdits?.status === 'ready' && payload?.employeeDesk?.status === 'ready' && !deskRefreshError && !viewerCanEdit(selectedEmployeeId))
        ? `This is ${current.name}'s desk. You can read it; only ${current.name} or David can change it.`
        : (payload?.cmoEdits?.error || 'Desk editing is paused until the desk source refreshes.');
  }
  setSaveStatus(lastSaveMessage, lastSaveMessage.startsWith('Not saved') ? 'error' : lastSaveMessage ? 'ok' : '');

  if (davidStrip && Array.isArray(current.waitingOnDavid) && current.waitingOnDavid.length) {
    davidStrip.hidden = false;
    const h = document.createElement('h3');
    h.textContent = `Waiting on David (${current.waitingOnDavid.length})`;
    davidStrip.append(h);
    for (const d of current.waitingOnDavid) {
      const p = document.createElement('p');
      p.textContent = davidStripLine(d, formatStamp);
      if (d.stale === true) p.classList.add('is-stale');
      davidStrip.append(p);
    }
  }

  if (doneDetails && doneSummary && doneList && Array.isArray(current.doneItems) && current.doneItems.length) {
    doneDetails.hidden = false;
    doneSummary.textContent = `Completed items (${current.doneItems.length})`;
    for (const doneItem of filterDeskItems(current.doneItems, deskSearchQuery)) {
      const row = document.createElement('article');
      row.className = 'cmo-desk-item is-done';
      const title = document.createElement('p');
      title.className = 'cmo-desk-item-task';
      title.textContent = `${doneItem.key}: ${doneItem.task}`;
      const detail = document.createElement('p');
      detail.className = 'cmo-desk-item-next';
      detail.textContent = `${doneItem.status} · ${doneItem.nextAction || doneItem.evidenceLatest || ''}`;
      row.append(title, detail);
      appendPassNotes(row, doneItem);
      appendEditControls(row, doneItem);
      doneList.append(row);
    }
  }
}

function renderQuestions() {
  const note = el('cmo-note');
  const tabs = el('cmo-apps');
  const cards = el('cmo-cards');
  const rowsBox = el('cmo-rows');
  const count = el('cmo-count');
  const listSelect = el('cmo-list');
  if (!note || !tabs || !cards || !rowsBox || !count || !listSelect) return;

  tabs.replaceChildren();
  cards.replaceChildren();
  rowsBox.replaceChildren();

  const apps = Array.isArray(questions?.apps) ? questions.apps : [];
  if (!apps.length) {
    note.textContent = 'No Momentum 300 question sets have been published yet.';
    count.textContent = '';
    return;
  }

  if (!selectedApp || !apps.some((app) => app.key === selectedApp)) {
    selectedApp = apps[0].key;
  }

  const currentApp = apps.find((app) => app.key === selectedApp) || apps[0];
  note.textContent = [
    currentApp.name || currentApp.key,
    currentApp.scoredOn ? `scored on ${currentApp.scoredOn}` : (currentApp.status === 'needs-score' ? 'not scored yet' : null),
    questions?.cadence ? `· ${questions.cadence}` : null,
  ].filter(Boolean).join(' ');

  for (const app of apps) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'period-tab' + (app.key === currentApp.key ? ' active' : '');
    tab.textContent = app.name || app.key;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(app.key === currentApp.key));
    tab.addEventListener('click', () => {
      selectedApp = app.key;
      selectedList = 'all';
      renderQuestions();
    });
    tabs.append(tab);
  }

  const tally = currentApp.tally || {};
  for (const label of ['PASS', 'FAIL', 'LIVE', 'N/A', 'UNSCORED']) {
    if (!tally[label]) continue;
    const card = document.createElement('div');
    card.className = 'analytics-card';
    const title = document.createElement('p');
    title.className = 'analytics-card-label';
    title.textContent = label;
    const figure = document.createElement('p');
    figure.className = 'analytics-card-figure';
    figure.textContent = String(tally[label]);
    card.append(title, figure);
    cards.append(card);
  }

  const rows = Array.isArray(currentApp.rows) ? currentApp.rows : [];
  const listLabels = new Map((questions?.lists || []).map((item) => [item.id, item]));
  const presentLists = [...new Set(rows.map((row) => row.list).filter(Boolean))];
  if (selectedList !== 'all' && !presentLists.includes(selectedList)) selectedList = 'all';

  listSelect.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = `All ${rows.length} questions`;
  listSelect.append(allOpt);
  for (const listId of presentLists) {
    const opt = document.createElement('option');
    opt.value = listId;
    opt.textContent = (listLabels.get(listId) || {}).label || listId;
    listSelect.append(opt);
  }
  listSelect.value = selectedList;

  const needle = searchText.trim().toLowerCase();
  const visible = rows.filter((row) =>
    (selectedScore === 'all' || row.score === selectedScore)
    && (selectedList === 'all' || row.list === selectedList)
    && (!needle || (`${row.question} ${row.check || ''}`).toLowerCase().includes(needle))
  );

  count.textContent = visible.length === rows.length
    ? `All ${rows.length} questions.`
    : `${visible.length} of ${rows.length} questions.`;

  let lastSection = null;
  for (const row of visible) {
    const key = `${row.list}|${row.section || ''}`;
    if (key !== lastSection) {
      lastSection = key;
      const head = document.createElement('h3');
      head.className = 'm300-section';
      const listMeta = listLabels.get(row.list);
      head.textContent = `${listMeta ? listMeta.label : (row.list || 'Questions')} · ${row.section || 'General'}`;
      rowsBox.append(head);
    }

    const item = document.createElement('article');
    item.className = 'm300-row';

    const top = document.createElement('div');
    top.className = 'm300-row-head';
    const num = document.createElement('span');
    num.className = 'm300-num';
    num.textContent = `${row.number ?? ''}.`;
    const q = document.createElement('span');
    q.className = 'm300-question';
    q.textContent = row.question || '';
    top.append(num, q, scoreChip(row.score));
    item.append(top);

    if (row.check) {
      const checkNote = document.createElement('p');
      checkNote.className = 'm300-note';
      checkNote.textContent = row.check;
      item.append(checkNote);
    }

    rowsBox.append(item);
  }
}

const QUESTIONS_IDLE = 'The questions load only when you ask for them. The desk above does not need them.';

function setQuestionsStatus(message) {
  const node = el('cmo-questions-status');
  if (node) node.textContent = message;
}

function syncQuestionsPanel() {
  const body = el('cmo-questions-body');
  const button = el('cmo-load-questions');
  if (body) body.hidden = !questions;
  if (button) {
    button.textContent = questionsLoading ? 'Loading questions...' : questions ? 'Reload questions' : 'Load Momentum 300 questions';
    button.setAttribute('aria-busy', String(questionsLoading));
  }
}

// Every sign-in starts a new visit, so an answer still on its way to an
// earlier visit is dropped even when the same person signs back in.
let questionsVisit = 0;

function clearQuestions() {
  questionsVisit += 1;
  questions = null;
  questionsLoading = false;
  setQuestionsStatus(QUESTIONS_IDLE);
  syncQuestionsPanel();
}

async function loadMomentumQuestions() {
  if (!session || questionsLoading) return;
  const visit = questionsVisit;
  questionsLoading = true;
  setQuestionsStatus('Loading every question and score...');
  syncQuestionsPanel();
  try {
    const response = await fetch('/api/cmo-questions?scope=all', {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const body = await response.json().catch(() => ({}));
    if (visit !== questionsVisit) return;
    if (!response.ok) throw new Error(body.error || `The questions returned HTTP ${response.status}.`);
    questions = body;
    renderQuestions();
    setQuestionsStatus(`Questions loaded ${formatStamp(new Date().toISOString())}. Refresh above updates the desk only.`);
  } catch (error) {
    if (visit !== questionsVisit) return;
    setQuestionsStatus(`Questions not loaded: ${error.message || 'unknown error'} `
      + (questions ? 'The earlier list is still shown.' : 'Press the button to try again.'));
  } finally {
    if (visit === questionsVisit) {
      questionsLoading = false;
      syncQuestionsPanel();
    }
  }
}

async function loadDesk({ isRefresh = false } = {}) {
  if (!session) {
    showOnly('cmo-auth-card');
    return;
  }
  const refreshBtn = el('cmo-refresh');
  if (isRefresh && payload) {
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing...';
    }
  } else {
    const cached = readCachedDesk(activeUserId);
    if (cached) {
      lastGoodDesk = cached.desk;
      lastDeskRefreshAt = cached.refreshedAt || null;
    }
    showOnly('cmo-loading');
  }

  try {
    const response = await fetch('/api/cmo-questions?scope=desk', {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Source refresh returned HTTP ${response.status}.`);
    payload = body;
    if (body.employeeDesk?.status === 'ready') {
      lastGoodDesk = body.employeeDesk;
      lastDeskRefreshAt = new Date().toISOString();
      deskRefreshError = null;
      writeCachedDesk(activeUserId, lastGoodDesk, lastDeskRefreshAt);
    } else {
      deskRefreshError = {
        message: body.employeeDesk?.error || 'AI employee desk source is unavailable.',
        at: new Date().toISOString(),
      };
    }
    renderEmployeeDesk();
    showOnly('cmo-app');
  } catch (error) {
    if (isRefresh && payload) {
      deskRefreshError = {
        message: error.message || 'Could not reach the Employee Dashboard source.',
        at: new Date().toISOString(),
      };
      renderEmployeeDesk();
      showOnly('cmo-app');
    } else {
      el('cmo-error-message').textContent = error.message || 'Could not load the Employee Dashboard.';
      showOnly('cmo-error-card');
    }
  } finally {
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh';
    }
  }
}

function handleSession(event, nextSession) {
  session = nextSession;
  if (event === 'PASSWORD_RECOVERY') {
    showOnly('cmo-recovery-card');
    return;
  }
  const userId = nextSession?.user?.id || null;
  if (!userId) {
    activeUserId = null;
    payload = null;
    clearQuestions();
    lastGoodDesk = null;
    lastDeskRefreshAt = null;
    deskRefreshError = null;
    openEditor = null;
    lastSaveMessage = '';
    showOnly('cmo-auth-card');
    return;
  }
  if (userId === activeUserId && payload) return;
  activeUserId = userId;
  clearQuestions();
  lastGoodDesk = null;
  lastDeskRefreshAt = null;
  deskRefreshError = null;
  loadDesk();
}

el('cmo-auth-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = String(el('cmo-auth-email')?.value || '').trim();
  const password = String(el('cmo-auth-password')?.value || '');
  const msg = el('cmo-auth-message');
  if (msg) msg.textContent = 'Signing in...';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error && msg) msg.textContent = error.message || 'Could not sign in.';
});

el('cmo-recovery-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = String(el('cmo-new-password')?.value || '');
  const confirm = String(el('cmo-confirm-password')?.value || '');
  const msg = el('cmo-recovery-message');
  if (password.length < 8) {
    if (msg) msg.textContent = 'Use at least 8 characters.';
    return;
  }
  if (password !== confirm) {
    if (msg) msg.textContent = 'Passwords do not match.';
    return;
  }
  if (msg) msg.textContent = 'Saving...';
  const { error } = await sb.auth.updateUser({ password });
  if (error) {
    if (msg) msg.textContent = error.message || 'Could not save password.';
    return;
  }
  if (msg) msg.textContent = 'Password saved.';
  await loadDesk();
});

// WBR-553. Back only uses browser history when the previous page was on this
// site and was not this page under either address. Otherwise it goes to Studio.
function canGoBack(referrer, origin, historyLength) {
  if (!referrer || historyLength <= 1) return false;
  try {
    const previous = new URL(referrer);
    if (previous.origin !== origin) return false;
    return !/^\/(cmo|cmo\.html|employee-dashboard)\/?$/.test(previous.pathname);
  } catch {
    return false;
  }
}

el('cmo-back-button')?.addEventListener('click', () => {
  if (canGoBack(document.referrer, window.location.origin, window.history.length)) window.history.back();
  else window.location.assign('/');
});

el('cmo-sign-out')?.addEventListener('click', async () => {
  clearCachedDesk(activeUserId);
  await sb.auth.signOut();
  session = null;
  activeUserId = null;
  payload = null;
  clearQuestions();
  lastGoodDesk = null;
  lastDeskRefreshAt = null;
  deskRefreshError = null;
  openEditor = null;
  lastSaveMessage = '';
  showOnly('cmo-auth-card');
});

el('cmo-refresh')?.addEventListener('click', () => {
  loadDesk({ isRefresh: true });
});

el('cmo-load-questions')?.addEventListener('click', () => {
  loadMomentumQuestions();
});

el('cmo-search')?.addEventListener('input', (event) => {
  searchText = String(event.target.value || '');
  renderQuestions();
});

el('cmo-verdict')?.addEventListener('change', (event) => {
  selectedScore = String(event.target.value || 'all');
  renderQuestions();
});

el('cmo-list')?.addEventListener('change', (event) => {
  selectedList = String(event.target.value || 'all');
  renderQuestions();
});

sb.auth.onAuthStateChange((event, nextSession) => {
  setTimeout(() => handleSession(event, nextSession), 0);
});

// WBR-557. Card search filters the open and completed desk cards on this page only; it never writes.
el('cmo-desk-search')?.addEventListener('input', (event) => {
  deskSearchQuery = event.target.value || '';
  renderEmployeeDesk();
});
