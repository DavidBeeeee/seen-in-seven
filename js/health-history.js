const DAY = 86400;
const PAGE = 60;
const HISTORY_LIMIT = 20000;
export const MEASURES = {
  hr: ['Heart rate', 'bpm'],
  spo2: ['Blood oxygen', '%'],
  hrv: ['Heart rate variability', 'ms'],
  stress: ['Stress', 'score'],
  bp: ['Blood pressure', 'mmHg'],
  steps: ['Steps', 'steps']
};

export function historyRows(input) {
  const unique = new Map();
  for (const row of Array.isArray(input) ? input : []) {
    if (!row || !Object.hasOwn(MEASURES, row.kind) || !Number.isFinite(row.t)
      || row.t <= 0 || row.t > 8640000000000 || !Number.isFinite(row.value)) continue;
    const { kind, t, value, dia } = row;
    unique.set(kind + ':' + t, { kind, t, value, ...(kind === 'bp' && Number.isFinite(dia) ? { dia } : {}) });
  }
  return [...unique.values()].sort((a, b) => a.t - b.t || a.kind.localeCompare(b.kind));
}
export function snapshotRows(snapshot) {
  return historyRows(Object.keys(MEASURES).map(kind => ({ ...snapshot?.vitals?.latest?.[kind], kind })));
}
export function rangeRows(rows, days, now) {
  return rows.filter(row => row.t > now - days * DAY && row.t <= now);
}
export function measureStats(rows, key = 'value') {
  let n = 0, total = 0, min = Infinity, max = -Infinity;
  for (const row of rows) {
    const v = row[key];
    if (!Number.isFinite(v)) continue;
    n++; total += v; min = Math.min(min, v); max = Math.max(max, v);
  }
  return n ? { avg: total / n, min, max } : null;
}

const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const format = (v, dia) => Number.isFinite(v) ? number.format(v) + (Number.isFinite(dia) ? '/' + number.format(dia) : '') : '—';
const element = (tag, value, className) => {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  if (className) el.className = className;
  return el;
};
const svgNode = (tag, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
};
function time(t) {
  const date = new Date(t * 1000);
  const el = element('time', stamp.format(date));
  el.dateTime = date.toISOString();
  return el;
}

function plot(kind, rows, days, now) {
  const primary = measureStats(rows), secondary = measureStats(rows, 'dia');
  const low = Math.min(primary.min, secondary?.min ?? Infinity);
  const high = Math.max(primary.max, secondary?.max ?? -Infinity);
  const padding = Math.max((high - low) * .12, .5);
  const since = now - days * DAY;
  const y = value => 106 - ((value - (low - padding)) / (high - low + padding * 2)) * 98;
  const x = t => 5 + ((t - since) / (days * DAY)) * 310;
  const graphic = svgNode('svg', { viewBox: '0 0 320 111', role: 'img',
    'aria-label': MEASURES[kind][0] + ' over ' + days + ' days; exact readings in the log' });
  for (const line of [15, 59, 103]) graphic.append(svgNode('line', { x1: 5, x2: 315, y1: line, y2: line, stroke: 'var(--health-line)', 'stroke-width': '.7' }));
  for (const key of secondary ? ['value', 'dia'] : ['value']) {
    let path = '', prior = null;
    for (const row of rows) {
      if (!Number.isFinite(row[key])) { prior = null; continue; }
      const px = x(row.t).toFixed(2), py = y(row[key]).toFixed(2);
      path += (prior && row.t - prior.t <= DAY * 3 ? 'L' : 'M') + px + ' ' + py + ' ';
      if (rows.length <= 20 || !prior || row.t - prior.t > DAY * 3) {
        graphic.append(svgNode('circle', { cx: px, cy: py, r: 2.1, fill: 'currentColor' }));
      }
      prior = row;
    }
    graphic.append(svgNode('path', { d: path, fill: 'none', stroke: 'currentColor',
      'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      ...(key === 'dia' ? { 'stroke-dasharray': '4 3' } : {}) }));
  }
  const figure = element('figure');
  const axis = element('div', null, 'axis');
  axis.append(element('span', shortDate.format(new Date(since * 1000))), element('span', shortDate.format(new Date(now * 1000))));
  figure.append(graphic, axis, element('figcaption', kind === 'bp' && secondary ? 'Solid: systolic. Dashed: diastolic.' : rows.length + ' readings in this range'));
  return figure;
}

function metric(kind, rows, latest, days, now) {
  const [label, unit] = MEASURES[kind];
  const card = element('article', null, 'metric');
  card.dataset.measure = kind;
  card.append(element('h2', label));
  if (latest) card.append(element('p', format(latest.value, latest.dia) + ' ' + unit, 'current'), time(latest.t));
  else card.append(element('p', 'No readings saved for this measure.'));
  if (!rows.length) {
    if (latest) card.append(element('p', 'No readings in this range.'));
    return card;
  }
  const primary = measureStats(rows), secondary = measureStats(rows, 'dia');
  const stats = element('dl');
  for (const [key, title] of [['avg','Average'], ['min','Low'], ['max','High']]) {
    const tile = element('div');
    tile.append(element('dt', title), element('dd', format(primary[key], secondary?.[key])));
    stats.append(tile);
  }
  card.append(plot(kind, rows, days, now), stats);
  return card;
}

export async function fetchHistory(token, signal, fetcher = fetch) {
  if (!token) throw Object.assign(new Error('Sign in first.'), { status: 401 });
  const get = async view => {
    const response = await fetcher('/api/workerbee?view=' + view, {
      method: 'GET', cache: 'no-store', signal, headers: { Authorization: 'Bearer ' + token }
    });
    if (!response.ok) throw Object.assign(new Error('Could not read ring history.'), { status: response.status });
    return response.json();
  };
  const [history, snapshot] = await Promise.all([get('ring-history&days=3650'), get('ring')]);
  if (!Array.isArray(history?.readings)) throw new Error('Ring history did not return a reading list.');
  return { rows: historyRows(history.readings), latest: snapshotRows(snapshot), limited: history.readings.length >= HISTORY_LIMIT };
}

function start() {
  const id = key => document.getElementById(key);
  const status = id('health-status'), wrap = id('health-private'), retry = id('health-retry');
  const ret = id('health-return'), cards = id('health-metrics'), log = id('health-log');
  const more = id('health-more');
  let days = 30, capture = null, controller = null, token = '', shown = 0;
  try {
    const theme = localStorage.getItem('sis_theme_v1');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch { /* use the device theme */ }

  function showStatus(message, { signIn = false, again = false } = {}) {
    status.textContent = message;
    status.hidden = false;
    ret.hidden = !signIn;
    retry.hidden = !again;
  }
  function clear() {
    controller?.abort();
    capture = null;
    cards.replaceChildren();
    log.replaceChildren();
    more.hidden = true;
    wrap.hidden = true;
  }
  function appendLog() {
    const latestFirst = capture.rows.slice(Math.max(0, capture.rows.length - shown - PAGE), capture.rows.length - shown).reverse();
    const fragment = document.createDocumentFragment();
    for (const row of latestFirst) {
      const tr = element('tr');
      const when = element('td'); when.append(time(row.t));
      tr.append(when, element('td', MEASURES[row.kind][0]), element('td', format(row.value, row.dia) + ' ' + MEASURES[row.kind][1]));
      fragment.append(tr);
    }
    log.append(fragment);
    shown += latestFirst.length;
    more.hidden = shown >= capture.rows.length;
    id('health-log-note').textContent = shown + ' of ' + capture.rows.length + ' saved readings shown, newest first.'
      + (capture.limited ? ' The private feed returns at most 20,000 readings; older rows may be outside this view.' : '');
  }
  function renderCharts() {
    const now = Date.now() / 1000;
    const visible = rangeRows(capture.rows, days, now);
    cards.replaceChildren(...Object.keys(MEASURES).map(kind => {
      const measured = capture.rows.findLast(row => row.kind === kind);
      const snapshot = capture.latest.find(row => row.kind === kind);
      const latest = snapshot && (!measured || snapshot.t > measured.t) ? snapshot : measured;
      return metric(kind, visible.filter(row => row.kind === kind), latest, days, now);
    }));
    id('health-range-note').textContent = 'Past ' + days + ' days · ' + visible.length + ' readings · local time';
  }
  async function load(nextToken) {
    clear();
    token = nextToken;
    if (!token) { showStatus('Sign in as David to see these private readings.', { signIn: true }); return; }
    showStatus('Loading your saved readings…');
    const current = new AbortController(); controller = current;
    try {
      const data = await fetchHistory(token, current.signal);
      if (current.signal.aborted) return;
      capture = data;
      const empty = !data.rows.length && !data.latest.length;
      if (empty) { showStatus('No ring history yet. Saved readings will appear here after your ring checks in.'); return; }
      status.hidden = Boolean(data.rows.length);
      if (!data.rows.length) showStatus('No history yet. The latest readings saved by your ring are shown below.');
      wrap.hidden = false;
      renderCharts();
      shown = 0;
      appendLog();
    } catch (err) {
      if (current.signal.aborted) return;
      clear();
      if ([401, 403].includes(err.status)) showStatus('These readings are private to David.', { signIn: true });
      else showStatus('Health history could not load. Your readings have not been changed.', { again: true });
    }
  }
  id('health-ranges').addEventListener('click', event => {
    const button = event.target.closest('button[data-days]');
    if (!button || !capture) return;
    days = Number(button.dataset.days);
    for (const one of id('health-ranges').querySelectorAll('button')) one.setAttribute('aria-pressed', String(one === button));
    renderCharts();
  });
  retry.addEventListener('click', () => void load(token));
  more.addEventListener('click', appendLog);
  if (!globalThis.supabase) { showStatus('Studio sign-in could not load. Return to the Dashboard and try again.', { signIn: true }); return; }
  const auth = globalThis.supabase.createClient(
    'https://zdtkwpzdwnzzmdwrvmka.supabase.co',
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE'
  ).auth;
  auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { void load(''); return; }
    const nextToken = session?.access_token || '';
    if (event === 'INITIAL_SESSION' || nextToken !== token) void load(nextToken);
  });
}

if (typeof document !== 'undefined') start();
