import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import handler from '../api/hub-page.js';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const html = fs.readFileSync('tools.html', 'utf8');
const rewrites = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).rewrites;
assert.ok(rewrites.some(r => r.source === '/free-guides/:guide' &&
  r.destination === '/api/hub-page?tool=free-guide&guide=:guide'));
async function request(query, method = 'GET') {
  const result = { headers: {} };
  const res = {
    setHeader(key, value) { result.headers[key] = value; },
    status(code) { result.status = code; return this; },
    send(body) { result.body = body; },
    json(body) { result.body = body; },
  };
  await handler({ method, headers: {}, query }, res);
  return result;
}

const cases = [
  ['ez-8-steps', 'STUDIO_EZ_8_STEPS_PUBLIC_CLAIM', 'a'.repeat(24), 'ez8steps'],
  ['six-fix', 'STUDIO_SIX_FIX_PUBLIC_CLAIM', 'b'.repeat(24), '10'],
];
for (const [slug, key, code, legacy] of cases) {
  const entry = { tool: 'free-guide', guide: slug };
  assert.equal(html.split('href="/free-guides/' + slug + '"').length, 3);
  delete process.env[key];
  assert.equal((await request(entry)).headers.Location,
    'https://coloradomastermind.onlinecoursehost.com/courses/' + legacy + '?couponCode=MASTERMIND');
  process.env[key] = code;
  const redirect = await request(entry);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers['Cache-Control'], 'no-store');
  assert.equal(redirect.headers.Location, '/vault?claim=' + code);
  const shell = await request({ tool: 'vault' });
  assert.equal(shell.status, 200);
  assert.doesNotMatch(shell.body, /id="vi-page"/);
  const script = shell.body.match(/<script>\s*(\(function \(\) \{[\s\S]*?)<\/script>\s*<\/body>/)[1];
  const elements = {};
  const calls = [];
  const span = {};
  const browser = {
    location: { pathname: '/vault', search: '?claim=' + code },
    history: { replaceState(_state, _title, url) { calls.push(url); } },
    supabase: { createClient() { return {
      auth: { async getSession() { return { data: { session: browser.session } }; } },
      async rpc(name, args) {
        calls.push(name);
        if (name === 'claim_solution_vault_book') {
          assert.equal(args.p_code, code);
          return { data: { ok: true, slug } };
        }
        assert.equal(name, 'has_vault_access');
        return { data: true };
      },
    }; } },
  };
  const ctx = {
    window: browser, URLSearchParams, encodeURIComponent,
    document: { getElementById(id) { return elements[id] ||= { querySelector: () => span }; } },
    async fetch(url, options) {
      assert.equal(url, '/api/hub-page?tool=vault&fragment=1');
      assert.equal(options.headers.Authorization, 'Bearer fixture-user-session');
      calls.push('authorized-fragment');
      // No mounted fragment needed for this fixture.
      return { ok: false };
    },
  };
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements['hub-boot-title'].textContent, /Your book is ready/);
  assert.equal(elements['hub-boot-button'].href, '/?next=' + encodeURIComponent(redirect.headers.Location));
  assert.deepEqual(calls, [], 'No signed-out claim or fragment call');
  browser.session = { access_token: 'fixture-user-session' };
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['claim_solution_vault_book', '/vault?book=' + slug, 'has_vault_access', 'authorized-fragment']);
}
// WBR-504: content-toolkit has no OnlineCourseHost fallback and fails closed (404).
{
  const slug = 'content-toolkit';
  const key = 'STUDIO_CONTENT_TOOLKIT_PUBLIC_CLAIM';
  const code = 'c'.repeat(32);
  const entry = { tool: 'free-guide', guide: slug };
  delete process.env[key];
  for (const method of ['GET', 'HEAD']) {
    const missing = await request(entry, method);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.Location, undefined);
  }
  for (const bad of ['not-hex!', 'abc', 'f'.repeat(17), 'f'.repeat(65)]) {
    process.env[key] = bad;
    const malformed = await request(entry);
    assert.equal(malformed.status, 404);
    assert.equal(malformed.headers.Location, undefined);
  }
  process.env[key] = code;
  for (const method of ['GET', 'HEAD']) {
    const ok = await request(entry, method);
    assert.equal(ok.status, 302);
    assert.equal(ok.headers['Cache-Control'], 'no-store');
    assert.equal(ok.headers.Location, '/vault?claim=' + code);
  }
  assert.equal((await request(entry, 'POST')).status, 405);
  const shell = await request({ tool: 'vault' });
  assert.equal(shell.status, 200);
  const script = shell.body.match(/<script>\s*(\(function \(\) \{[\s\S]*?)<\/script>\s*<\/body>/)[1];
  const elements = {};
  const calls = [];
  const span = {};
  const browser = {
    location: { pathname: '/vault', search: '?claim=' + code },
    history: { replaceState(_state, _title, url) { calls.push(url); } },
    supabase: { createClient() { return {
      auth: { async getSession() { return { data: { session: browser.session } }; } },
      async rpc(name, args) {
        calls.push(name);
        if (name === 'claim_solution_vault_book') {
          assert.equal(args.p_code, code);
          return { data: { ok: true, slug } };
        }
        assert.equal(name, 'has_vault_access');
        return { data: true };
      },
    }; } },
  };
  const ctx = {
    window: browser, URLSearchParams, encodeURIComponent,
    document: { getElementById(id) { return elements[id] ||= { querySelector: () => span }; } },
    async fetch(url, options) {
      assert.equal(url, '/api/hub-page?tool=vault&fragment=1');
      assert.equal(options.headers.Authorization, 'Bearer fixture-user-session');
      calls.push('authorized-fragment');
      return { ok: false };
    },
  };
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements['hub-boot-title'].textContent, /Your book is ready/);
  assert.equal(elements['hub-boot-button'].href, '/?next=' + encodeURIComponent('/vault?claim=' + code));
  assert.deepEqual(calls, [], 'No signed-out claim or fragment call');
  browser.session = { access_token: 'fixture-user-session' };
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['claim_solution_vault_book', '/vault?book=' + slug, 'has_vault_access', 'authorized-fragment']);
  delete process.env[key];
}
for (const guide of ['5e-framework', 'mastermind-action-document', 'constructor', ['six-fix']]) {
  const result = await request({ tool: 'free-guide', guide });
  assert.equal(result.status, 404);
  assert.equal(result.headers.Location, undefined);
}
assert.equal((await request({ tool: 'free-guide', guide: 'six-fix' }, 'POST')).status, 405);
assert.equal((await request({ tool: 'vault', fragment: '1' })).status, 403);
console.log('PASS: both Tools cards, legacy fallback, allowlisted claim redirects, signed-out return path, signed-in RPC ordering and anonymous fragment refusal (fixture).');
// WBR-464: a free guide visitor may never have been here. They start on the
// email link, not a password form, and the account is created if it is new.
{
  const studio = fs.readFileSync('js/studio.js', 'utf8');
  const hub = fs.readFileSync('api/hub-page.js', 'utf8');
  assert.match(studio, /if \(claiming\) setAuthMode\('magic'\);\s*openAuthModal\(\);/);
  assert.match(studio, /shouldCreateUser: true/);
  assert.doesNotMatch(hub, /email you signed up with/);
  const block = studio.match(/const AUTH_MODES = \{[\s\S]*?\n\};/)[0] +
    studio.match(/function isClaimPath[\s\S]*?\n\}/)[0] + studio.match(/function authModeText[\s\S]*?\n\}/)[0];
  const title = (mode, next) => vm.runInNewContext(
    block + ';authModeText().title', { authMode: mode, pendingStudioNext: () => next });
  assert.equal(title('magic', '/vault?claim=' + 'a'.repeat(24)), 'Get your book.');
  assert.equal(title('magic', '/vault?book=six-fix'), 'Welcome back.');
  assert.equal(title('magic', null), 'Welcome back.');
  assert.equal(title('password', '/vault?claim=' + 'a'.repeat(24)), 'Welcome back.');
  console.log('PASS: free guide visitors start on the email link; every other sign-in reads as before.');
}
// WBR-464: the emailed link carries the page, so it still opens the book in a
// browser that never saw the guide page. Only local paths ever travel.
{
  const studio = fs.readFileSync('js/studio.js', 'utf8');
  const part = (re) => studio.match(re)[0];
  const block = part(/const STUDIO_NEXT_KEY = [\s\S]*?\nfunction followStudioNext/).replace(/function followStudioNext$/, '');
  const open = (href) => {
    const url = new URL(href);
    const store = {};
    const window = { location: { href, search: url.search, hash: url.hash, origin: url.origin, pathname: url.pathname },
      history: { replaceState(_s, _t, next) { window.cleaned = next; } } };
    const ctx = { window, URL, URLSearchParams, Date, JSON, encodeURIComponent,
      localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } };
    return { ...vm.runInNewContext(block + ';rememberStudioNext();({ back: emailReturnUrl(), next: pendingStudioNext(), expired: EMAIL_LINK_EXPIRED })', ctx), cleaned: window.cleaned };
  };
  const home = 'https://studio.coloradomastermind.com/';
  const claim = '/vault?claim=' + 'a'.repeat(24);
  const sent = open(home + '?next=' + encodeURIComponent(claim));
  assert.equal(sent.back, home + '?next=' + encodeURIComponent(claim));
  const elsewhere = open(sent.back + '#access_token=fixture&type=magiclink');
  assert.equal(elsewhere.next, claim, 'a browser with nothing saved still knows the book');
  assert.equal(elsewhere.cleaned, '/#access_token=fixture&type=magiclink', 'the sign-in hash survives the address cleanup');
  assert.equal(elsewhere.expired, false);
  assert.equal(open(sent.back + '#error=access_denied&error_code=otp_expired&sb=').expired, true);
  assert.equal(open(home).back, home);
  for (const bad of ['https://example.com/', '//example.com/x', 'javascript:alert(1)']) {
    assert.equal(open(home + '?next=' + encodeURIComponent(bad)).back, home);
  }
  assert.equal(studio.split('emailRedirectTo: emailReturnUrl()').length, 3);
  console.log('PASS: the emailed link carries the book to any browser; an expired link says so; outside addresses never travel.');
}
// WBR-464: sign-in email limits are shared by everyone. Say what happened and
// how long to wait, and never tell a first-time visitor they tried too often.
{
  const studio = fs.readFileSync('js/studio.js', 'utf8');
  const block = studio.match(/const mailLimit = [\s\S]*?We could not sign you in just now\. Please try again\.';/)[0];
  const say = (message) => vm.runInNewContext(
    '(() => { const raw = ' + JSON.stringify(message.toLowerCase()) + ';' + block + 'return message; })()', { authMode: 'magic' });
  assert.match(say('email rate limit exceeded'), /about an hour/);
  assert.match(say('For security purposes, you can only request this after 51 seconds.'), /We just sent an email/);
  assert.match(say('Request rate limit reached'), /too many attempts/);
  assert.match(say('Invalid login credentials'), /did not match/);
  assert.match(say('something else'), /could not sign you in/);
  console.log('PASS: a full email limit, a repeat request and too many attempts each say what really happened.');
}
