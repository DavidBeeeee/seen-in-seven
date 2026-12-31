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
const SLEEP_LOOK = { short: 'Sleep', rgb: [132, 150, 255], day: [52, 70, 196], span: 2, verb: 'sleep' };
const lookOf = of => (of === 'sleep' ? SLEEP_LOOK : LOOK[of]);
export const PICKS = [...KINDS, 'sleep'];   // everything Over time can show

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

/* ---- Over time: several stats on the same dates ---- */

// Nothing picked means every stat. The first tap shows one stat alone, further
// taps add or remove, and removing the last one brings every stat back.
export function togglePick(picked, of) {
  if (of === 'all' || !PICKS.includes(of)) return [];
  const next = picked.includes(of) ? picked.filter(k => k !== of) : [...picked, of];
  return next.length === PICKS.length ? [] : PICKS.filter(k => next.includes(k));
}
// The point closest to a moment, or null when nothing was read near it, so a
// gap in one stat is never filled with a reading from another time.
export function nearestPoint(points, t, reach) {
  let best = null;
  for (const point of points) if (!best || Math.abs(point.t - t) < Math.abs(best.t - t)) best = point;
  return best && Math.abs(best.t - t) <= reach ? best : null;
}
// Where most of his own readings fell over the past 30 days, not counting today:
// the middle 80% of single readings, or the middle half of whole days of steps
// (the same rule as sleep). Null until there are enough earlier days.
export function usualRange(rows, kind, now, key = 'value') {
  const start = new Date(now * 1000);
  start.setHours(0, 0, 0, 0);
  const before = rangeRows(rows, 30, now).filter(row => row.kind === kind && row.t < start.getTime() / 1000);
  if (dailyStats(before, kind).length < ENOUGH_DAYS) return null;
  const values = (kind === 'steps' ? dailySteps(before) : before).map(row => row[key]).filter(Number.isFinite).sort((a, b) => a - b);
  if (values.length < ENOUGH_DAYS) return null;
  const edge = kind === 'steps' ? 0.25 : 0.1;
  const at = q => values[Math.round(q * (values.length - 1))];
  return { low: at(edge), high: at(1 - edge) };
}
// The last second of yesterday, by his own clock.
export function yesterdayEnd(now) {
  const midnight = new Date(now * 1000);
  midnight.setHours(0, 0, 0, 0);
  return midnight.getTime() / 1000 - 1;
}
// Nights as bars: the value is hours asleep, placed on the day he woke up.
export function sleepRows(nights) {
  return nights.filter(n => n.asleep > 0).map(n => {
    const day = new Date(n.end * 1000);
    day.setHours(12, 0, 0, 0);
    return { kind: 'sleep', t: day.getTime() / 1000, value: n.asleep / 3600, start: n.start, end: n.end };
  });
}
// Average sleep in a window and its change from the window before, by the same
// rule as every other stat: no change is claimed without enough earlier nights.
export function sleepTrend(nights, days, now) {
  const asleep = list => measureStats(sleepRows(list));
  const current = asleep(sleepWindow(nights, days, now));
  if (!current) return null;
  const from = now - days * DAY;
  const before = nights.filter(n => n.asleep > 0 && n.end > from - days * DAY && n.end <= from);
  const prior = before.length >= ENOUGH_NIGHTS ? asleep(before) : null;
  return { ...current, change: prior ? current.avg - prior.avg : null };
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
const tone = kind => (daylight.matches ? lookOf(kind).day : lookOf(kind).rgb);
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
  let kind = 'hr';          // what the ring panel and the reading list show
  let days = 7;
  let yesterday = false;    // the whole of yesterday, midnight to midnight, in place of the past 24 hours
  let picked = [];          // what Over time shows; empty means every stat
  let shown = 0;
  let nights = [];          // sleep, grouped by night (WBR-555)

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
  const VIEW = 'workerbee_health_view';
  try {
    const view = JSON.parse(localStorage.getItem(VIEW)) || {};
    if ([1, 7, 30, 90].includes(view.days)) days = view.days;
    yesterday = days === 1 && view.yesterday === true;
    if (Array.isArray(view.picked)) picked = PICKS.filter(k => view.picked.includes(k));
  } catch { /* start with every stat over a week */ }
  const keepView = () => { try { localStorage.setItem(VIEW, JSON.stringify({ days, yesterday, picked })); } catch { /* private mode */ } };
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

    const usual = usualSleep(nights, now);
    setText($('sleep-usual'), usual.state === 'ready'
      ? `Your usual over the past 30 days is ${duration(usual.low)} to ${duration(usual.high)}, from ${usual.nights} of your own nights.`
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
  function render(dataChanged = false) {
    if (!loaded) return;
    if (dataChanged) charts.dirty = true;
    const r = ring();
    const busy = measuring();
    if (busy && r.measure.started !== lastMeasure) {
      // Follow a measurement wherever it was started.
      lastMeasure = r.measure.started;
      choose(r.measure.kind);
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

    for (const button of document.querySelectorAll('.tabs button')) button.setAttribute('aria-pressed', String(button.dataset.k === kind));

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

  function choose(next) {
    if (!Object.hasOwn(MEASURES, next) || next === kind) return;
    kind = next;
    shown = 0;
    charts.dirty = true;
  }

  function rowsFor(of, span, now) {
    const rows = rangeRows(all, span, now).filter(row => row.kind === of);
    return of === 'steps' && span > 1 ? dailySteps(rows) : rows;
  }

  function drawCharts() {
    const width = $('lanes').clientWidth;
    const sig = [kind, days, yesterday, picked, width, all.length, all.length && all[all.length - 1].t, nights.length, Math.floor(Date.now() / 60000)].join('|');
    if (!charts.dirty && sig === charts.sig) return;
    charts.dirty = false;
    charts.sig = sig;
    const now = Date.now() / 1000;
    const until = yesterday ? yesterdayEnd(now) : now;
    drawPicks(until);
    drawLanes(until, width);
    drawCompare(now);
    drawLog();
  }

  // One stat over the chosen range: the average for its square, the lows and
  // highs for its lane. The ring panel has the latest reading.
  const SPAN = { 1: '24 hours', 7: 'week', 30: 'month', 90: '3 months' };
  const spanWords = () => (yesterday ? 'yesterday' : `the past ${SPAN[days]}`);
  const nightsIn = now => sleepWindow(nights, days, now).filter(n => !yesterday || n.end <= now);
  function summary(of, now) {
    const sleeping = of === 'sleep';
    const rows = sleeping ? sleepRows(nightsIn(now)) : rowsFor(of, days, now);
    if (!rows.length) return { rows, value: '–', unit: '', note: 'No readings', range: '–', about: yesterday ? 'Nothing yesterday' : `Nothing in ${spanWords()}` };
    const stats = measureStats(rows), lows = measureStats(rows, 'dia');
    const show = v => (sleeping ? duration(v * 3600) : fmt(v, of));
    const out = { rows, stats, lows, value: show(stats.avg) + (lows ? '/' + fmt(lows.avg, of) : ''), unit: sleeping ? '' : shortUnit(of) };
    if (of === 'steps' && days === 1) {
      // Steps count up through the day, so within one day only the count itself means anything.
      const last = rows.at(-1);
      if (yesterday) return { ...out, value: fmt(last.value, of), note: 'total', range: fmt(last.value, of), about: 'Total for the day' };
      const by = 'by ' + clock.format(new Date(last.t * 1000));
      return { ...out, value: fmt(last.value, of), note: by, range: fmt(last.value, of), about: 'Counted ' + by };
    }
    const trend = sleeping ? sleepTrend(nights, days, now) : windowTrend(all, of, days, now);
    out.note = 'average';
    if (trend && trend.change !== null) {
      const by = show(Math.abs(trend.change));
      out.note = by === '0' || by === '0m' ? 'no change' : (trend.change > 0 ? 'up ' : 'down ') + by;
    }
    const one = rows.length === 1;
    out.range = one ? withUnit(stats.min, of) : sleeping ? `${show(stats.min)} to ${show(stats.max)}` : `${fmt(stats.min, of)} to ${withUnit(stats.max, of)}`;
    out.about = one ? (sleeping ? 'One night' : 'One reading') : of === 'bp' ? 'Top number' : of === 'steps' ? 'Lowest to best day' : sleeping ? 'Shortest to longest' : 'Low to high';
    return out;
  }

  // One square per stat: its average over the chosen range, and the switch that shows it below.
  function drawPicks(now) {
    const holder = $('picks');
    if (!holder.children.length) {
      for (const of of ['all', ...PICKS]) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.dataset.k = of;
        tile.append(...['span', 'strong', 'em'].map(tag => document.createElement(tag)));
        tile.querySelector('span').textContent = of === 'all' ? 'All' : lookOf(of).short;
        holder.append(tile);
      }
    }
    for (const tile of holder.children) {
      const of = tile.dataset.k;
      const on = of === 'all' ? !picked.length : picked.includes(of);
      tile.setAttribute('aria-pressed', String(on));
      if (of !== 'all') tile.style.setProperty('--c', tone(of).join(' '));
      const { value, unit, note } = of === 'all' ? { value: String(PICKS.length), unit: 'stats', note: 'Compare all' } : summary(of, now);
      const strong = tile.querySelector('strong');
      strong.replaceChildren(value);
      if (unit) strong.append(Object.assign(document.createElement('small'), { textContent: unit }));
      setText(tile.querySelector('em'), note);
    }
    const compared = [...holder.querySelectorAll('em')].some(em => /^(up|down|no change)/.test(em.textContent));
    setText($('trend-note'), `Averages for ${spanWords()}` + (compared ? `, and the change from the ${SPAN[days]} before` : ''));
  }
  // Every chosen stat gets its own lane and its own scale, and all lanes share
  // one time axis, so the same moment lines up straight down the page.
  let lanes = [];
  let frame = null;
  let guideAt = null;
  const withUnit = (value, of) => (of === 'sleep' ? duration(value * 3600)
    : fmt(value, of) + (shortUnit(of) === '%' ? '%' : shortUnit(of) ? ' ' + shortUnit(of) : ''));
  function drawLanes(now, width) {
    for (const button of $('range').children) button.setAttribute('aria-pressed', String(button.dataset.days === (yesterday ? 'yesterday' : String(days))));
    const show = picked.length ? picked : PICKS;
    const narrow = matchMedia('(max-width: 700px)').matches; // the same width as css/health.css
    const side = narrow ? 0 : 172;      // the words sit beside each lane, or above it on a phone
    const scale = 40, right = 8;
    const H = show.length === 1 ? (narrow ? 170 : 230) : show.length === 2 ? 120 : show.length <= 4 ? 84 : narrow ? 48 : 54;
    const plotW = Math.max(10, width - side - scale - right);
    const since = now - days * DAY;
    const x = t => scale + ((t - since) / (days * DAY)) * plotW;
    frame = { left: side + scale, plotW, since, now, x };

    lanes = show.map(of => {
      const node = document.createElement('div');
      node.className = 'lane';
      node.style.setProperty('--c', tone(of).join(' '));
      const words = document.createElement('div');
      words.className = 'lane-words';
      const [name, big, small] = ['span', 'b', 'small'].map(tag => document.createElement(tag));
      name.textContent = lookOf(of).short;
      words.append(name, big, small);
      const chart = svg('svg', { role: 'img', width: width - side, height: H, viewBox: `0 0 ${width - side} ${H}` });
      node.append(words, chart);

      const sum = summary(of, now);
      const lane = { of, big, small, points: [], bars: of === 'sleep' || (of === 'steps' && days > 1), rest: [sum.range, sum.about] };
      if (sum.rows.length) drawLane(chart, lane, sum.rows, sum.stats, sum.lows, { H, plotW, scale, since, now, x });
      chart.setAttribute('aria-label', sum.rows.length ? `${of === 'sleep' ? 'Sleep' : MEASURES[of][0]} ${yesterday ? 'yesterday' : `over ${spanWords()}`}: average ${sum.value} ${sum.unit}, ${sum.range}`
        : `${lookOf(of).short}: nothing ${yesterday ? 'yesterday' : `in ${spanWords()}`}`);
      return { ...lane, node };
    });
    $('lane-list').replaceChildren(...lanes.map(lane => lane.node));

    const axis = $('axis');
    axis.replaceChildren();
    axis.setAttribute('width', width); axis.setAttribute('height', 20);
    const labels = xLabels(since, now, days);
    const step = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(plotW / 58))));
    for (const [t] of labels.filter((_, i) => (labels.length - 1 - i) % step === 0)) {
      const text = svg('text', { x: side + x(t), y: 14, 'text-anchor': side + x(t) > width - 24 ? 'end' : 'middle' });
      text.textContent = days === 1 ? hour.format(new Date(t * 1000)) : shortDay.format(new Date(t * 1000));
      axis.append(text);
    }
    setText($('legend'), [
      picked.length ? 'Tap more stats to compare them. Tap one again to take it off.' : 'Tap a stat to see it on its own, then tap more to compare.',
      show.includes('bp') ? 'Pressure: solid is the top number, dashed the bottom.' : '',
      lanes.some(lane => lane.banded) ? 'Shaded band: your own usual over the past 30 days.' : ''
    ].filter(Boolean).join(' '));
    if (guideAt === null) hideGuide(); else showGuide(guideAt);
  }

  function drawLane(chart, lane, rows, stats, lows, { H, plotW, scale, since, now, x }) {
    const { of, bars } = lane;
    const top = 7, bottom = H - 5;
    const colour = rgb(of);
    let lo = Math.min(stats.min, lows?.min ?? Infinity), hi = stats.max;
    // His usual, drawn behind the readings. Steps within one day are still counting up, so they get none.
    const bands = [];
    if (of === 'sleep') {
      const usual = usualSleep(nights, now);
      if (usual.state === 'ready') bands.push({ low: usual.low / 3600, high: usual.high / 3600 });
    } else if (of !== 'steps' || days > 1) {
      bands.push(...[usualRange(all, of, now), lows && usualRange(all, of, now, 'dia')].filter(Boolean));
    }
    lane.banded = bands.length > 0;
    for (const band of bands) { lo = Math.min(lo, band.low); hi = Math.max(hi, band.high); }
    const room = Math.max((hi - lo) * 0.12, lookOf(of).span / 2);
    lo = bars ? 0 : Math.max(0, lo - room);
    hi = bars ? hi * 1.06 || 1 : hi + room;
    if (of === 'spo2') hi = Math.min(hi, 100.5);
    const y = v => top + (1 - (v - lo) / (hi - lo)) * (bottom - top);

    // A short lane keeps only its outer gridlines so the numbers never collide.
    let marks = ticks(lo, hi);
    if (H < 100 && marks.length > 2) marks = [marks[0], marks.at(-1)];
    for (const v of marks) {
      chart.append(svg('line', { x1: scale, x2: scale + plotW, y1: y(v), y2: y(v), class: 'grid' }));
      const text = svg('text', { x: scale - 7, y: Math.min(H - 2, y(v) + 4), 'text-anchor': 'end' });
      text.textContent = of === 'sleep' ? number.format(v) + 'h' : of === 'steps' && v >= 1000 ? number.format(v / 1000) + 'k' : fmt(v, of);
      chart.append(text);
    }
    for (const band of bands) {
      chart.append(svg('rect', { x: scale, width: plotW, y: y(band.high), height: Math.max(2, y(band.low) - y(band.high)), rx: 2, fill: rgb(of, .15), class: 'usual' }));
    }
    if (bars) {
      const slot = plotW / days;
      const w = Math.max(2, Math.min(34, slot * 0.6));
      for (const row of rows) {
        // Over one day a night is drawn as long as it lasted.
        const from = days === 1 ? Math.max(scale, x(row.start)) : 0;
        const wide = days === 1 ? Math.max(2, x(Math.min(row.end, now)) - from) : w;
        const cx = days === 1 ? from + wide / 2 : Math.min(scale + plotW - w / 2, Math.max(scale + w / 2, x(row.t)));
        chart.append(svg('rect', { x: cx - wide / 2, y: y(row.value), width: wide, height: Math.max(1, bottom - y(row.value)), rx: Math.min(3, wide / 3), fill: colour, opacity: '.85' }));
        lane.points.push({ t: since + ((cx - scale) / plotW) * days * DAY, y: y(row.value), row });
      }
    } else {
      const columns = Math.max(1, Math.floor(plotW / 4));
      const points = thin(rows, since, days * DAY, columns);
      const gap = Math.max(3 * 3600, (days * DAY) / 24);
      const runs = [];
      for (const row of points) {
        const run = runs[runs.length - 1];
        if (!run || row.t - run[run.length - 1].t > gap) runs.push([row]); else run.push(row);
      }
      const path = (run, key) => run.filter(row => Number.isFinite(row[key])).map(row => x(row.t).toFixed(1) + ',' + y(row[key]).toFixed(1)).join(' ');
      for (const run of runs) {
        if (run.length < 2) {
          chart.append(svg('circle', { cx: x(run[0].t), cy: y(run[0].value), r: 2.4, fill: colour }));
          if (Number.isFinite(run[0].dia)) chart.append(svg('circle', { cx: x(run[0].t), cy: y(run[0].dia), r: 2, fill: rgb(of, .6) }));
          continue;
        }
        chart.append(svg('polyline', { points: path(run, 'value'), fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        if (lows) chart.append(svg('polyline', { points: path(run, 'dia'), fill: 'none', stroke: rgb(of, .6), 'stroke-width': 1.6, 'stroke-dasharray': '4 3', 'stroke-linejoin': 'round' }));
      }
      for (const row of points) lane.points.push({ t: row.t, y: y(row.value), row });
      lane.averaged = rows.length > columns;
    }
    lane.dot = svg('circle', { class: 'halo', r: 4.5, 'stroke-width': 2, fill: colour, visibility: 'hidden' });
    chart.append(lane.dot);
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

  // Point at any moment to read every lane at that same moment.
  function hideGuide() {
    guideAt = null;
    $('cross').hidden = true;
    setText($('lane-when'), '');
    for (const lane of lanes) {
      lane.dot?.setAttribute('visibility', 'hidden');
      setText(lane.big, lane.rest[0]);
      setText(lane.small, lane.rest[1]);
    }
  }
  function showGuide(t) {
    if (!frame) return;
    guideAt = Math.min(frame.now, Math.max(frame.since, t));
    const cross = $('cross');
    cross.hidden = false;
    cross.style.left = frame.left - 40 + frame.x(guideAt) + 'px';
    const at = new Date(guideAt * 1000);
    setText($('lane-when'), days <= 7 ? stamp.format(at) : dayName.format(at));
    for (const lane of lanes) {
      const reach = lane.bars ? (days === 1 ? DAY / 4 : DAY * 0.6) : Math.max(2 * 3600, (days * DAY) / 40);
      const point = nearestPoint(lane.points, guideAt, reach);
      lane.dot?.setAttribute('visibility', point ? 'visible' : 'hidden');
      if (!point) { setText(lane.big, '–'); setText(lane.small, 'Nothing near this time'); continue; }
      lane.dot.setAttribute('cx', frame.x(point.t));
      lane.dot.setAttribute('cy', point.y);
      setText(lane.big, lane.of === 'bp' ? reading(point.row, 'bp') + ' mmHg' : withUnit(point.row.value, lane.of));
      const when = new Date(point.row.t * 1000);
      setText(lane.small, lane.bars ? dayName.format(when) : (lane.averaged ? 'Around ' : '') + (days === 1 ? clock.format(when) : stamp.format(when)));
    }
  }
  function pointGuide(event) {
    if (!frame) return;
    const px = event.clientX - $('lanes').getBoundingClientRect().left - frame.left;
    if (px < -12 || px > frame.plotW + 12) { hideGuide(); return; }
    showGuide(frame.since + (px / frame.plotW) * days * DAY);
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

  for (const id of ['tabs', 'log-tabs']) $(id).addEventListener('click', event => {
    const button = event.target.closest('button[data-k]');
    if (button) { choose(button.dataset.k); render(); }
  });
  $('picks').addEventListener('click', event => {
    const button = event.target.closest('button[data-k]');
    if (!button) return;
    picked = togglePick(picked, button.dataset.k);
    if (picked.length === 1 && !measuring()) choose(picked[0]);
    keepView();
    render(true);
  });
  $('range').addEventListener('click', event => {
    const button = event.target.closest('button[data-days]');
    if (!button) return;
    yesterday = button.dataset.days === 'yesterday';
    days = yesterday ? 1 : Number(button.dataset.days);
    hideGuide();
    keepView();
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
  const area = $('lanes');
  area.addEventListener('pointermove', pointGuide);
  area.addEventListener('pointerdown', pointGuide);
  area.addEventListener('pointerleave', hideGuide);
  area.addEventListener('blur', hideGuide);
  area.addEventListener('keydown', event => {
    if (event.key === 'Escape') { hideGuide(); return; }
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!way || !frame) return;
    event.preventDefault();
    showGuide((guideAt ?? frame.now) + way * (days === 1 ? 1800 : days === 7 ? 3 * 3600 : DAY));
  });
  new ResizeObserver(() => render()).observe(area);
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
  // Each date sits under the middle of its own day, where that day's bar is.
  for (let t = day.getTime() / 1000 + DAY / 2; t > since; t -= every * DAY) {
    if (t <= now || now - t > -DAY / 4) out.unshift([Math.min(t, now), 'middle']);
  }
  return out;
}

// The Dashboard borrows the data shaping above; only the Health page has the dial.
if (typeof document !== 'undefined' && document.getElementById('dial')) start();
