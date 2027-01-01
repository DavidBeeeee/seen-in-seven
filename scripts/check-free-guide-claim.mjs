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
