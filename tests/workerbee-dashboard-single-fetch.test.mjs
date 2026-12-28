// WBR-444, 2026-12-27. dashboard.html loads /js/workerbee.js?v=... and
// js/ring-vitals.js imports /js/workerbee.js, so the browser evaluates the
// module twice. This loads it under two URLs the same way and counts what the
// initial boot asks the server for.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// A DOM that tolerates anything the Dashboard does to it.
function tolerant() {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, key) {
      if (key === Symbol.toPrimitive) return () => '';
      if (key === 'then') return undefined;
      if (key === 'dataset') return { workerbeeSurface: 'dashboard' };
      if (key === 'children' || key === 'childNodes') return [];
      if (key === 'length') return 0;
      return tolerant();
    },
    set() { return true; },
    apply() { return tolerant(); },
    construct() { return tolerant(); },
  });
}

function stage() {
  // Copy js/ into a temp tree so the module's absolute '/js/...' imports resolve.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-single-fetch-'));
  const js = path.join(dir, 'js');
  fs.mkdirSync(js);
  const rewrite = (source) => source.replace(/from '\/js\//g, `from '${pathToFileURL(js).href}/`);
  for (const name of fs.readdirSync(path.join(repo, 'js'))) {
    if (!/\.(m?js)$/.test(name)) continue;
    fs.writeFileSync(path.join(js, name), rewrite(fs.readFileSync(path.join(repo, 'js', name), 'utf8')));
  }
  return { dir, js };
}

test('the Dashboard boots once and asks for ?view=dashboard exactly once when loaded under two URLs', async () => {
  const { dir, js } = stage();
  const calls = [];
  const authListeners = [];
  const user = { id: 'david' };
  const session = { access_token: 'token', user };
  const saved = {};
  for (const key of ['document', 'window', 'supabase', 'fetch', 'lucide', 'localStorage', '__workerbeeStudio']) saved[key] = globalThis[key];
  try {
    globalThis.document = Object.assign(tolerant(), {
      body: { dataset: { workerbeeSurface: 'dashboard' } },
      getElementById: () => tolerant(),
      querySelector: () => tolerant(),
      querySelectorAll: () => [],
      createElement: () => tolerant(),
      addEventListener() {},
      hidden: false,
    });
    globalThis.window = Object.assign(tolerant(), { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { search: '', hash: '' } });
    globalThis.lucide = { createIcons() {} };
    globalThis.supabase = {
      createClient: () => ({
        auth: {
          onAuthStateChange(listener) { authListeners.push(listener); return { data: { subscription: { unsubscribe() {} } } }; },
          getSession: async () => ({ data: { session } }),
        },
      }),
    };
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url: String(url), auth: options.headers?.Authorization });
      const body = String(url).includes('view=ring') ? { readings: [] } : { sections: [], tasks: [], updates: [], journal: [], clients: [], events: [], products: [] };
      return { ok: true, json: async () => body };
    };

    const href = pathToFileURL(path.join(js, 'workerbee.js')).href;
    const first = await import(`${href}?v=notification-dots-2&r=mockup-strip-1`);
    const second = await import(href);
    // Supabase reports INITIAL_SESSION to every listener; let those timers run.
    for (const listener of authListeners) listener('INITIAL_SESSION', session);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const dashboard = calls.filter((call) => call.url === '/api/workerbee?view=dashboard');
    assert.equal(dashboard.length, 1, `expected one dashboard read, saw ${dashboard.length}`);
    assert.equal(first.primaryInstance, true);
    assert.equal(second.primaryInstance, false);
    assert.equal(authListeners.length, 1, 'only the booting instance listens for sign-in changes');

    // The ring panel imports the second instance; its reads still carry the session.
    await second.readRingVitals();
    const ring = calls.filter((call) => call.url === '/api/workerbee?view=ring');
    assert.equal(ring.length, 1);
    assert.equal(ring[0].auth, 'Bearer token');
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
