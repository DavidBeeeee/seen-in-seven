/* David's ring vitals, under WorkerBee's own.

   Reads the ring app running on this Mac (~/Developer/smart-ring/app.py) over a
   local connection. Nothing here is sent to or stored by Studio. It only connects
   once David is signed in and has pressed Connect on this browser, because Chrome
   asks permission before a site may reach something on the same computer. */

const RING_URL = 'ws://127.0.0.1:8770/ws';
const CONSENT = 'workerbee_ring_connect';
const KINDS = {
  hr: { label: 'Heart', unit: 'bpm', rgb: [255, 92, 92] },
  spo2: { label: 'Oxygen', unit: '%', rgb: [84, 196, 255] },
  hrv: { label: 'HRV', unit: 'ms', rgb: [190, 146, 255] },
  stress: { label: 'Stress', unit: 'score', rgb: [96, 222, 178] },
  bp: { label: 'Pressure', unit: 'stored', rgb: [255, 180, 92] },
};
const $ = id => document.getElementById(id);
const panel = $('ring-vitals');

let socket = null;
let ring = null;
let wanted = false;
let kind = 'hr';
let retry = null;
let blocked = false;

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
  if (!wanted || socket) return;
  if (document.hidden) { retry = setTimeout(connect, 15000); return; }
  let ws;
  try {
    ws = new WebSocket(RING_URL);
  } catch (_) {
    blocked = true; // Safari refuses local connections from a secure page
    render();
    return;
  }
  socket = ws;
  ws.onmessage = event => {
    try { ring = JSON.parse(event.data); } catch (_) { return; }
    render();
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    ring = null;
    render();
    if (wanted) retry = setTimeout(connect, 15000);
  };
}

function turnOff() {
  wanted = false;
  consent(false);
  clearTimeout(retry);
  const ws = socket;
  socket = null;
  ring = null;
  if (ws) ws.close();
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

function render() {
  const linked = Boolean(ring);
  const live = linked && ring.phase === 'connected';
  const busy = measuring();
  panel.classList.toggle('is-off', !linked);
  panel.style.setProperty('--ring', KINDS[kind].rgb.join(' '));

  let status = 'Connect to the ring app on this Mac';
  if (blocked) status = 'This browser blocks the connection. Use Chrome on your Mac';
  else if (linked && ring.error) status = ring.error;
  else if (live) status = ring.battery == null ? 'Connected' : `Connected, battery ${ring.battery}%${ring.charging ? ', charging' : ''}`;
  else if (linked) status = ring.phase === 'released' ? 'Ring disconnected' : 'Looking for your ring';
  else if (wanted) status = 'Open the ring app on this Mac';
  setText($('ring-status'), status);

  const link = $('ring-connect');
  setText(link, wanted ? 'Turn off' : 'Connect');
  link.hidden = blocked;

  document.querySelectorAll('[data-ring]').forEach(button => {
    const key = button.dataset.ring;
    const last = linked ? ring.latest[key] : null;
    const active = busy && ring.measure.kind === key;
    button.setAttribute('aria-pressed', String(kind === key));
    button.disabled = !linked;
    setText(button.querySelector('strong'), active ? reading(ring.measure) : reading(last));
    setText(button.querySelector('small'), active ? 'measuring' : last ? age(last.t) : KINDS[key].unit);
  });

  const current = linked && busy && ring.measure.kind === kind ? ring.measure : linked ? ring.latest[kind] : null;
  setText($('ring-value'), reading(current));
  setText($('ring-unit'), KINDS[kind].unit);

  const go = $('ring-measure');
  setText(go, busy ? 'Stop' : kind === 'bp' ? 'Read' : 'Measure');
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
  $('ring-connect').addEventListener('click', () => {
    if (wanted) { turnOff(); return; }
    wanted = true;
    consent(true);
    connect();
    render();
  });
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
  }).observe(panel);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
  setInterval(() => { if (onScreen && ring) render(); }, 30000);
}
