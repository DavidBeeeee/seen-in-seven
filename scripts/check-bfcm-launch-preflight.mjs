import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../api/hub-page.js';
import './check-tools-page.mjs';

const base = 'https://studio.coloradomastermind.com';
const guides = {
  'ez-8-steps': 'https://coloradomastermind.onlinecoursehost.com/courses/ez8steps?couponCode=MASTERMIND',
  'six-fix': 'https://coloradomastermind.onlinecoursehost.com/courses/10?couponCode=MASTERMIND',
};
function classify(slug, status, location) {
  assert.equal(status, 302, slug + ' did not redirect');
  if (location === guides[slug]) return 'OCH fallback, coupon redemption not verified';
  assert.ok(/^\/vault\?claim=[a-f0-9]{18,64}$/.test(location || ''), slug + ' unsafe or malformed redirect');
  return 'Studio claim route configured; member redemption still requires a separate test';
}

const names = ['STUDIO_EZ_8_STEPS_PUBLIC_CLAIM', 'STUDIO_SIX_FIX_PUBLIC_CLAIM'];
const before = names.map(name => process.env[name]);
try {
  for (const [index, slug] of Object.keys(guides).entries()) {
    const check = async () => {
      const headers = {};
      let status;
      await handler({ method: 'GET', query: { tool: 'free-guide', guide: slug } }, {
        setHeader(name, value) { headers[name] = value; },
        status(n) { status = n; return this; },
        send() {},
      });
      assert.equal(headers['Cache-Control'], 'no-store');
      return classify(slug, status, headers.Location);
    };
    delete process.env[names[index]];
    assert.match(await check(), /^OCH fallback/);
    process.env[names[index]] = 'invalid-fixture';
    assert.match(await check(), /^OCH fallback/);
    process.env[names[index]] = 'a'.repeat(24);
    assert.match(await check(), /^Studio claim route configured/);
  }
} finally {
  names.forEach((name, i) => { if (before[i] === undefined) delete process.env[name]; else process.env[name] = before[i]; });
}
const cover = readFileSync(new URL('../assets/covers/welcome-package-cover.png', import.meta.url));
assert.ok(cover.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
console.log('PASS: fixed guide aliases, no-store, unset/invalid/valid claim configuration fixtures, and local Welcome Package cover.');

if (process.argv.includes('--live')) {
  for (const slug of Object.keys(guides)) {
    const response = await fetch(base + '/free-guides/' + slug, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(12000) });
    console.log(slug + ': ' + classify(slug, response.status, response.headers.get('location')));
  }
  for (const path of ['/tools', '/vault', '/assets/covers/welcome-package-cover.png']) {
    const r = await fetch(base + path, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(12000) });
    assert.equal(r.status, 200, path + ' did not return 200');
    if (path.endsWith('.png')) assert.match(r.headers.get('content-type') || '', /^image\/png/);
    console.log(path + ': HTTP 200');
  }
}
