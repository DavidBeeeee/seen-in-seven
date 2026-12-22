// WBR-541. The Dashboard's own Refresh button. This drives the real
// refreshDashboard from js/workerbee.js (sliced out, because that file boots
// Supabase on import) and checks the button, the ring panel's signal, and that
// a failed refresh leaves the page alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const source = read('js/workerbee.js'), html = read('dashboard.html'), css = read('css/workerbee.css'), ring = read('js/ring-vitals.js');
const start = source.indexOf('async function refreshDashboard(button) {');
const body = source.slice(start, source.indexOf('\nfunction metricSnapshots', start));

function setup(replace) {
  const seen = { toasts: [], events: [], reads: [], icons: 0 };
  const refresh = new Function('replaceFromServer', 'showToast', 'icons', 'document', body + '\nreturn refreshDashboard;')(
    options => { seen.reads.push(options); return replace(); },
    (message, error = false) => seen.toasts.push([message, error]),
    () => { seen.icons++; },
    { dispatchEvent: event => seen.events.push(event.type) });
  return { seen, refresh, button: { disabled: false, textContent: 'Refresh' } };
}

test('the button sits in the page intro, above every panel, and is a full touch target', () => {
  assert.equal(html.split('id="refresh-dashboard"').length, 2);
  assert.ok(html.indexOf('id="refresh-dashboard"') > html.indexOf('class="page-intro"'));
  assert.ok(html.indexOf('id="refresh-dashboard"') < html.indexOf('class="dashboard-grid"'));
  assert.match(css, /#refresh-dashboard \{[^}]*min-height: 44px/);
  assert.match(source, /el\('refresh-dashboard'\);\s+refreshButton\?\.addEventListener\('click', \(\) => refreshDashboard\(refreshButton\)\)/);
});

test('one press reads everything fresh, wakes the ring panel, and ignores a second press', async () => {
  let finish;
  const { seen, refresh, button } = setup(() => new Promise(done => { finish = done; }));
  const first = refresh(button);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, 'Refreshing…');
  await refresh(button);
  assert.equal(seen.reads.length, 1);
  assert.equal(seen.reads[0].fresh, true);
  assert.ok(seen.reads[0].signal instanceof AbortSignal);
  finish();
  await first;
  assert.deepEqual(seen.events, ['workerbee:refresh']);
  assert.deepEqual(seen.toasts, [['Dashboard refreshed.', false]]);
  assert.deepEqual([button.disabled, button.textContent, seen.icons], [false, 'Refresh', 1]);
  assert.match(ring, /addEventListener\('workerbee:refresh', refresh\)/);
});

test('a failed refresh says so, keeps the page, and can be tried again', async () => {
  const { seen, refresh, button } = setup(async () => { throw new Error('offline'); });
  await refresh(button);
  assert.equal(seen.toasts.length, 1);
  assert.equal(seen.toasts[0][1], true);
  assert.match(seen.toasts[0][0], /still here/);
  assert.equal(seen.icons, 0);
  assert.deepEqual([button.disabled, button.textContent], [false, 'Refresh']);
});

// WBR-556. The Employee Dashboard link sits right after Todo on the four private pages.
const privatePages = ['dashboard', 'todo', 'analytics', 'momentum300'];

for (const page of privatePages) {
  test(`${page}.html links to the Employee Dashboard straight after Todo`, () => {
    const markup = read(`${page}.html`);
    const nav = markup.match(/<nav aria-label="WorkerBee pages">([\s\S]*?)<\/nav>/)[1];
    const links = [...nav.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(link => [link[1], link[2]]);
    assert.deepEqual(links, [
      ['/dashboard', 'Dashboard'],
      ['/todo', 'Todo'],
      ['/employee-dashboard', 'Employee Dashboard'],
      ['/analytics', 'Analytics'],
      ['/momentum300', 'Momentum 300'],
    ]);
    assert.equal(nav.match(/<a class="active" href="([^"]+)"/)[1], `/${page}`);
    // Todo keeps its earlier key, which its own test pins, and adds this one after it.
    const version = page === 'todo' ? 'v=todo-mockup-strip-1&amp;h=header-fit-2' : 'v=header-fit-2';
    assert.ok(markup.includes(`href="/css/workerbee.css?${version}"`));
  });
}

test('the Employee Dashboard page itself still carries no link to the private pages', () => {
  assert.doesNotMatch(read('cmo.html'), /href="\/(?:dashboard|todo|analytics|momentum300)(?:\.html)?(?:[/?#][^"]*)?"/);
});

test('five links wrap instead of running off the side, and leave the Employee Dashboard header alone', () => {
  assert.match(css, /body:not\(\[data-workerbee-surface="cmo"\]\) \.wb-header nav \{ flex-wrap: wrap; \}/);
  assert.match(css, /body:not\(\[data-workerbee-surface="cmo"\]\) \.wb-header nav a \{ white-space: nowrap; \}/);
});
