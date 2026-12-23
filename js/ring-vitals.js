import { readRingHistory, readRingVitals } from '/js/workerbee.js';
import { compareToday, duration, historyRows, rangeRows, sleepNights, sleepStretches, thin, windowTrend } from '/js/health-history.js';

/* David's ring vitals, under WorkerBee's own.

   On his Mac this talks to the ring app (~/Developer/smart-ring/app.py) over a
   local connection, once he has pressed Connect, because Chrome asks permission
   before a site may reach something on the same computer. Everywhere else, and
   whenever that connection is down, it shows the latest readings the Mac saved
   to his private WorkerBee record. */

const RING_URL = 'ws://127.0.0.1:8770/ws';
const LAUNCHER = 'davidring://open'; // installed by smart-ring/install-launcher.command
const CONSENT = 'workerbee_ring_connect';
const KINDS = {
  hr: { label: 'Heart', unit: 'bpm', rgb: [255, 92, 92] },
  spo2: { label: 'Oxygen', unit: '%', rgb: [84, 196, 255] },
  hrv: { label: 'HRV', unit: 'ms', rgb: [190, 146, 255] },
  stress: { label: 'Stress', unit: 'score', rgb: [96, 222, 178] },
  bp: { label: 'Pressure', unit: 'mmHg', rgb: [255, 180, 92] },
};
const $ = id => document.getElementById(id);
const panel = $('ring-vitals');

let socket = null;
let ring = null;
let wanted = false;
let kind = 'hr';
let retry = null;
let blocked = false;
let local = null;       // live state from this Mac
let saved = null;       // last state the Mac saved: { vitals, updated_at }
let pollTimer = null;
let refreshing = false;
let lastMeasure = 0;
let reached = false;      // the local connection has answered, one way or the other
let mayLaunch = false;    // a click on Connect is waiting to see if the ring app answers
let starting = 0;         // until when a launched ring app gets time to come up
let polled = false;       // so has the saved record
let month = [];           // the past 30 days of saved readings, oldest first
let lastNight = null;     // the latest night of sleep in that month (WBR-555)
let monthAt = 0;          // when they were last read
let monthSig = '';
const MONTH_FRESH = 900;  // seconds before looking again is worth the read
const STALE = 300;        // the Mac checks in at least every 2 minutes
const onMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;
const NAMES = { hr: 'heart rate', spo2: 'oxygen', hrv: 'HRV', stress: 'stress', bp: 'blood pressure' };

function consent(on) {
  try {
    if (on === undefined) return localStorage.getItem(CONSENT) === 'yes';
    if (on) localStorage.setItem(CONSENT, 'yes');
    else localStorage.removeItem(CONSENT);
  } catch (_) { /* private mode: ask again next time */ }
  return Boolean(on);
}

function connect() {
  clearTimeout(retry);
  if (!wanted || socket || !onMac) return;
  if (document.hidden) { retry = setTimeout(connect, 15000); return; }
  let ws;
  try {
    ws = new WebSocket(RING_URL);
  } catch (_) {
    reached = true;
    blocked = true; // Safari refuses local connections from a secure page
    render();
    return;
  }
  socket = ws;
  ws.onmessage = event => {
    try { local = JSON.parse(event.data); } catch (_) { return; }
    reached = true;
    mayLaunch = false;
    starting = 0;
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

function savedState() {
  const v = saved && saved.vitals;
  if (!v) return null;
  const m = v.measure;
  const fresh = m && Date.now() / 1000 - m.started < m.limit + 15;
  return { ...v, phase: 'saved', measure: fresh ? m : null, remote: null };
}

// Saved readings, only while the panel is being looked at and isn't live.
async function poll(now = false) {
  clearTimeout(pollTimer);
  if (!onScreen || document.hidden) return;
  if (!now && local) return;
  try { saved = await readRingVitals() || saved; } catch (_) { /* keep what we have */ }
  polled = true;
  render();
  clearTimeout(pollTimer);
  if (!local) pollTimer = setTimeout(poll, measuring() ? 5000 : 30000);
}

// The past month, for each measure's week and what is usual for him.
async function readMonth(now = false) {
  const at = Date.now() / 1000;
  if (now) monthAt = 0; // off screen, a refresh still counts the next time the panel is seen
  if (!onScreen || document.hidden || at - monthAt < MONTH_FRESH) return;
  monthAt = at;
  try {
    const raw = await readRingHistory();
    if (raw) { month = historyRows(raw); lastNight = sleepNights(sleepStretches(raw)).at(-1) || null; }
  } catch (_) { monthAt = 0; /* keep what we have */ }
  drawMonth();
}

const short = value => (Math.abs(value) >= 100 || Number.isInteger(value) ? String(Math.round(value)) : value.toFixed(1));

function drawMonth() {
  const now = Date.now() / 1000;
  const sig = `${month.length}|${month.length ? month[month.length - 1].t : 0}|${Math.floor(now / 60)}`;
  if (sig === monthSig) return;
  monthSig = sig;
  document.querySelectorAll('[data-ring]').forEach(button => {
    const key = button.dataset.ring;
    button.style.setProperty('--c', KINDS[key].rgb.join(' '));
    const week = windowTrend(month, key, 7, now);
    const line = button.querySelector('em');
    line.replaceChildren();
    if (week) {
      const average = document.createElement('b');
      average.textContent = short(Math.round(week.avg)) + (week.dia ? `/${Math.round(week.dia)}` : '');
      line.append('7-day average ', average, document.createElement('br'), `Low ${short(week.min)}, high ${short(week.max)}`);
    }
    spark(button.querySelector('svg'), rangeRows(month, 7, now).filter(row => row.kind === key), KINDS[key].rgb);
  });
  drawSleep(now);
  const rest = compareToday(month, 'hr', 'min', now);
  const summary = $('ring-summary');
  summary.hidden = rest.value === null;
  if (rest.value !== null) {
    const usual = { usual: ', in your usual range', above: ', higher than usual', below: ', lower than usual' }[rest.state] || '';
    setText(summary, `Lowest heart rate so far today: ${short(rest.value)} bpm${usual}${rest.low === null ? '' : ` (${rest.low === rest.high ? '' : short(rest.low) + ' to '}${short(rest.high)})`}.`);
  }
}

// One line for the latest night, under the heart rate line.
function drawSleep(now) {
  const summary = $('ring-summary');
  if (!summary) return;
  let line = $('ring-sleep');
  if (!line) {
    line = document.createElement('p');
    line.id = 'ring-sleep';
    line.className = 'ring-summary';
    summary.after(line);
  }
  const fresh = lastNight && now - lastNight.end < 36 * 3600;
  line.hidden = !fresh;
  if (!fresh) return;
  const share = lastNight.restorative === null ? '' : `, ${Math.round(lastNight.restorative * 100)}% deep or REM`;
  setText(line, `Last night: ${duration(lastNight.asleep)} asleep${share}.`);
}

// One line for the week, stretched from the first saved reading to the last.
function spark(graphic, rows, rgb) {
  graphic.replaceChildren();
  graphic.setAttribute('viewBox', '0 0 100 26');
  graphic.setAttribute('preserveAspectRatio', 'none');
  if (rows.length < 2) return;
  const since = rows[0].t, span = Math.max(1, rows[rows.length - 1].t - since);
  const points = thin(rows, since, span, 40);
  const values = points.map(row => row.value);
  const low = Math.min(...values), room = Math.max(1, Math.max(...values) - low);
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  line.setAttribute('points', points.map(row => `${(((row.t - since) / span) * 100).toFixed(1)},${(24 - ((row.value - low) / room) * 22).toFixed(1)}`).join(' '));
  for (const [name, value] of [['fill', 'none'], ['stroke', `rgb(${rgb.join(' ')})`], ['stroke-width', '1.6'], ['stroke-linejoin', 'round'], ['stroke-linecap', 'round'], ['vector-effect', 'non-scaling-stroke']]) line.setAttribute(name, value);
  graphic.append(line);
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  render();
  if (onMac && wanted) {
    if (socket && socket.readyState === 1) send({ do: 'refresh' });
    else {
      const old = socket;
      socket = null;
      if (old) old.close();
      connect();
    }
  }
  await Promise.all([poll(true), readMonth(true), new Promise(done => setTimeout(done, 1500))]);
  refreshing = false;
  render();
}

function send(message) {
  if (socket && socket.readyState === 1) socket.send(JSON.stringify(message));
}

function reading(record) {
  if (!record || record.value == null) return '–';
  if (record.dia) return `${record.value}/${record.dia}`;
  return Number.isInteger(record.value) ? String(record.value) : record.value.toFixed(1);
}

function age(seconds) {
  const past = Date.now() / 1000 - seconds;
  if (past < 60) return 'just now';
  if (past < 3600) return `${Math.floor(past / 60)} min ago`;
  const date = new Date(seconds * 1000);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function measuring() {
  return Boolean(ring && ring.measure && ring.measure.status === 'running');
}

// The one light to trust: green only when readings are really flowing.
function link() {
  if (local) return local.phase === 'connected' ? 'active' : 'off';
  if (onMac && wanted && !blocked) return reached && !refreshing ? 'off' : 'checking';
  if (!saved) return polled ? 'off' : 'checking';
  const current = Date.now() / 1000 - Date.parse(saved.updated_at) / 1000 < STALE;
  return current && saved.vitals && saved.vitals.connected ? 'active' : 'off';
}

function render() {
  ring = local || savedState();
  const linked = Boolean(ring);
  const live = linked && ring.phase === 'connected';
  const busy = measuring();
  // Follow a measurement wherever it was started.
  if (busy && ring.measure.started !== lastMeasure) {
    lastMeasure = ring.measure.started;
    kind = ring.measure.kind;
  }
  panel.classList.toggle('is-busy', busy);
  panel.classList.toggle('is-saved', linked && !local);
  panel.classList.toggle('is-off', !linked);
  panel.style.setProperty('--ring', KINDS[kind].rgb.join(' '));

  const light = link();
  $('ring-light').dataset.light = light;
  setText($('ring-light-text'), { active: 'Active', off: 'Disconnected', checking: 'Checking' }[light]);

  const cell = $('ring-battery');
  const power = linked ? ring.battery : null;
  cell.hidden = power == null;
  if (power != null) {
    cell.dataset.level = ring.charging ? 'charging' : power <= 10 ? 'low' : power <= 30 ? 'fair' : 'good';
    cell.classList.toggle('is-old', light !== 'active');
    cell.querySelector('em').style.width = `${Math.max(6, Math.min(100, power))}%`;
    setText(cell.querySelector('b'), `${power}%${ring.charging ? ' charging' : ''}`);
    cell.title = light === 'active' ? 'Ring battery' : 'Ring battery when last connected';
    cell.setAttribute('aria-label', `${cell.title}: ${cell.textContent}`);
  }

  let status = onMac ? 'Connect to the ring app on this Mac' : 'No readings saved yet';
  if (refreshing) status = 'Refreshing';
  else if (busy) {
    const seconds = Math.max(0, Math.round(Date.now() / 1000 - ring.measure.started));
    status = `Measuring ${NAMES[ring.measure.kind]}, ${seconds} sec`;
  } else if (local && ring.error) status = ring.error;
  else if (live) status = 'Live';
  else if (local) status = ring.phase === 'released' ? 'Ring disconnected' : 'Looking for your ring';
  else if (onMac && wanted && light === 'off') status = Date.now() < starting ? 'Opening the ring app' : 'The ring app is closed. Press Connect to open it';
  else if (linked) {
    const at = Date.parse(saved.updated_at) / 1000;
    status = Date.now() / 1000 - at > STALE ? `Your Mac last checked in ${age(at)}`
      : ring.connected ? `From your Mac, ${age(at)}` : `Ring not connected, checked ${age(at)}`;
  } else if (blocked) status = 'This browser blocks the connection. Use Chrome on your Mac';
  else if (wanted) status = 'Allow the connection in Chrome, and open the ring app';
  setText($('ring-status'), status);

  const toggle = $('ring-connect');
  setText(toggle, local && local.phase !== 'released' ? 'Turn off' : 'Connect');
  toggle.hidden = blocked || !onMac;
  const again = $('ring-refresh');
  again.disabled = refreshing;

  document.querySelectorAll('[data-ring]').forEach(button => {
    const key = button.dataset.ring;
    const last = linked ? ring.latest[key] : null;
    const active = busy && ring.measure.kind === key;
    button.setAttribute('aria-pressed', String(kind === key));
    button.disabled = !linked;
    button.classList.toggle('measuring', active);
    setText(button.querySelector('strong'), active && ring.measure.value != null ? reading(ring.measure) : reading(last));
    setText(button.querySelector('small'), active ? 'measuring' : last ? age(last.t) : KINDS[key].unit);
  });

  const current = linked && busy && ring.measure.kind === kind ? ring.measure : linked ? ring.latest[kind] : null;
  setText($('ring-value'), reading(current));
  setText($('ring-unit'), KINDS[kind].unit);

  const go = $('ring-measure');
  setText(go, busy ? 'Stop' : 'Measure');
  go.disabled = !live;
  const remote = $('ring-remote');
  const remoteOn = linked && ring.remote && ring.remote.on;
  setText(remote, remoteOn ? 'Flick scroll on' : 'Flick scroll off');
  remote.setAttribute('aria-pressed', String(Boolean(remoteOn)));
  remote.disabled = !live;

  let note = '';
  if (remoteOn && !ring.remote.allowed) note = 'Allow Terminal under Privacy & Security, Accessibility';
  else if (busy) note = 'Hold still';
  else if (linked && ring.measure && ring.measure.status === 'failed' && ring.measure.kind === kind) note = 'No reading. Tighten the ring and try again';
  else if (linked && ring.steps != null) note = `${ring.steps.toLocaleString()} steps, ${(ring.distance / 1609.34).toFixed(2)} miles`;
  setText($('ring-note'), note);
  wake();
}

/* The small ring: a titanium band with light inside that beats with a live reading. */
const canvas = $('ring-dial');
const ctx = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let colour = [...KINDS.hr.rgb];
let beat = 0;
let before = 0;
let onScreen = false;
let frameId = 0;

function wake() {
  if (!frameId && onScreen) frameId = requestAnimationFrame(draw);
}

function draw(ms) {
  frameId = 0;
  const size = canvas.clientWidth;
  if (!size) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixels = Math.round(size * dpr);
  if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const still = calm.matches;
  const t = still ? 0 : ms / 1000;
  const step = Math.min((ms - before) / 1000, 0.1);
  before = ms;
  const c = size / 2;
  const r = size * 0.4;
  const busy = measuring();
  const live = ring && ring.phase === 'connected';
  colour = colour.map((n, i) => (still ? KINDS[kind].rgb[i] : n + (KINDS[kind].rgb[i] - n) * 0.08));
  const tint = alpha => `rgba(${colour.map(Math.round).join(',')},${alpha})`;
  const bpm = busy && ring.measure.kind === 'hr' && ring.measure.value;
  beat = (beat + step * (bpm ? bpm / 60 : 0.22)) % 1;
  const pulse = still ? 0.4 : bpm ? Math.exp(-beat * 5) : 0.35 + 0.25 * Math.sin(beat * Math.PI * 2);
  const lit = busy ? 1 : live ? 0.6 : 0.16;

  const glow = ctx.createRadialGradient(c, c, r * 0.5, c, c, size / 2);
  glow.addColorStop(0, tint(0));
  glow.addColorStop(0.6, tint(0.3 * lit * (0.5 + pulse)));
  glow.addColorStop(1, tint(0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const metal = ctx.createConicGradient(-0.9, c, c);
  [[0, '#8b8f8f'], [0.1, '#f1f5f5'], [0.2, '#566060'], [0.36, '#273030'], [0.5, '#687272'],
    [0.6, '#cbd2d2'], [0.7, '#465050'], [0.86, '#1f2828'], [1, '#8b8f8f']].forEach(([at, hex]) => metal.addColorStop(at, hex));
  ctx.lineWidth = size * 0.06;
  ctx.strokeStyle = metal;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalCompositeOperation = 'lighter';
  for (let n = 0; n < 4; n += 1) {
    ctx.beginPath();
    for (let i = 0; i <= 90; i += 1) {
      const a = (i / 90) * Math.PI * 2;
      const wave = Math.sin(a * 3 + t * (0.5 + n * 0.1) + n) * Math.sin(a * 2 - t * 0.4 + n);
      const radius = r - size * 0.06 + wave * size * (0.008 + 0.02 * pulse * lit);
      ctx[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * radius, c + Math.sin(a) * radius);
    }
    ctx.strokeStyle = tint(0.1 + 0.4 * lit);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  if (busy) {
    const done = Math.min((Date.now() / 1000 - ring.measure.started) / ring.measure.limit, 1);
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = tint(1);
    ctx.beginPath();
    ctx.arc(c, c, r + size * 0.065, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2);
    ctx.stroke();
  }
  if (onScreen && (!still || busy)) frameId = requestAnimationFrame(draw);
}

if (panel) {
  const history = document.createElement('a');
  history.href = '/health';
  history.className = 'ring-link';
  history.textContent = 'View health history';
  panel.querySelector('.ring-top').append(history);
  $('ring-connect').addEventListener('click', () => {
    if (local && local.phase === 'released') { send({ do: 'connect' }); return; }
    if (local) { turnOff(); return; }
    wanted = true;
    mayLaunch = true;
    consent(true);
    connect();
    render();
  });
  $('ring-refresh').addEventListener('click', refresh);
  document.addEventListener('workerbee:refresh', refresh); // the Dashboard's own Refresh button
  document.querySelectorAll('[data-ring]').forEach(button => button.addEventListener('click', () => {
    kind = button.dataset.ring;
    render();
  }));
  $('ring-measure').addEventListener('click', () => send(measuring() ? { do: 'stop' } : { do: 'measure', kind }));
  $('ring-remote').addEventListener('click', () => send({ do: 'remote', on: !(ring && ring.remote && ring.remote.on) }));

  // The panel can only come on screen after David's sign-in reveals the dashboard.
  new IntersectionObserver(entries => {
    onScreen = entries[entries.length - 1].isIntersecting;
    if (!onScreen) return;
    if (!wanted && consent()) wanted = true;
    connect();
    render();
    poll();
    readMonth();
  }).observe(panel);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { connect(); poll(); readMonth(); } });
  setInterval(() => { if (onScreen && measuring()) render(); }, 1000);
  setInterval(() => { if (onScreen) render(); }, 30000);
}
