const SUPABASE_URL = 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const el = (id) => document.getElementById(id);

let session = null;
let activeUserId = null;
let payload = null;
let lastGoodDesk = null;
let lastDeskRefreshAt = null;
let deskRefreshError = null;
let selectedEmployeeId = null;
let selectedApp = null;
let selectedList = 'all';
let selectedScore = 'all';
let searchText = '';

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
  if (!selectedEmployeeId || !roster.some((entry) => entry.id === selectedEmployeeId)) {
    selectedEmployeeId = roster[0].id;
  }
  const current = roster.find((entry) => entry.id === selectedEmployeeId) || roster[0];

  for (const emp of roster) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmo-roster-card' + (emp.id === current.id ? ' active' : '');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(emp.id === current.id));

    const name = document.createElement('strong');
    name.textContent = `${emp.name} (${emp.role})`;
    const counts = document.createElement('small');
    const c = emp.counts || {};
    counts.textContent = `Supervisor: ${c.waitingOnSupervisor ?? 0} · ${emp.name}: ${c.waitingOnEmployee ?? 0} · SOP ${emp.sop?.version || 'unversioned'}`;
    btn.append(name, counts);
    btn.addEventListener('click', () => {
      selectedEmployeeId = emp.id;
      renderEmployeeDesk();
    });
    rosterEl.append(btn);
  }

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
  renderDeskColumn(el('cmo-col-supervisor-list'), el('cmo-col-supervisor-count'), el('cmo-col-supervisor-time'), current.waitingOnSupervisor, sourceTime, {
    staleDesk: isStaleDesk,
    unavailableMessage: null,
  });
  renderDeskColumn(el('cmo-col-employee-list'), el('cmo-col-employee-count'), el('cmo-col-employee-time'), current.waitingOnEmployee, sourceTime, {
    staleDesk: isStaleDesk,
    unavailableMessage: null,
  });

  if (davidStrip && Array.isArray(current.waitingOnDavid) && current.waitingOnDavid.length) {
    davidStrip.hidden = false;
    const h = document.createElement('h3');
    h.textContent = `Waiting on David (${current.waitingOnDavid.length})`;
    davidStrip.append(h);
    for (const d of current.waitingOnDavid) {
      const p = document.createElement('p');
      p.textContent = `${d.key}: ${d.task} (${formatStamp(d.sourceUpdatedAt)})`;
      davidStrip.append(p);
    }
  }

  if (doneDetails && doneSummary && doneList && Array.isArray(current.doneItems) && current.doneItems.length) {
    doneDetails.hidden = false;
    doneSummary.textContent = `Completed items (${current.doneItems.length})`;
    for (const doneItem of current.doneItems) {
      const row = document.createElement('article');
      row.className = 'cmo-desk-item is-done';
      const title = document.createElement('p');
      title.className = 'cmo-desk-item-task';
      title.textContent = `${doneItem.key}: ${doneItem.task}`;
      const detail = document.createElement('p');
      detail.className = 'cmo-desk-item-next';
      detail.textContent = `${doneItem.status} · ${doneItem.nextAction || doneItem.evidenceLatest || ''}`;
      row.append(title, detail);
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

  const apps = Array.isArray(payload?.apps) ? payload.apps : [];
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
    payload?.cadence ? `· ${payload.cadence}` : null,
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
  const listLabels = new Map((payload?.lists || []).map((item) => [item.id, item]));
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

function render() {
  renderEmployeeDesk();
  renderQuestions();
}

async function loadQuestions({ isRefresh = false } = {}) {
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
    const response = await fetch('/api/cmo-questions', {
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
    render();
    showOnly('cmo-app');
  } catch (error) {
    if (isRefresh && payload) {
      deskRefreshError = {
        message: error.message || 'Could not reach the CMO desk source.',
        at: new Date().toISOString(),
      };
      renderEmployeeDesk();
      showOnly('cmo-app');
    } else {
      el('cmo-error-message').textContent = error.message || 'Could not load CMO desk.';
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
    lastGoodDesk = null;
    lastDeskRefreshAt = null;
    deskRefreshError = null;
    showOnly('cmo-auth-card');
    return;
  }
  if (userId === activeUserId && payload) return;
  activeUserId = userId;
  lastGoodDesk = null;
  lastDeskRefreshAt = null;
  deskRefreshError = null;
  loadQuestions();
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
  await loadQuestions();
});

el('cmo-sign-out')?.addEventListener('click', async () => {
  clearCachedDesk(activeUserId);
  await sb.auth.signOut();
  session = null;
  activeUserId = null;
  payload = null;
  lastGoodDesk = null;
  lastDeskRefreshAt = null;
  deskRefreshError = null;
  showOnly('cmo-auth-card');
});

el('cmo-refresh')?.addEventListener('click', () => {
  loadQuestions({ isRefresh: true });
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
