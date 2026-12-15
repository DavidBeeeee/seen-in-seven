// WBR-542 (David, 2026-12-14): the glowing gold dot members already get on new
// Vault access, on the Dashboard and on /todo, for two things only:
//
//   question  a WorkerBee note that asks something and has no answer yet
//   item      a Board card that is new, or whose title, status, review request
//             or mockup changed since this viewer last opened it
//
// Same rule as js/vault-new-access.js: what is already there on a viewer's
// first load is the baseline and never lights up, and a list that failed to
// load (null) changes nothing. Remembered per signed-in viewer in this browser.
//
// A card's body, scores and "last moved" stamp are left out on purpose. The
// daily audit touches those on nearly every card, so including them would
// light the whole Board every morning and a dot would stop meaning anything.
// The execution queue is left out for the same reason: it is rewritten daily.
import { boardCards } from '/js/panels.mjs';
import { isClosedWork } from '/js/open-work.mjs';

export const PREFIX = 'workerbee_notifications_v1_';
const KINDS = ['question', 'item'];

export function emptyState() {
  return { baseline: { question: false, item: false }, seen: { question: {}, item: {} } };
}

export function parseState(raw) {
  const state = emptyState();
  if (!raw) return state;
  try {
    const data = JSON.parse(raw);
    KINDS.forEach(kind => {
      state.baseline[kind] = data?.baseline?.[kind] === true;
      const seen = data?.seen?.[kind];
      if (seen && typeof seen === 'object') {
        Object.entries(seen).forEach(([key, value]) => { if (key && typeof value === 'string') state.seen[kind][key] = value; });
      }
    });
  } catch { return emptyState(); }
  return state;
}

export const keyFor = userId => PREFIX + String(userId || 'anonymous');
export function load(storage, userId) {
  try { return parseState(storage.getItem(keyFor(userId))); } catch { return emptyState(); }
}
export function save(storage, userId, state) {
  try { storage.setItem(keyFor(userId), JSON.stringify(state)); } catch { /* private mode: nothing lights, nothing breaks */ }
}

// A question is a question mark in the words, not one inside a link.
export function asksSomething(body) {
  return String(body || '').replace(/https?:\/\/\S+/g, '').includes('?');
}

export function openQuestions(notes) {
  const list = Array.isArray(notes) ? notes : [];
  const lastReply = list.filter(note => note.author === 'david')
    .reduce((latest, note) => Math.max(latest, Date.parse(note.created_at) || 0), 0);
  // The server acknowledges WorkerBee's own outgoing notes at creation.
  // That stamp does not mean David has seen or answered the question.
  return list.filter(note => note.author === 'workerbee' && note.id
    && asksSomething(note.body) && (Date.parse(note.created_at) || 0) >= lastReply);
}

export function itemSignature(item) {
  const meta = item.metadata || {};
  return JSON.stringify([item.title || '', meta.roadmap_status || '', meta.needs_from_david || '', meta.mockup_url || '']);
}

// Everything that could light up right now. `target` is the key the page's note
// threads already use, so a dot lands on the card that holds the thread.
export function collect(state) {
  const tasks = Array.isArray(state?.tasks) ? state.tasks : null;
  const updates = Array.isArray(state?.updates) ? state.updates : null;
  if (!tasks || !updates) return { question: null, item: null };
  const question = [];
  const item = [];
  const addQuestions = (card, target, owner) => openQuestions(card.notes)
    .forEach(note => question.push({ kind: 'question', key: note.id, value: '1', target, owner, title: card.title }));
  tasks.filter(task => task.status !== 'done')
    .forEach(task => addQuestions(task, `task:${task.id}`, task.owner === 'workerbee' ? 'workerbee' : 'david'));
  boardCards({ updates }).filter(card => !isClosedWork(card)).forEach(card => {
    const meta = card.metadata || {};
    const target = `update:${card.id}`;
    const owner = meta.owner === 'david' ? 'david' : 'workerbee';
    addQuestions(card, target, owner);
    if (meta.source === 'roadmap') {
      item.push({ kind: 'item', key: meta.roadmap_item_id || card.id, value: itemSignature(card), target, owner, title: card.title });
    }
  });
  return { question, item };
}

// Pure: saved state plus what is on the page now, in; next state and the
// unread entries, out.
export function reconcile(saved, current) {
  const next = parseState(JSON.stringify(saved || emptyState()));
  const unread = [];
  KINDS.forEach(kind => {
    const entries = Array.isArray(current?.[kind]) ? current[kind] : null;
    if (!entries) return;
    entries.forEach(entry => {
      if (!next.baseline[kind]) next.seen[kind][entry.key] = entry.value;
      else if (next.seen[kind][entry.key] !== entry.value) {
        unread.push({ ...entry, reason: kind === 'question' ? 'question' : next.seen.item[entry.key] === undefined ? 'new' : 'changed' });
      }
    });
    next.baseline[kind] = true;
  });
  return { state: next, unread };
}

export function markSeen(saved, entries) {
  const next = parseState(JSON.stringify(saved || emptyState()));
  entries.forEach(entry => { next.seen[entry.kind][entry.key] = entry.value; });
  return next;
}

export function summaryText(unread) {
  const questions = unread.filter(entry => entry.kind === 'question').length;
  const items = new Set(unread.filter(entry => entry.kind === 'item').map(entry => entry.target)).size;
  return [questions && `${questions} new question${questions === 1 ? '' : 's'}`,
    items && `${items} new or changed item${items === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
}

// ── The page half ─────────────────────────────────────────────────────
// Dots are painted over cards that are already on the page, so opening one
// never rebuilds the Board under whatever David is typing.
export function createNotifier({ document, storage, userId, getState }) {
  let unread = [];

  function setDot(host, on, label) {
    if (!host) return;
    let dot = host.querySelector(':scope > .wb-new-dot');
    host.classList.toggle('has-new-dot', on);
    if (!on) { dot?.remove(); return; }
    if (!dot) {
      dot = document.createElement('i');
      dot.className = 'wb-new-dot';
      dot.setAttribute('role', 'img');
      host.append(dot);
    }
    dot.setAttribute('aria-label', label);
  }

  function paintCard(thread) {
    const target = thread.querySelector('[data-note-target]')?.dataset.noteTarget;
    const card = thread.parentElement;
    const mine = unread.filter(entry => entry.target === target);
    const questions = mine.filter(entry => entry.kind === 'question');
    card.classList.toggle('has-new-attention', mine.length > 0);
    card.querySelector(':scope > .wb-new-strip')?.remove();
    if (mine.length) {
      const strip = document.createElement('div');
      strip.className = 'wb-new-strip';
      const words = document.createElement('span');
      words.textContent = questions.length ? 'WorkerBee asked you something'
        : mine.some(entry => entry.reason === 'new') ? 'New on the list' : 'Changed since you last looked';
      const seen = document.createElement('button');
      seen.type = 'button';
      seen.textContent = 'Got it';
      seen.setAttribute('aria-label', `Got it, clear the dot on ${mine[0].title}`);
      seen.addEventListener('click', () => open(target));
      setDot(strip, true, 'New');
      strip.append(words, seen);
      card.prepend(strip);
    }
    const asked = new Set(questions.map(entry => entry.key));
    thread.querySelectorAll('[data-note-id]').forEach(note => note.classList.toggle('is-new-question', asked.has(note.dataset.noteId)));
    setDot(thread.querySelector('.task-note-label'), questions.length > 0, 'New question in this thread');
  }

  function paint() {
    document.querySelectorAll('.task-thread').forEach(paintCard);
    document.querySelectorAll('details.todo-project').forEach(group => {
      setDot(group.querySelector('summary > span'), Boolean(group.querySelector('.has-new-attention')), 'Something new in this group');
    });
    document.querySelectorAll('[data-todo-owner]').forEach(tab => {
      setDot(tab, unread.some(entry => entry.owner === tab.dataset.todoOwner), 'Something new on this list');
    });
    setDot(document.querySelector('.wb-header nav a[href="/todo"]'), unread.length > 0, 'Something new on the Todo list');
    const summary = document.getElementById('wb-new-summary');
    if (summary) {
      summary.hidden = !unread.length;
      setDot(summary, unread.length > 0, 'New');
      const words = document.getElementById('wb-new-summary-text');
      if (words) words.textContent = summaryText(unread);
      const list = document.getElementById('wb-new-summary-list');
      if (list) {
        const titles = [...new Map(unread.map(entry => [entry.target, entry.title])).values()];
        list.textContent = titles.slice(0, 3).join(' · ') + (titles.length > 3 ? ` · and ${titles.length - 3} more` : '');
      }
    }
  }

  function refresh() {
    const user = userId();
    if (!user) return;
    const result = reconcile(load(storage, user), collect(getState()));
    save(storage, user, result.state);
    unread = result.unread;
    paint();
  }

  // Only this card. Everything else unread stays lit.
  function open(target) {
    const mine = unread.filter(entry => entry.target === target);
    const user = userId();
    if (!mine.length || !user) return;
    save(storage, user, markSeen(load(storage, user), mine));
    unread = unread.filter(entry => entry.target !== target);
    paint();
  }

  // Opening the thread or reading the whole card counts as having seen it.
  document.addEventListener('click', event => {
    const hit = event.target.closest?.('.task-note-plus, .task-note-label, .queue-task-detail, .mockup-review-actions button');
    const key = hit?.closest('.queue-task, .task-item, .capture-item')?.querySelector('[data-note-target]')?.dataset.noteTarget;
    if (key) open(key);
  }, true);

  return { refresh, open, unread: () => unread };
}
