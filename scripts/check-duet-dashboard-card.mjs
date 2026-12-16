#!/usr/bin/env node
/**
 * WBR-529: Claude Duet's section on /dashboard.
 *
 * Hidden until there is a delivery, then plain and readable. This loads the
 * real dashboard.html, css and js in a headless browser against a fixed API
 * answer, at phone and desktop widths and under both colour preferences, and
 * fails on an empty card, sideways overflow, or any console or page error.
 * Set DUET_SHOTS=<directory> to keep screenshots.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const fallbackModules = '/private/tmp/certainty-walk-deps/node_modules';
const modules = process.env.WALK_NODE_MODULES
  || (existsSync(join(root, 'node_modules', 'playwright-core')) ? join(root, 'node_modules') : fallbackModules);
const { chromium } = createRequire(join(modules, 'noop.js'))('playwright-core');

function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const expected = chromium.executablePath();
  if (existsSync(expected)) return expected;
  const cache = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  for (const dir of existsSync(cache) ? readdirSync(cache).filter(name => /^chromium-\d+$/.test(name)).sort().reverse() : []) {
    const mac = join(cache, dir, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
    if (existsSync(mac)) return mac;
  }
  return expected;
}

const ORIGIN = 'http://dashboard.duet.test';
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.mjs': 'application/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
// Stands in for the sign-in library: one signed-in session, no network.
const SUPABASE_STUB = `window.supabase = { createClient: () => ({ auth: {
  getSession: async () => ({ data: { session: { access_token: 'fixture', user: { id: 'fixture-user', email: 'fixture@example.test' } } } }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) } }) };`;

// The shape WorkerBee's validateDuetSlot accepts, with one long unbroken word
// and an awkward link so a narrow screen is really tested.
const duet = {
  updatedAt: '2026-12-16T14:00:00.000Z',
  now: 'The welcome page for the January workshop',
  ready: [
    { title: 'Workshop welcome page', description: 'The first page a new guest sees after booking.', url: 'https://example.com/preview/welcome?from=dashboard', review: { 375: { pass: true }, 1440: { pass: true } } },
    { title: 'Replay page ' + 'Extraordinarily'.repeat(5), description: 'Where guests watch the recording afterward.', url: 'https://example.com/preview/' + 'replay-'.repeat(30), review: { 375: { pass: false, gap: 'The play button sits below the fold' }, 1440: { pass: true } } },
  ],
  waitingOn: { who: 'David', what: 'the workshop photo he wants at the top' },
  lastDelivery: '2026-12-16T13:30:00.000Z',
};
const copy = patch => ({ ...structuredClone(duet), ...patch });
const slot = { status: 'completed', updatedAt: '2026-12-16T12:27:00.000Z', summary: 'The plan is ready.', completed: [], unknowns: [], next: [] };
const report = (date, extra = {}) => ({
  id: `report-${date}`, kind: 'summary', status: 'active', title: `WorkerBee report · ${date}`, body: '', updated_at: `${date}T13:00:00.000Z`,
  metadata: { source: 'daily-report', report_date: date, lane_slots_version: 2, paused_lanes: ['kimi', 'kiminight'], morning: slot, late_morning: slot, afternoon: slot, moltbook: slot, evening: slot, agnight: slot, ...extra },
});
const payload = updates => ({ sections: [], tasks: [], updates, journal: [], clients: [], events: [], products: [], changes: [], readState: null, generatedAt: '2026-12-16T14:05:00.000Z' });

const browser = await chromium.launch({ headless: true, executablePath: chromiumPath() });

async function open(updates, { width = 375, height = 812, colorScheme = 'dark' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme, timezoneId: 'America/New_York', locale: 'en-US' });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(`page error: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const js = body => route.fulfill({ contentType: 'application/javascript', body });
    if (url.href.includes('supabase-js')) return js(SUPABASE_STUB);
    if (url.href.includes('lucide')) return js('window.lucide = { createIcons() {} };');
    if (url.origin !== ORIGIN) return route.fulfill({ status: 204, body: '' });
    if (url.pathname.startsWith('/api/')) {
      const main = url.pathname === '/api/workerbee' && !url.search && route.request().method() === 'GET';
      return route.fulfill({ json: main ? payload(updates) : { result: {}, readings: [] } });
    }
    const file = normalize(join(root, url.pathname === '/dashboard' ? 'dashboard.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: MIME[extname(file)] || 'application/octet-stream', body: readFileSync(file) });
  });
  await page.goto(`${ORIGIN}/dashboard`);
  await page.waitForSelector('#daily-report .daily-report-day');
  return { page, problems, close: () => context.close() };
}

const today = '2026-12-16', yesterday = '2026-12-15';
const views = [{ width: 375, height: 812 }, { width: 1440, height: 900 }]
  .flatMap(size => ['dark', 'light'].map(colorScheme => ({ ...size, colorScheme })));
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

try {
  // Nothing to show: no section, no heading, no leftover words.
  const hidden = {
    'no duet on either report': [report(today), report(yesterday)],
    'duet is null': [report(today, { duet: null }), report(yesterday)],
    'duet cleared today while yesterday still has one': [report(today, { duet: null }), report(yesterday, { duet })],
    'nothing delivered yet': [report(today, { duet: copy({ ready: [], lastDelivery: null }) })],
  };
  for (const [name, updates] of Object.entries(hidden)) {
    for (const view of name === 'no duet on either report' ? views : views.slice(0, 1)) {
      const { page, problems, close } = await open(updates, view);
      assert.equal(await page.locator('[class*="duet"]').count(), 0, `${name}: nothing is drawn`);
      assert.ok(!/duet/i.test(await page.locator('#dashboard-app').innerText()), `${name}: no Duet words on the page`);
      assert.ok(await overflow(page) <= 0, `${name}: no sideways scroll at ${view.width}`);
      assert.deepEqual(problems, [], `${name}: clean console at ${view.width}`);
      await close();
    }
  }

  for (const view of views) {
    const label = `${view.width}x${view.height} ${view.colorScheme}`;
    // Today's report wins even though yesterday's older copy is published too.
    const { page, problems, close } = await open([report(yesterday, { duet: copy({ updatedAt: '2026-12-15T14:00:00.000Z', now: 'Older work' }) }), report(today, { duet })], view);
    const card = page.locator('.duet-report');
    assert.equal(await card.count(), 1, `${label}: one section, not one per day`);
    assert.ok(await card.isVisible(), `${label}: visible`);
    assert.equal(await page.locator('#daily-report > :first-child').getAttribute('class'), 'duet-report', `${label}: sits above the lane cards`);
    assert.equal(await page.locator('#daily-report .daily-report-day').count(), 2, `${label}: both days still render`);
    const text = (await card.innerText()).replace(/\s+/g, ' ');
    for (const words of ['Claude Duet', `Working on now: ${duet.now}`, 'Waiting on David: the workshop photo he wants at the top', 'Phone gap: The play button sits below the fold', 'Last delivery: Dec 16, 2026, 8:30 AM']) {
      assert.ok(text.includes(words), `${label}: shows "${words}" in ${text}`);
    }
    assert.ok(!text.includes('Older work'), `${label}: the older copy is not shown`);
    assert.deepEqual(await card.locator('.duet-verdict').allInnerTexts(), ['Phone 375 passes', 'Desktop 1440 passes', 'Phone 375 has a gap', 'Desktop 1440 passes'], `${label}: width badges`);
    const links = await card.locator('a').evaluateAll(nodes => nodes.map(a => ({ href: a.href, target: a.target, rel: a.rel, height: a.getBoundingClientRect().height })));
    assert.deepEqual(links.map(link => link.href), duet.ready.map(item => item.url), `${label}: exact preview links`);
    for (const link of links) {
      assert.deepEqual([link.target, link.rel], ['_blank', 'noopener noreferrer'], `${label}: opens safely in a new tab`);
      assert.ok(link.height >= 44, `${label}: link is a full touch target`);
    }
    assert.ok(await overflow(page) <= 0, `${label}: no sideways scroll`);
    const spills = await card.evaluate(node => [node, ...node.querySelectorAll('*')].filter(part => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== 'inline').map(part => part.className || part.tagName));
    assert.deepEqual(spills, [], `${label}: nothing spills out of its box`);
    assert.deepEqual(problems, [], `${label}: clean console`);
    if (process.env.DUET_SHOTS) await card.screenshot({ path: join(process.env.DUET_SHOTS, `duet-${view.width}-${view.colorScheme}.png`) });
    await close();
  }

  {
    const { page, problems, close } = await open([report(today), report(yesterday, { duet })]);
    assert.equal(await page.locator('.duet-report').count(), 1, 'a report published without the key keeps the last known section');
    assert.deepEqual(problems, []);
    await close();
  }
  {
    const { page, close } = await open([report(today, { duet: copy({ waitingOn: null, ready: [] }) })]);
    assert.equal(await page.locator('.duet-waiting, .duet-previews, .duet-report h4').count(), 0, 'no empty waiting or preview blocks');
    assert.equal(await page.locator('.duet-last').count(), 1);
    await close();
  }
  {
    // Published data is validated upstream, but a bad record must stay harmless.
    const bad = copy({ now: '<img src=x onerror=alert(1)>', ready: [
      { title: 'Script link', description: 'x', url: 'javascript:alert(1)', review: {} },
      { title: 'Signed link', description: 'x', url: 'https://user:pass@example.com/', review: { 375: { pass: 'true' } } }] });
    const { page, problems, close } = await open([report(today, { duet: bad })]);
    assert.equal(await page.locator('.duet-report a, .duet-report img').count(), 0, 'unsafe links and markup stay plain text');
    assert.deepEqual(await page.locator('.duet-verdict').allInnerTexts(), ['Phone 375 not checked', 'Desktop 1440 not checked', 'Phone 375 not checked', 'Desktop 1440 not checked'], 'a missing review never reads as a pass');
    assert.deepEqual(problems, []);
    await close();
  }
  console.log('Duet dashboard card: hidden until a delivery exists, and readable at 375x812 and 1440x900 in dark and light.');
} finally {
  await browser.close();
}
