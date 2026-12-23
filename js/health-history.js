/* David's Health page: the ring right now, and everything it has saved.

   On his Mac, once he has pressed Connect (on this page or the Dashboard), it
   talks to the ring app (~/Developer/smart-ring/app.py) directly, so he can
   measure from here. Everywhere else, and whenever that connection is down, it
   shows what the Mac last saved to his private WorkerBee record. */

const DAY = 86400;
const PAGE = 50;
const HISTORY_LIMIT = 20000;
const STALE = 300;                     // the Mac checks in at least every 2 minutes
const RING_URL = 'ws://127.0.0.1:8770/ws';
const CONSENT = 'workerbee_ring_connect'; // shared with the Dashboard's ring panel
const LAUNCHER = 'davidring://open';    // installed by smart-ring/install-launcher.command

export const MEASURES = {
  hr: ['Heart rate', 'bpm'],
  spo2: ['Blood oxygen', '%'],
  hrv: ['Heart rate variability', 'ms'],
  stress: ['Stress', 'score'],
  bp: ['Blood pressure', 'mmHg'],
  steps: ['Steps', 'steps']
};
const LOOK = {
  hr: { short: 'Heart', rgb: [255, 92, 92], day: [200, 40, 52], span: 10, verb: 'heart rate' },
  spo2: { short: 'Oxygen', rgb: [84, 196, 255], day: [10, 106, 166], span: 4, verb: 'oxygen' },
  hrv: { short: 'HRV', rgb: [190, 146, 255], day: [118, 70, 198], span: 20, verb: 'HRV' },
  stress: { short: 'Stress', rgb: [96, 222, 178], day: [12, 116, 84], span: 10, verb: 'stress' },
  bp: { short: 'Pressure', rgb: [255, 180, 92], day: [160, 88, 8], span: 20, verb: 'blood pressure' },
  steps: { short: 'Steps', rgb: [240, 214, 120], day: [128, 96, 8], span: 1000, verb: 'steps' }
};
const KINDS = Object.keys(MEASURES);
const MEASURABLE = ['hr', 'spo2', 'hrv', 'stress', 'bp'];

/* ---- Data shaping (tested in tests/health-history.test.mjs) ---- */

export function historyRows(input) {
  const unique = new Map();
  for (const row of Array.isArray(input) ? input : []) {
    if (!row || !Object.hasOwn(MEASURES, row.kind) || !Number.isFinite(row.t)
      || row.t <= 0 || row.t > 8640000000000 || !Number.isFinite(row.value)) continue;
    const { kind, t, value, dia } = row;
    // The server rounds times to the microsecond, so match readings to the second.
    unique.set(kind + ':' + Math.round(t), { kind, t, value, ...(kind === 'bp' && Number.isFinite(dia) ? { dia } : {}) });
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
// The ring counts steps up through each day, so a day's total is its highest count.
export function dailySteps(rows) {
  const days = new Map();
  for (const row of rows) {
    if (row.kind !== 'steps') continue;
    const day = new Date(row.t * 1000);
    day.setHours(12, 0, 0, 0);
    const key = day.getTime() / 1000;
    days.set(key, Math.max(days.get(key) ?? 0, row.value));
  }
  return [...days].sort((a, b) => a[0] - b[0]).map(([t, value]) => ({ kind: 'steps', t, value }));
}
// Thin a long run of readings to about one point per few pixels, averaging each slice.
export function thin(rows, since, span, columns) {
  if (rows.length <= columns) return rows;
  const slices = new Map();
  for (const row of rows) {
    const at = Math.min(columns - 1, Math.max(0, Math.floor(((row.t - since) / span) * columns)));
    const slice = slices.get(at) || { t: 0, value: 0, dia: 0, n: 0, d: 0 };
    slice.t += row.t; slice.value += row.value; slice.n++;
    if (Number.isFinite(row.dia)) { slice.dia += row.dia; slice.d++; }
    slices.set(at, slice);
  }
  return [...slices.values()].map(s => ({
    kind: rows[0].kind, t: s.t / s.n, value: s.value / s.n, ...(s.d ? { dia: s.dia / s.d } : {})
  })).sort((a, b) => a.t - b.t);
}

// One local day at a time: how many readings, and their low, average and high.
export function dailyStats(rows, kind) {
  const days = new Map();
  for (const row of rows) {
    if (row.kind !== kind) continue;
    const day = new Date(row.t * 1000);
    day.setHours(0, 0, 0, 0);
    const key = day.getTime() / 1000;
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(row);
  }
  return [...days].sort((a, b) => a[0] - b[0]).map(([t, list]) => ({ t, n: list.length, ...measureStats(list) }));
}
// Today beside the days before it. This compares David with David and nothing
// else: no score, and no verdict until there are enough real days to compare.
// Whole numbers throughout, so the words always agree with the figures shown.
export const ENOUGH_READINGS = 3;
export const ENOUGH_DAYS = 3;
export function compareToday(rows, kind, stat, now) {
  const start = new Date(now * 1000);
  start.setHours(0, 0, 0, 0);
  const midnight = start.getTime() / 1000;
  const days = dailyStats(rangeRows(rows, 31, now), kind).filter(day => day.n >= ENOUGH_READINGS);
  const today = days.find(day => day.t === midnight);
  const before = days.filter(day => day.t < midnight).map(day => Math.round(day[stat]));
  const out = { value: today ? Math.round(today[stat]) : null, days: before.length, low: null, high: null, state: 'learning' };
  if (before.length < ENOUGH_DAYS) return out;
  out.low = Math.min(...before);
  out.high = Math.max(...before);
  out.state = !today ? 'waiting' : out.value < out.low ? 'below' : out.value > out.high ? 'above' : 'usual';
  return out;
}
// The average over a window, and how it moved against the window before it.
// Steps average whole days. No earlier window means no change is claimed.
export function windowTrend(rows, kind, days, now) {
  const pick = (from, to) => {
    const some = rows.filter(row => row.kind === kind && row.t > from && row.t <= to);
    return { list: kind === 'steps' ? dailySteps(some) : some, days: dailyStats(some, kind).length };
  };
  const current = pick(now - days * DAY, now), before = pick(now - 2 * days * DAY, now - days * DAY);
  const stats = measureStats(current.list);
  if (!stats) return null;
  const lows = measureStats(current.list, 'dia');
  const prior = before.days >= ENOUGH_DAYS ? measureStats(before.list) : null;
  return { ...stats, dia: lows ? lows.avg : null, days: current.days, change: prior ? stats.avg - prior.avg : null };
}

/* ---- Sleep (WBR-555) ----
   The ring stores sleep as stretches of one stage each. The Mac sends them in
   the same history as everything else: kind 'sleep', t = start, value = end,
   dia = the ring's own stage code. */

export const SLEEP_STAGES = { 1: 'deep', 2: 'light', 3: 'awake', 4: 'rem' };
export const SLEEP_GAP = 3 * 3600;   // apart by more than this is a different sleep
const LONGEST_STRETCH = 12 * 3600;
export const ENOUGH_NIGHTS = 3;
export const ENOUGH_PAIRS = 3;        // nights on each side before comparing mornings

export function sleepStretches(input) {
  const unique = new Map();
  for (const row of Array.isArray(input) ? input : []) {
    if (!row || row.kind !== 'sleep' || !Number.isFinite(row.t) || !Number.isFinite(row.value)) continue;
    const stage = SLEEP_STAGES[row.dia];
    const span = row.value - row.t;
    if (!stage || !(span > 0) || span > LONGEST_STRETCH) continue;
    unique.set(Math.round(row.t), { start: row.t, end: row.value, stage });
  }
  return [...unique.values()].sort((a, b) => a.start - b.start);
}

// The evening a sleep belongs to: anything from noon to noon is one night.
function nightOf(t) {
  const date = new Date((t - 12 * 3600) * 1000);
  date.setHours(0, 0, 0, 0);
  return date.getTime() / 1000;
}

// Stretches close together are one sleep, across midnight; a night is every
// sleep that began between one noon and the next.
export function sleepNights(stretches) {
  const nights = new Map();
  let session = null;
  for (const stretch of stretches) {
    if (session && stretch.start - session.end <= SLEEP_GAP) {
      session.parts.push(stretch);
      session.end = Math.max(session.end, stretch.end);
      continue;
    }
    session = { start: stretch.start, end: stretch.end, parts: [stretch] };
    const key = nightOf(stretch.start);
    if (!nights.has(key)) nights.set(key, []);
    nights.get(key).push(session);
  }
  return [...nights].sort((a, b) => a[0] - b[0]).map(([night, sessions]) => {
    const stages = { deep: 0, light: 0, rem: 0, awake: 0 };
    const parts = sessions.flatMap(s => s.parts);
    for (const part of parts) stages[part.stage] += part.end - part.start;
    const asleep = stages.deep + stages.light + stages.rem;
    return {
      night, start: sessions[0].start, end: Math.max(...sessions.map(s => s.end)),
      asleep, stages, restorative: asleep ? (stages.deep + stages.rem) / asleep : null, parts
    };
  });
}

export function sleepWindow(nights, days, now) {
  return nights.filter(n => n.end > now - days * DAY && n.end <= now + 3600);
}

// His usual: the middle half of his own nights over the past 30 days,
// not counting the latest one. Nothing until there are enough nights.
export function usualSleep(nights, now) {
  const before = sleepWindow(nights, 30, now).slice(0, -1).map(n => n.asleep).sort((a, b) => a - b);
  if (before.length < ENOUGH_NIGHTS) return { state: 'learning', nights: before.length, low: null, high: null };
  const at = q => before[Math.min(before.length - 1, Math.max(0, Math.round(q * (before.length - 1))))];
  return { state: 'ready', nights: before.length, low: at(0.25), high: at(0.75) };
}

// The day after each night: his own heart rate and HRV from waking until that
// day ends. Longer and shorter nights are split at his own middle night, and
// nothing is compared until each side has enough mornings with readings.
export function nextDayPairing(nights, rows, now) {
  const mornings = [];
  for (const night of sleepWindow(nights, 90, now)) {
    const midnight = new Date(night.end * 1000);
    midnight.setHours(24, 0, 0, 0);
    const until = Math.min(midnight.getTime() / 1000, now);
    const day = rows.filter(r => r.t >= night.end && r.t < until);
    const avg = kind => {
      const list = day.filter(r => r.kind === kind);
      return list.length >= ENOUGH_READINGS ? measureStats(list).avg : null;
    };
    const hr = avg('hr'), hrv = avg('hrv');
    if (hr !== null || hrv !== null) mornings.push({ night: night.night, asleep: night.asleep, hr, hrv });
  }
  const needed = ENOUGH_PAIRS * 2;
  if (mornings.length < needed) return { state: 'learning', paired: mornings.length, needed };
  const sorted = [...mornings].sort((a, b) => a.asleep - b.asleep);
  const half = Math.floor(sorted.length / 2);
  const shorter = sorted.slice(0, half), longer = sorted.slice(sorted.length - half);
  const side = (list, kind) => {
    const values = list.map(m => m[kind]).filter(v => v !== null);
    return values.length >= ENOUGH_PAIRS ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const out = { state: 'ready', paired: mornings.length, needed, split: sorted[half].asleep };
  for (const kind of ['hr', 'hrv']) {
    const a = side(longer, kind), b = side(shorter, kind);
    out[kind] = a === null || b === null ? null : { longer: a, shorter: b };
  }
  if (!out.hr && !out.hrv) out.state = 'learning';
  return out;
}

export async function fetchHistory(token, signal, fetcher = fetch) {
  if (!token) throw Object.assign(new Error('Sign in first.'), { status: 401 });
  const [history, snapshot] = await Promise.all([
    readView('ring-history&days=3650', token, signal, fetcher),
    readView('ring', token, signal, fetcher)
  ]);
  if (!Array.isArray(history?.readings)) throw new Error('Ring history did not return a reading list.');
  return {
    rows: historyRows(history.readings), latest: snapshotRows(snapshot),
    sleep: sleepNights(sleepStretches(history.readings)),
    limited: history.readings.length >= HISTORY_LIMIT, snapshot: snapshot || null
  };
}
async function readView(view, token, signal, fetcher = fetch) {
  const response = await fetcher('/api/workerbee?view=' + view, {
    method: 'GET', cache: 'no-store', signal, headers: { Authorization: 'Bearer ' + token }
  });
  if (!response.ok) throw Object.assign(new Error('Could not read ring history.'), { status: response.status });
  return response.json();
}

/* ---- Formatting ---- */

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const stamp = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–';
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}
function fmt(value, kind) {
  if (!Number.isFinite(value)) return '–';
  return kind === 'steps' || kind === 'bp' || Math.abs(value) >= 100 ? whole.format(value) : number.format(value);
}
function reading(row, kind = row?.kind) {
  if (!row || !Number.isFinite(row.value)) return '–';
  return fmt(row.value, kind) + (Number.isFinite(row.dia) ? '/' + fmt(row.dia, kind) : '');
}
function unitOf(kind) {
  return kind === 'spo2' ? '% SpO₂' : kind === 'stress' ? 'ring score' : kind === 'steps' ? 'steps today' : MEASURES[kind][1];
}
function shortUnit(kind) {
  return kind === 'spo2' ? '%' : kind === 'stress' || kind === 'steps' ? '' : MEASURES[kind][1];
}
function ago(t) {
  const past = Date.now() / 1000 - t;
  if (past < 60) return 'Just now';
  if (past < 3600) return Math.floor(past / 60) + ' min ago';
  const date = new Date(t * 1000);
  if (date.toDateString() === new Date().toDateString()) return 'Today, ' + clock.format(date);
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday, ' + clock.format(date);
  return shortDay.format(date) + ', ' + clock.format(date);
}
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};
const daylight = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : { matches: false };
const tone = kind => (daylight.matches ? LOOK[kind].day : LOOK[kind].rgb);
const rgb = (kind, alpha = 1) => `rgb(${tone(kind).join(' ')} / ${alpha})`;

/* ---- The page ---- */

function start() {
  const $ = id => document.getElementById(id);
  const onMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;

  let token = '';
  let controller = null;
  let base = [];            // everything the server saved
  let extra = new Map();    // newer readings seen live or in the latest snapshot
  let all = [];             // base and extra together, oldest first
  let limited = false;
  let saved = null;         // the Mac's last snapshot: { vitals, updated_at }
  let polled = false;
  let loaded = false;
  let kind = 'hr';
  let days = 7;
  let shown = 0;
  let nights = [];          // sleep, grouped by night (WBR-555)
  let sleepDays = 7;

  // The live connection to the ring app on this Mac
  let socket = null;
  let local = null;
  let wanted = false;
  let reached = false;
  let blocked = false;
  let mayLaunch = false;
  let starting = 0;
  let retry = null;
  let pollTimer = null;
  let refreshing = false;
  let lastMeasure = 0;
  let lastHistory = 0;

  const consent = on => {
    try {
      if (on === undefined) return localStorage.getItem(CONSENT) === 'yes';
      if (on) localStorage.setItem(CONSENT, 'yes'); else localStorage.removeItem(CONSENT);
    } catch { /* private mode: ask again next time */ }
    return Boolean(on);
  };
  const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  /* -- Sign-in and saved history -- */

  function gate(message, { signIn = false, again = false } = {}) {
    $('gate').hidden = false;
    $('app').hidden = true;
    setText($('gate-text'), message);
    $('gate-return').hidden = !signIn;
    $('gate-retry').hidden = !again;
  }

  async function load(nextToken) {
    controller?.abort();
    token = nextToken;
    loaded = false;
    if (!token) { gate('Sign in as David to see your health.', { signIn: true }); return; }
    if (!all.length) gate('Loading your readings…');
    const current = new AbortController();
    controller = current;
    try {
      const data = await fetchHistory(token, current.signal);
      if (current.signal.aborted) return;
      base = data.rows;
      nights = data.sleep || [];
      limited = data.limited;
      saved = data.snapshot?.vitals ? data.snapshot : saved;
      polled = true;
      for (const row of data.latest) addExtra(row);
      merge();
      loaded = true;
      $('gate').hidden = true;
      $('app').hidden = false;
      shown = 0;
      render(true);
      renderSleep();
      if (!wanted && consent()) wanted = true;
      connect();
      schedulePoll();
    } catch (err) {
      if (current.signal.aborted) return;
      if ([401, 403].includes(err.status)) gate('These readings are private to David.', { signIn: true });
      else gate('Your health page could not load. Nothing has changed.', { again: true });
    }
  }

  function addExtra(row) {
    if (!row || !Object.hasOwn(MEASURES, row.kind) || !Number.isFinite(row.t) || !Number.isFinite(row.value)) return;
    extra.set(row.kind + ':' + Math.round(row.t), row);
  }
  function merge() {
    all = historyRows([...base, ...extra.values()]);
  }

  // While nobody is live on this Mac, keep the saved snapshot fresh.
  async function poll() {
    clearTimeout(pollTimer);
    if (!token || document.hidden || local) return;
    try {
      const snapshot = await readView('ring', token, undefined);
      if (snapshot?.vitals) {
        saved = snapshot;
        const before = all.length;
        for (const row of snapshotRows(snapshot)) addExtra(row);
        merge();
        if (all.length !== before) render(true);
      }
    } catch { /* keep what we have */ }
    polled = true;
    render();
    schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!local) pollTimer = setTimeout(poll, measuring() ? 5000 : 30000);
  }

  /* -- The ring app on this Mac -- */

  function connect() {
    clearTimeout(retry);
    if (!wanted || socket || !onMac) return;
    if (document.hidden) { retry = setTimeout(connect, 15000); return; }
    let ws;
    try { ws = new WebSocket(RING_URL); } catch {
      reached = true;
      blocked = true; // Safari refuses local connections from a secure page
      render();
      return;
    }
    socket = ws;
    ws.onmessage = event => {
      try { local = JSON.parse(event.data); } catch { return; }
      reached = true;
      mayLaunch = false;
      starting = 0;
      clearTimeout(pollTimer);
      takeLiveHistory();
      render();
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      reached = true;
      socket = null;
      local = null;
      if (mayLaunch) {
        // Nothing answered, so the ring app isn't open: ask this Mac to open it.
        mayLaunch = false;
        starting = Date.now() + 45000;
        window.location.href = LAUNCHER;
      }
      render();
      poll();
      if (wanted) retry = setTimeout(connect, Date.now() < starting ? 1500 : 15000);
    };
  }
  function takeLiveHistory() {
    const rows = Array.isArray(local?.history) ? local.history : [];
    const newest = rows.length ? rows[rows.length - 1].t : 0;
    if (newest === lastHistory) return;
    lastHistory = newest;
    const before = all.length;
    for (const row of rows) addExtra(row);
    merge();
    if (all.length !== before) charts.dirty = true;
  }
  function turnOff() {
    wanted = false;
    mayLaunch = false;
    starting = 0;
    consent(false);
    clearTimeout(retry);
    const ws = socket;
    socket = null;
    local = null;
    if (ws) ws.close();
    render();
    poll();
  }
  function send(message) {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify(message));
  }
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    render();
    if (onMac && wanted) {
      if (socket && socket.readyState === 1) send({ do: 'refresh' });
      else { const old = socket; socket = null; if (old) old.close(); connect(); }
    }
    await Promise.all([load(token), new Promise(done => setTimeout(done, 1200))]);
    refreshing = false;
    render();
  }

  function savedState() {
    const v = saved?.vitals;
    if (!v) return null;
    const m = v.measure;
    const fresh = m && Date.now() / 1000 - m.started < m.limit + 15;
    return { ...v, phase: 'saved', measure: fresh ? m : null };
  }
  const ring = () => local || savedState();
  function measuring() {
    const r = ring();
    return Boolean(r?.measure && r.measure.status === 'running');
  }
  function light() {
    if (local) return local.phase === 'connected' ? 'active' : 'off';
    if (onMac && wanted && !blocked) return reached && !refreshing ? 'off' : 'checking';
    if (!saved) return polled ? 'off' : 'checking';
    const current = Date.now() / 1000 - Date.parse(saved.updated_at) / 1000 < STALE;
    return current && saved.vitals?.connected ? 'active' : 'off';
  }
  // The saved step count belongs to the day the Mac saved it, not always today.
  function stepsToday() {
    if (Number.isFinite(local?.steps)) return { steps: local.steps, distance: local.distance };
    const today = new Date().toDateString();
    const v = saved?.vitals;
    if (Number.isFinite(v?.steps) && new Date(saved.updated_at).toDateString() === today) return { steps: v.steps, distance: v.distance };
    const row = latest('steps');
    return row && new Date(row.t * 1000).toDateString() === today ? { steps: row.value } : null;
  }
  function latest(of) {
    const r = ring();
    const live = r?.latest?.[of];
    let row = null;
    for (let i = all.length - 1; i >= 0; i--) if (all[i].kind === of) { row = all[i]; break; }
    if (Number.isFinite(live?.value) && (!row || live.t >= row.t)) return { ...live, kind: of };
    return row;
  }

  /* -- Drawing -- */

  const charts = { dirty: true, sig: '' };

  /* -- Sleep (WBR-555) -- */

  const STAGE_ORDER = ['awake', 'rem', 'light', 'deep'];
  const STAGE_NAME = { deep: 'Deep', light: 'Light', rem: 'REM', awake: 'Awake' };
  function renderSleep() {
    const section = $('sleep');
    if (!section) return;
    const now = Date.now() / 1000;
    const latest = nights.at(-1) || null;
    if (!latest) {
      section.dataset.empty = '';
      setText($('sleep-title'), 'No sleep saved yet');
      setText($('sleep-line'), 'Wear the ring to bed and sync it in the morning. Your nights will show here.');
      setText($('sleep-usual'), '');
      setText($('sleep-pair'), '');
      return;
    }
    delete section.dataset.empty;
    const end = new Date(latest.end * 1000);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    setText($('sleep-title'), end >= today ? 'Last night' : 'Night of ' + dayName.format(new Date(latest.night * 1000)));
    const line = $('sleep-line');
    line.replaceChildren();
    const total = document.createElement('b');
    total.textContent = duration(latest.asleep);
    const share = latest.restorative === null ? '' : `, ${Math.round(latest.restorative * 100)}% of it deep or REM`;
    line.append(total, ` asleep${share}.`);

    // The night as it happened, one row per stage.
    const hyp = $('hypno');
    hyp.replaceChildren();
    const span = Math.max(1, latest.end - latest.start);
    for (const part of latest.parts) {
      const row = STAGE_ORDER.indexOf(part.stage);
      const rect = svg('rect', {
        x: ((part.start - latest.start) / span) * 600, y: 6 + row * 21, height: 18,
        width: Math.max(1.5, ((part.end - part.start) / span) * 600), rx: 3
      });
      rect.style.fill = `rgb(var(--${part.stage}))`;
      hyp.append(rect);
    }
    hyp.setAttribute('aria-label', `Sleep stages from ${clock.format(new Date(latest.start * 1000))} to ${clock.format(end)}`);
    const times = $('hypno-times');
    times.replaceChildren(...[latest.start, latest.end].map(t => {
      const node = document.createElement('span'); node.textContent = clock.format(new Date(t * 1000)); return node;
    }));

    $('stages').replaceChildren(...['deep', 'light', 'rem', 'awake'].map(stage => {
      const item = document.createElement('li');
      item.style.setProperty('--c', `var(--${stage})`);
      const name = document.createElement('span'); name.textContent = STAGE_NAME[stage];
      const value = document.createElement('b'); value.textContent = duration(latest.stages[stage]);
      item.append(name, value);
      if (stage !== 'awake' && latest.asleep) {
        const part = document.createElement('small');
        part.textContent = Math.round((latest.stages[stage] / latest.asleep) * 100) + '% of sleep';
        item.append(part);
      }
      return item;
    }));

    // Each night in the range, with his usual band behind it.
    const usual = usualSleep(nights, now);
    const shownNights = sleepWindow(nights, sleepDays, now);
    const chart = $('nights');
    chart.replaceChildren();
    const top = Math.max(9 * 3600, ...shownNights.map(n => n.asleep), usual.high || 0) * 1.08;
    const y = v => 132 - (v / top) * 124;
    if (usual.state === 'ready') {
      const band = svg('rect', { x: 0, width: 600, y: y(usual.high), height: Math.max(2, y(usual.low) - y(usual.high)) });
      band.style.fill = 'rgb(var(--s) / .14)';
      chart.append(band);
    }
    const slot = 600 / sleepDays;
    for (const night of shownNights) {
      const x = ((night.end - (now - sleepDays * DAY)) / (sleepDays * DAY)) * 600 - slot / 2;
      const bar = svg('rect', { x: Math.max(0, x + slot * 0.15), width: Math.max(2, slot * 0.7), y: y(night.asleep), height: 132 - y(night.asleep), rx: Math.min(4, slot * 0.2) });
      bar.style.fill = night === latest ? 'rgb(var(--s))' : 'rgb(var(--s) / .55)';
      const title = svg('title');
      title.textContent = `${dayName.format(new Date(night.night * 1000))}: ${duration(night.asleep)} asleep`;
      bar.append(title);
      chart.append(bar);
    }
    const avg = shownNights.length ? shownNights.reduce((a, n) => a + n.asleep, 0) / shownNights.length : null;
    chart.setAttribute('aria-label', avg === null ? 'No nights in this range'
      : `${shownNights.length} nights, averaging ${duration(avg)} asleep`);
    setText($('nights-title'), avg === null ? 'No nights in this range'
      : `${shownNights.length} ${shownNights.length === 1 ? 'night' : 'nights'}, averaging ${duration(avg)}`);
    setText($('sleep-usual'), usual.state === 'ready'
      ? `Your usual over the past 30 days is ${duration(usual.low)} to ${duration(usual.high)} (the shaded band), from ${usual.nights} of your own nights.`
      : `Still learning your usual: ${usual.nights} of ${ENOUGH_NIGHTS} earlier nights saved so far.`);

    // What the day after tends to look like, from his own readings only.
    const pair = nextDayPairing(nights, all, now);
    let words;
    if (pair.state !== 'ready') {
      words = `Waiting for more mornings: ${pair.paired} of ${pair.needed} nights so far have enough heart readings the next day to compare.`;
    } else {
      const bits = [];
      if (pair.hr) bits.push(`daytime heart rate averaged ${Math.round(pair.hr.longer)} bpm after your longer nights and ${Math.round(pair.hr.shorter)} after shorter ones`);
      if (pair.hrv) bits.push(`HRV averaged ${Math.round(pair.hrv.longer)} ms against ${Math.round(pair.hrv.shorter)} ms`);
      words = `Across ${pair.paired} nights, split at ${duration(pair.split)}: ${bits.join('; ')}. A pattern in your own readings, not a cause.`;
    }
    setText($('sleep-pair'), words);
  }
  $('sleep-range')?.addEventListener('click', event => {
    const button = event.target.closest('button[data-days]');
    if (!button) return;
    sleepDays = Number(button.dataset.days);
    for (const b of $('sleep-range').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
    renderSleep();
  });

  function render(dataChanged = false) {
    if (!loaded) return;
    if (dataChanged) charts.dirty = true;
    const r = ring();
    const busy = measuring();
    if (busy && r.measure.started !== lastMeasure) {
      // Follow a measurement wherever it was started.
      lastMeasure = r.measure.started;
      choose(r.measure.kind, false);
    }
    const live = Boolean(local && local.phase === 'connected');
    document.body.dataset.kind = kind;

    const state = light();
    $('light').dataset.light = state;
    setText($('light-text'), { active: 'Active', off: 'Disconnected', checking: 'Checking' }[state]);

    const cell = $('battery');
    const power = r ? r.battery : null;
    cell.hidden = !Number.isFinite(power);
    if (Number.isFinite(power)) {
      cell.dataset.level = r.charging ? 'charging' : power <= 10 ? 'low' : power <= 30 ? 'fair' : 'good';
      cell.classList.toggle('is-old', state !== 'active');
      cell.querySelector('em').style.width = Math.max(6, Math.min(100, power)) + '%';
      setText(cell.querySelector('b'), power + '%' + (r.charging ? ' charging' : ''));
      cell.title = state === 'active' ? 'Ring battery' : 'Ring battery when last connected';
      cell.setAttribute('aria-label', cell.title + ': ' + cell.textContent);
    }

    let phase = '';
    if (refreshing) phase = 'Refreshing';
    else if (local && local.error) phase = local.error;
    else if (local) phase = { connecting: 'Connecting to your ring', searching: 'Looking for your ring', released: 'Ring disconnected' }[local.phase] || '';
    else if (onMac && wanted && reached) phase = Date.now() < starting ? 'Opening the ring app' : 'The ring app is closed. Press Connect to open it';
    else if (blocked) phase = 'This browser blocks the ring app. Use Chrome on your Mac';
    else if (saved) {
      const at = Date.parse(saved.updated_at) / 1000;
      phase = Date.now() / 1000 - at > STALE ? 'Your Mac last checked in ' + ago(at).toLowerCase()
        : saved.vitals?.connected ? '' : 'Ring not connected, checked ' + ago(at).toLowerCase();
    }
    setText($('phase'), phase);
    const toggle = $('connect');
    toggle.hidden = blocked || !onMac;
    setText(toggle, local && local.phase === 'released' ? 'Connect ring' : local ? 'Disconnect' : 'Connect');
    $('refresh').disabled = refreshing;
    // Offer a fresh Bluetooth link once the ring has been out of reach for a little while.
    $('reconnect').hidden = !local || !['connecting', 'searching'].includes(local.phase)
      || !(local.since && Date.now() / 1000 - local.since > 15);

    for (const button of document.querySelectorAll('#tabs button')) button.setAttribute('aria-pressed', String(button.dataset.k === kind));

    // The ring
    const m = busy && r.measure.kind === kind ? r.measure : null;
    const last = latest(kind);
    let value = reading(last, kind), note = last ? ago(last.t) : 'No readings yet';
    if (kind === 'steps') {
      const walked = stepsToday();
      value = walked ? fmt(walked.steps, 'steps') : '–';
      note = !walked ? 'No steps saved yet today' : Number.isFinite(walked.distance) ? number.format(walked.distance / 1609.34) + ' miles' : '';
    } else if (m) {
      value = Number.isFinite(m.value) ? reading(m, kind) : value;
      note = kind === 'bp' ? 'Hold still for about 30 seconds' : kind === 'hrv' || kind === 'stress' ? 'Hold still for about 40 seconds'
        : Number.isFinite(m.value) ? 'Measuring' : 'Hold still, finding your pulse';
    } else if (r?.measure?.status === 'failed' && r.measure.kind === kind) note = 'No reading. Tighten the ring and try again';
    setText($('value'), value);
    setText($('unit'), unitOf(kind));
    setText($('note'), note);

    const go = $('go');
    go.hidden = kind === 'steps';
    setText(go, busy ? 'Stop' : 'Measure ' + LOOK[kind].verb);
    go.classList.toggle('stop', busy);
    go.disabled = !live;
    $('live').hidden = kind !== 'hr' || busy || !local;
    $('live').disabled = !live;
    let hint = '';
    if (kind !== 'steps' && !live) {
      hint = local ? 'Waiting for your ring to connect' : onMac ? (wanted ? '' : 'Press Connect to measure from here')
        : 'Measuring works on your Mac, with the ring app open';
    }
    setText($('hint'), hint);

    const auto = local?.auto;
    $('auto-row').hidden = !auto;
    if (auto) {
      if (auto.every) setText($('every'), 'Check every ' + auto.every + ' minutes');
      setText($('auto'), auto.on ? 'Turn off' : 'Turn on');
      $('auto').setAttribute('aria-pressed', String(Boolean(auto.on)));
      const why = { off: 'Automatic checks are off.', ring: 'Waiting for your ring to connect.', charging: 'Paused while the ring charges.',
        battery: 'Paused to save the ring battery.', flick: 'Paused while flick to scroll is on.' }[auto.why];
      setText($('auto-note'), why || (auto.at && auto.next ? (auto.why === 'worn' ? "Couldn't find your pulse. " : '')
        + 'Next: ' + LOOK[auto.next]?.verb + ' at ' + clock.format(new Date(auto.at * 1000)) : ''));
    }
    const flick = local?.remote;
    $('flick-row').hidden = !flick;
    if (flick) {
      setText($('flick'), flick.on ? 'Turn off' : 'Turn on');
      $('flick').setAttribute('aria-pressed', String(Boolean(flick.on)));
      $('flick').disabled = !live;
      setText($('flick-note'), !flick.on ? 'Each flick of your hand presses the down arrow.'
        : !flick.allowed ? 'Allow Terminal in System Settings, Privacy & Security, Accessibility.'
        : 'Click your video page, then flick. Flicks: ' + flick.count);
    }
    setText($('away'), local ? '' : 'Automatic checks and flick to scroll live in the ring app on your Mac.');

    drawCharts();
    wake();
  }

  function choose(next, scroll) {
    if (!Object.hasOwn(MEASURES, next) || next === kind) return;
    kind = next;
    shown = 0;
    charts.dirty = true;
    if (scroll) $('plot').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }

  function rowsFor(of, span, now) {
    const rows = rangeRows(all, span, now).filter(row => row.kind === of);
    return of === 'steps' && span > 1 ? dailySteps(rows) : rows;
  }

  function drawCharts() {
    const width = $('plot').clientWidth;
    const sig = [kind, days, width, all.length, all.length && all[all.length - 1].t, Math.floor(Date.now() / 60000)].join('|');
    if (!charts.dirty && sig === charts.sig) return;
    charts.dirty = false;
    charts.sig = sig;
    const now = Date.now() / 1000;
    drawTrend(now, width);
    drawAverages(now);
    drawCards(now);
    drawCompare(now);
    drawLog();
  }

  function drawTrend(now, width) {
    const label = MEASURES[kind][0];
    setText($('trend-title'), label);
    for (const button of document.querySelectorAll('#range button')) button.setAttribute('aria-pressed', String(Number(button.dataset.days) === days));
    const bars = kind === 'steps' && days > 1;
    const rows = rowsFor(kind, days, now);
    const stats = measureStats(rows), lows = measureStats(rows, 'dia');
    const span = { 1: 'past day', 7: 'past week', 30: 'past month', 90: 'past 3 months' }[days];

    const dl = $('stats');
    dl.replaceChildren();
    const unit = shortUnit(kind);
    const tiles = stats ? [
      [bars ? 'Daily average' : 'Average', fmt(stats.avg, kind) + (lows ? '/' + fmt(lows.avg, kind) : ''), unit],
      [bars ? 'Lowest day' : 'Low', fmt(stats.min, kind) + (lows ? '/' + fmt(lows.min, kind) : ''), unit],
      [bars ? 'Best day' : 'High', fmt(stats.max, kind) + (lows ? '/' + fmt(lows.max, kind) : ''), unit],
      [bars ? 'Days' : 'Readings', whole.format(rows.length), '']
    ] : [];
    for (const [title, value, small] of tiles) {
      const tile = document.createElement('div');
      const dd = document.createElement('dd');
      dd.append(value);
      if (small) dd.append(Object.assign(document.createElement('small'), { textContent: small }));
      tile.append(Object.assign(document.createElement('dt'), { textContent: title }), dd);
      dl.append(tile);
    }

    const chart = $('chart');
    const H = width < 560 ? 200 : 260;
    chart.setAttribute('viewBox', `0 0 ${width} ${H}`);
    chart.setAttribute('height', H);
    chart.replaceChildren();
    $('tip').hidden = true;
    const empty = $('plot-empty');
    empty.hidden = rows.length > 0;
    if (!rows.length) {
      empty.textContent = 'No ' + LOOK[kind].verb + ' readings in the ' + span + '.';
      setText($('legend'), '');
      chart.setAttribute('aria-label', empty.textContent);
      plotPoints = [];
      return;
    }

    const left = 44, right = 14, top = 16, bottom = 28;
    const plotW = Math.max(10, width - left - right), plotH = H - top - bottom;
    const since = now - days * DAY;
    const x = t => left + ((t - since) / (days * DAY)) * plotW;
    let lo = Math.min(stats.min, lows?.min ?? Infinity), hi = Math.max(stats.max, lows?.max ?? -Infinity);
    if (bars) lo = 0;
    const room = Math.max((hi - lo) * 0.15, LOOK[kind].span / 2);
    lo = bars ? 0 : Math.max(0, lo - room); hi = hi + room;
    if (kind === 'spo2') hi = Math.min(hi, 101);
    const y = v => top + (1 - (v - lo) / (hi - lo)) * plotH;
    const colour = rgb(kind);

    const defs = svg('defs');
    const fill = svg('linearGradient', { id: 'trend-fill', x1: 0, y1: 0, x2: 0, y2: 1 });
    fill.append(svg('stop', { offset: 0, 'stop-color': colour, 'stop-opacity': '.32' }), svg('stop', { offset: 1, 'stop-color': colour, 'stop-opacity': '0' }));
    defs.append(fill);
    chart.append(defs);

    // Grid and labels
    for (const v of ticks(lo, hi)) {
      chart.append(svg('line', { x1: left, x2: left + plotW, y1: y(v), y2: y(v), class: 'grid' }));
      const text = svg('text', { x: left - 10, y: y(v) + 4, 'text-anchor': 'end' });
      text.textContent = fmt(v, kind);
      chart.append(text);
    }
    const labels = xLabels(since, now, days);
    const step = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(plotW / 64))));
    for (const [t, anchor] of labels.filter((_, i) => (labels.length - 1 - i) % step === 0)) {
      const text = svg('text', { x: x(t), y: H - 6, 'text-anchor': anchor });
      text.textContent = days === 1 ? hour.format(new Date(t * 1000)) : shortDay.format(new Date(t * 1000));
      chart.append(text);
    }

    plotPoints = [];
    if (bars) {
      const slot = plotW / days;
      const barW = Math.max(3, Math.min(34, slot * 0.62));
      for (const row of rows) {
        const cx = Math.min(left + plotW - barW / 2, Math.max(left + barW / 2, x(row.t)));
        const h = Math.max(2, y(lo) - y(row.value));
        chart.append(svg('rect', { x: cx - barW / 2, y: y(row.value), width: barW, height: h, rx: Math.min(6, barW / 2), fill: colour, opacity: '.85' }));
        plotPoints.push({ x: cx, y: y(row.value), row });
      }
    } else {
      const points = thin(rows, since, days * DAY, Math.floor(plotW / 4));
      const gap = Math.max(3 * 3600, (days * DAY) / 24);
      const runs = [];
      for (const row of points) {
        const run = runs[runs.length - 1];
        if (!run || row.t - run[run.length - 1].t > gap) runs.push([row]); else run.push(row);
      }
      // Average, faint and dashed behind everything
      const avgY = y(stats.avg);
      chart.append(svg('line', { x1: left, x2: left + plotW, y1: avgY, y2: avgY, stroke: rgb(kind, .45), 'stroke-dasharray': '3 5' }));
      for (const run of runs) {
        const line = run.map(row => x(row.t).toFixed(1) + ',' + y(row.value).toFixed(1)).join(' ');
        if (run.length > 1) {
          chart.append(svg('polygon', { points: `${x(run[0].t).toFixed(1)},${top + plotH} ${line} ${x(run[run.length - 1].t).toFixed(1)},${top + plotH}`, fill: 'url(#trend-fill)' }));
          chart.append(svg('polyline', { points: line, fill: 'none', stroke: colour, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        }
        if (lows && run.length > 1) {
          const under = run.filter(row => Number.isFinite(row.dia)).map(row => x(row.t).toFixed(1) + ',' + y(row.dia).toFixed(1)).join(' ');
          chart.append(svg('polyline', { points: under, fill: 'none', stroke: rgb(kind, .6), 'stroke-width': 2, 'stroke-dasharray': '5 4', 'stroke-linejoin': 'round' }));
        }
      }
      const dots = points.length <= 60;
      for (const row of points) {
        const px = x(row.t), py = y(row.value);
        if (dots || runs.some(run => run.length === 1 && run[0] === row)) chart.append(svg('circle', { cx: px, cy: py, r: 2.6, fill: colour }));
        if (lows && Number.isFinite(row.dia) && dots) chart.append(svg('circle', { cx: px, cy: y(row.dia), r: 2.2, fill: rgb(kind, .6) }));
        plotPoints.push({ x: px, y: py, row });
      }
      const end = points[points.length - 1];
      chart.append(svg('circle', { cx: x(end.t), cy: y(end.value), r: 9, fill: rgb(kind, .18) }));
      chart.append(svg('circle', { cx: x(end.t), cy: y(end.value), r: 4.5, fill: colour, class: 'halo', 'stroke-width': 2 }));
    }
    chart.append(guide.line, guide.dot);
    guide.line.setAttribute('y1', top); guide.line.setAttribute('y2', top + plotH);
    hideGuide();
    chart.setAttribute('aria-label', `${label} over the ${span}: ${rows.length} ${bars ? 'days' : 'readings'}, from ${fmt(stats.min, kind)} to ${fmt(stats.max, kind)}. Every reading is listed below.`);

    const thinned = !bars && rows.length > Math.floor(plotW / 4);
    setText($('legend'), (kind === 'bp' ? 'Solid line: top number. Dashed: bottom number. ' : bars ? "Each bar is that day's total. " : 'Dashed line: your average. ')
      + (thinned ? 'Close readings are averaged together to fit. ' : '') + 'Times are local.');
  }

  // The week and the month, whatever range the chart is showing.
  function drawAverages(now) {
    const holder = $('averages');
    holder.replaceChildren();
    const unit = shortUnit(kind);
    for (const [span, title, before] of [[7, '7-day average', 'the 7 days before'], [30, '30-day average', 'the 30 days before']]) {
      const trend = windowTrend(all, kind, span, now);
      const box = document.createElement('div');
      const dd = document.createElement('dd');
      dd.append(trend ? fmt(trend.avg, kind) + (trend.dia ? '/' + fmt(trend.dia, kind) : '') : '–');
      if (unit && trend) dd.append(Object.assign(document.createElement('small'), { textContent: unit }));
      let line = 'No readings yet';
      if (trend && trend.change === null) line = `From ${trend.days} ${trend.days === 1 ? 'day' : 'days'} so far`;
      else if (trend) {
        const shift = fmt(Math.abs(trend.change), kind);
        line = shift === '0' ? 'Same as ' + before : (trend.change > 0 ? 'Up ' : 'Down ') + shift + ' from ' + before;
      }
      box.append(Object.assign(document.createElement('dt'), { textContent: title }), dd, Object.assign(document.createElement('dd'), { className: 'shift', textContent: line }));
      holder.append(box);
    }
  }

  // Today against his own recent days. Built only from saved readings.
  const COMPARE = [
    ['hr', 'min', 'Lowest heart rate', 'lowest heart rate'],
    ['hrv', 'avg', 'Average HRV', 'average HRV'],
    ['stress', 'avg', 'Average stress', 'average stress'],
    ['spo2', 'avg', 'Average oxygen', 'average oxygen']
  ];
  const WORDS = { usual: 'In your usual range', above: 'Higher than usual', below: 'Lower than usual', waiting: 'Not enough readings yet today', learning: 'Learning your usual range' };
  function drawCompare(now) {
    const holder = $('compare');
    holder.replaceChildren();
    const found = COMPARE.map(([of, stat, title, word]) => ({ of, title, word, ...compareToday(all, of, stat, now) }));
    for (const item of found) {
      const row = document.createElement('div');
      row.className = 'mark';
      row.dataset.state = item.state;
      row.style.setProperty('--c', tone(item.of).join(' '));
      const unit = shortUnit(item.of);
      const value = document.createElement('strong');
      value.append(fmt(item.value ?? NaN, item.of));
      if (unit && item.value !== null) value.append(Object.assign(document.createElement('small'), { textContent: unit }));
      const bar = document.createElement('i');
      bar.setAttribute('aria-hidden', 'true');
      if (item.low !== null) {
        const pad = Math.max((item.high - item.low) * 0.6, LOOK[item.of].span / 2);
        const lo = Math.min(item.low, item.value ?? item.low) - pad, hi = Math.max(item.high, item.value ?? item.high) + pad;
        const at = v => ((v - lo) / (hi - lo)) * 100;
        const band = document.createElement('b');
        band.style.left = at(item.low) + '%';
        band.style.width = Math.max(2, at(item.high) - at(item.low)) + '%';
        bar.append(band);
        if (item.value !== null) {
          const dot = document.createElement('em');
          dot.style.left = at(item.value) + '%';
          bar.append(dot);
        }
      }
      const left = ENOUGH_DAYS - item.days;
      const note = item.state === 'learning' ? `${left} more ${left === 1 ? 'day' : 'days'} of readings to go`
        : `Usually ${item.low === item.high ? '' : fmt(item.low, item.of) + ' to '}${fmt(item.high, item.of)}${unit === '%' ? '%' : unit ? ' ' + unit : ''}`;
      row.append(Object.assign(document.createElement('span'), { className: 'mark-name', textContent: item.title }), value, bar,
        Object.assign(document.createElement('span'), { className: 'mark-state', textContent: WORDS[item.state] }),
        Object.assign(document.createElement('span'), { className: 'mark-note', textContent: note }));
      holder.append(row);
    }
    const said = state => found.filter(item => item.state === state).map(item => item.word);
    const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    const usual = said('usual'), parts = [];
    for (const [state, tail] of [['above', 'higher than usual'], ['below', 'lower than usual']]) {
      const names = said(state);
      if (names.length) parts.push(`Your ${list(names)} ${names.length > 1 ? 'are' : 'is'} ${tail} so far today.`);
    }
    if (usual.length) parts.push(parts.length ? 'The rest is in your usual range.' : `Your ${list(usual)} ${usual.length > 1 ? 'are' : 'is'} in your usual range so far today.`);
    setText($('headline'), parts.join(' ') || (found.some(item => item.state === 'waiting') ? 'Not enough readings yet today to compare with your other days.'
      : 'A few more days of readings and this page can show what is usual for you.'));
  }

  // Hover or touch the chart to read any point.
  let plotPoints = [];
  const guide = {
    line: svg('line', { class: 'guide', 'stroke-width': 1 }),
    dot: svg('circle', { class: 'halo', r: 5.5, 'stroke-width': 2 })
  };
  function hideGuide() {
    guide.line.setAttribute('visibility', 'hidden');
    guide.dot.setAttribute('visibility', 'hidden');
    $('tip').hidden = true;
  }
  function showGuide(event) {
    if (!plotPoints.length) return;
    const box = $('chart').getBoundingClientRect();
    const px = event.clientX - box.left;
    let best = plotPoints[0];
    for (const point of plotPoints) if (Math.abs(point.x - px) < Math.abs(best.x - px)) best = point;
    guide.line.setAttribute('x1', best.x); guide.line.setAttribute('x2', best.x);
    guide.dot.setAttribute('cx', best.x); guide.dot.setAttribute('cy', best.y);
    guide.dot.setAttribute('fill', rgb(kind));
    guide.line.removeAttribute('visibility');
    guide.dot.removeAttribute('visibility');
    const tip = $('tip');
    const bars = kind === 'steps' && days > 1;
    const unit = shortUnit(kind);
    tip.replaceChildren(
      Object.assign(document.createElement('b'), { textContent: reading(best.row, kind) + (unit ? ' ' + unit : bars ? ' steps' : '') }),
      Object.assign(document.createElement('span'), { textContent: bars ? dayName.format(new Date(best.row.t * 1000)) : stamp.format(new Date(best.row.t * 1000)) })
    );
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(box.width - half, Math.max(half, best.x)) + 'px';
    tip.style.top = best.y + 'px';
  }

  function drawCards(now) {
    const holder = $('cards');
    if (!holder.children.length) {
      for (const of of KINDS) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'card';
        card.dataset.k = of;

        card.innerHTML = '<span></span><strong></strong><em></em><svg preserveAspectRatio="none" aria-hidden="true"></svg><small class="week"></small>';
        card.querySelector('span').textContent = LOOK[of].short;
        card.addEventListener('click', () => { choose(of, true); render(); });
        holder.append(card);
      }
    }
    for (const card of holder.children) {
      const of = card.dataset.k;
      card.style.setProperty('--c', tone(of).join(' '));
      card.setAttribute('aria-pressed', String(of === kind));
      const last = latest(of);
      const walked = of === 'steps' ? stepsToday() : null;
      const strong = card.querySelector('strong');
      const today = of === 'steps' ? walked && { value: walked.steps, t: now } : last;
      strong.replaceChildren(reading(today, of));
      const unit = shortUnit(of);
      if (unit && today) strong.append(Object.assign(document.createElement('small'), { textContent: unit }));
      card.querySelector('em').textContent = of === 'steps' ? !walked ? 'None saved yet today' : 'Today' + (Number.isFinite(walked.distance) ? ', ' + number.format(walked.distance / 1609.34) + ' miles' : '') + (Number.isFinite(local?.calories) ? ', ' + whole.format(local.calories) + ' calories' : '') : last ? ago(last.t) : 'No readings yet';
      const week = windowTrend(all, of, 7, now);
      const range = !week ? 'Nothing in the past 7 days'
        : of === 'steps' ? `7 days: ${fmt(week.avg, of)} a day, best ${fmt(week.max, of)}`
        : `7 days: ${fmt(week.min, of)} to ${fmt(week.max, of)}, average ${fmt(week.avg, of)}`;
      card.querySelector('.week').textContent = range;
      card.setAttribute('aria-label', `${MEASURES[of][0]}: ${reading(today, of)} ${unit}. ${range}. Show it over time.`);
      spark(card.querySelector('svg'), of, rowsFor(of, 7, now), now, 7);
    }
  }

  function spark(graphic, of, rows, now, days) {
    graphic.replaceChildren();
    const W = 200, H = 40;
    graphic.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!rows.length) return;
    const s = measureStats(rows);
    const lo = of === 'steps' && days > 1 ? 0 : s.min - Math.max((s.max - s.min) * 0.15, LOOK[of].span / 4);
    const hi = s.max + Math.max((s.max - s.min) * 0.15, LOOK[of].span / 4);
    // Fill the card from the first reading to the last, so a few days of data in a long range still reads.
    const bars = of === 'steps' && days > 1;
    const first = rows[0].t, last = rows[rows.length - 1].t;
    const pad = bars ? DAY / 2 : 0;
    const since = first - pad, width = Math.max(last - first + pad * 2, bars ? DAY : 3600);
    const x = t => ((t - since) / width) * W;
    const y = v => 2 + (1 - (v - lo) / (hi - lo)) * (H - 4);
    if (of === 'steps' && days > 1) {
      const w = Math.min(26, Math.max(2, (W * DAY / width) * 0.55));
      for (const row of rows) graphic.append(svg('rect', { x: x(row.t) - w / 2, y: y(row.value), width: w, height: H - y(row.value), rx: 1.5, fill: rgb(of, .8) }));
      return;
    }
    const points = thin(rows, since, width, 60);
    if (points.length === 1) { graphic.append(svg('circle', { cx: x(points[0].t), cy: y(points[0].value), r: 2.5, fill: rgb(of) })); return; }
    graphic.append(svg('polyline', {
      points: points.map(row => x(row.t).toFixed(1) + ',' + y(row.value).toFixed(1)).join(' '),
      fill: 'none', stroke: rgb(of), 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke'
    }));
  }

  function drawLog() {
    const rows = all.filter(row => row.kind === kind);
    setText($('log-title'), rows.length ? `Every ${LOOK[kind].verb} reading (${whole.format(rows.length)})` : `Every ${LOOK[kind].verb} reading`);
    const body = $('log-rows');
    if (shown && body.dataset.k === kind && body.dataset.n === String(rows.length)) return;
    body.replaceChildren();
    body.dataset.k = kind;
    body.dataset.n = String(rows.length);
    shown = 0;
    more();
  }
  function more() {
    const rows = all.filter(row => row.kind === kind);
    const page = rows.slice(Math.max(0, rows.length - shown - PAGE), rows.length - shown).reverse();
    const fragment = document.createDocumentFragment();
    const unit = shortUnit(kind) || (kind === 'steps' ? 'steps' : '');
    for (const row of page) {
      const tr = document.createElement('tr');
      const when = document.createElement('td');
      const time = document.createElement('time');
      time.dateTime = new Date(row.t * 1000).toISOString();
      time.textContent = stamp.format(new Date(row.t * 1000));
      when.append(time);
      const what = document.createElement('td');
      what.append(Object.assign(document.createElement('b'), { textContent: reading(row, kind) }), unit ? ' ' + unit : '');
      tr.append(when, what);
      fragment.append(tr);
    }
    $('log-rows').append(fragment);
    shown += page.length;
    $('log-more').hidden = shown >= rows.length;
    setText($('log-note'), rows.length ? `${whole.format(shown)} of ${whole.format(rows.length)}, newest first.`
      + (limited ? ' Only the latest 20,000 readings are kept here.' : '') : 'Nothing saved yet.');
  }

  /* -- The ring dial: a titanium band with light inside that beats with a live heart rate -- */

  const canvas = $('dial');
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let colour = [...tone('hr')], beat = 0, before = 0, lit = 0.35, frameId = 0;

  function wake() {
    if (!frameId && !document.hidden && loaded) frameId = requestAnimationFrame(draw);
  }
  function draw(ms) {
    frameId = 0;
    const size = canvas.clientWidth;
    if (!size) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const still = calm.matches;
    const t = still ? 0 : ms / 1000;
    const step = Math.min((ms - before) / 1000, 0.1);
    before = ms;
    const c = size / 2, R = size * 0.405;
    const r = ring();
    const busy = measuring();
    const ok = light() === 'active';
    const target = tone(kind);
    colour = colour.map((n, i) => (still ? target[i] : n + (target[i] - n) * 0.07));
    const tint = a => `rgba(${colour.map(Math.round).join(',')},${a})`;
    lit += ((busy ? 1 : ok ? 0.62 : 0.25) - lit) * (still ? 1 : 0.05);
    const bpm = busy && r.measure.kind === 'hr' && r.measure.value;
    beat = (beat + step * (bpm ? bpm / 60 : 0.22)) % 1;
    const pulse = still ? 0.3 : bpm ? Math.exp(-beat * 5) : 0.3 + 0.3 * Math.sin(beat * 2 * Math.PI);

    const glow = ctx.createRadialGradient(c, c, R * 0.5, c, c, R * 1.22);
    glow.addColorStop(0, tint(0));
    glow.addColorStop(0.62, tint(0.2 * lit * (0.5 + pulse)));
    glow.addColorStop(1, tint(0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    const metal = ctx.createConicGradient(-0.9, c, c);
    [[0, '#8b8288'], [0.1, '#f1eaec'], [0.2, '#5b5259'], [0.36, '#2a2328'], [0.5, '#6d646a'],
      [0.6, '#cfc6ca'], [0.7, '#4b4349'], [0.86, '#231c21'], [1, '#8b8288']].forEach(([at, hex]) => metal.addColorStop(at, hex));
    ctx.lineWidth = size * 0.058; ctx.strokeStyle = metal;
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.28)';
    ctx.beginPath(); ctx.arc(c, c, R + size * 0.0285, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = size * 0.008;
    ctx.beginPath(); ctx.arc(c, c, R - size * 0.026, 0, Math.PI * 2); ctx.stroke();

    ctx.globalCompositeOperation = daylight.matches ? 'source-over' : 'lighter';
    const r0 = R - size * 0.058;
    for (let n = 0; n < 6; n++) {
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        const w = Math.sin(a * 3 + t * (0.5 + n * 0.09) + n) * Math.sin(a * 2 - t * 0.4 + n * 0.8);
        const rad = r0 + w * size * (0.008 + 0.02 * pulse * lit) - n * size * 0.0022;
        ctx[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * rad, c + Math.sin(a) * rad);
      }
      ctx.strokeStyle = tint((0.1 + 0.42 * lit) * (1 - n * 0.12)); ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';

    if (busy) {
      const done = Math.min((Date.now() / 1000 - r.measure.started) / r.measure.limit, 1);
      ctx.lineCap = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = tint(1);
      ctx.beginPath(); ctx.arc(c, c, R + size * 0.055, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2); ctx.stroke();
    }
    if (!document.hidden && (!still || busy)) frameId = requestAnimationFrame(draw);
  }

  /* -- Wiring -- */

  $('tabs').addEventListener('click', event => {
    const button = event.target.closest('button[data-k]');
    if (button) { choose(button.dataset.k, false); render(); }
  });
  $('range').addEventListener('click', event => {
    const button = event.target.closest('button[data-days]');
    if (!button) return;
    days = Number(button.dataset.days);
    charts.dirty = true;
    render();
  });
  $('go').addEventListener('click', () => send(measuring() ? { do: 'stop' } : { do: 'measure', kind }));
  $('live').addEventListener('click', () => send({ do: 'measure', kind: 'hr', live: true }));
  $('auto').addEventListener('click', () => send({ do: 'auto', on: !local?.auto?.on }));
  $('flick').addEventListener('click', () => send({ do: 'remote', on: !local?.remote?.on }));
  $('connect').addEventListener('click', () => {
    if (local && local.phase === 'released') { send({ do: 'connect' }); return; }
    if (local) { turnOff(); return; }
    wanted = true;
    mayLaunch = true;
    consent(true);
    connect();
    render();
  });
  $('reconnect').addEventListener('click', () => { $('reconnect').hidden = true; send({ do: 'reconnect' }); });
  $('refresh').addEventListener('click', refresh);
  $('gate-retry').addEventListener('click', () => void load(token));
  $('log-more').addEventListener('click', more);
  const plot = $('chart');
  plot.addEventListener('pointermove', showGuide);
  plot.addEventListener('pointerdown', showGuide);
  plot.addEventListener('pointerleave', hideGuide);
  new ResizeObserver(() => render()).observe($('plot'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    connect();
    poll();
    render(true);
  });
  daylight.addEventListener('change', () => render(true));
  setInterval(() => { if (measuring()) render(); }, 1000);
  setInterval(() => render(), 30000);

  if (!globalThis.supabase) { gate('Studio sign-in could not load. Return to the Dashboard and try again.', { signIn: true }); return; }
  const auth = globalThis.supabase.createClient(
    'https://zdtkwpzdwnzzmdwrvmka.supabase.co',
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE'
  ).auth;
  // Never await inside this callback: Supabase holds a lock while it runs.
  auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { setTimeout(() => void load(''), 0); return; }
    const nextToken = session?.access_token || '';
    if (event === 'INITIAL_SESSION' || nextToken !== token) setTimeout(() => void load(nextToken), 0);
  });
}

function ticks(lo, hi) {
  const raw = (hi - lo) / 3;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}
function xLabels(since, now, days) {
  if (days === 1) {
    const out = [];
    const first = new Date(since * 1000); first.setMinutes(0, 0, 0);
    for (let t = first.getTime() / 1000 + 3600; t < now; t += 3600) {
      if (new Date(t * 1000).getHours() % 6 === 0) out.push([t, 'middle']);
    }
    return out;
  }
  const every = days <= 7 ? 1 : days <= 30 ? 7 : 21;
  const out = [];
  const day = new Date(now * 1000); day.setHours(0, 0, 0, 0);
  for (let t = day.getTime() / 1000; t > since + DAY * 0.3; t -= every * DAY) out.unshift([t, 'middle']);
  return out;
}

// The Dashboard borrows the data shaping above; only the Health page has the dial.
if (typeof document !== 'undefined' && document.getElementById('dial')) start();
