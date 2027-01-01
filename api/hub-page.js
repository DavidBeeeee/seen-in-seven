import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const config = { maxDuration: 15 };

// Only these public Tools guides are authorized for self-serve routing.
// Codes are deliberately public claim links, never webhook/admin credentials.
// content-toolkit has no OnlineCourseHost fallback and fails closed (404).
const FREE_GUIDES = {
  'ez-8-steps': ['STUDIO_EZ_8_STEPS_PUBLIC_CLAIM', 'ez8steps'],
  'six-fix': ['STUDIO_SIX_FIX_PUBLIC_CLAIM', '10'],
  'content-toolkit': ['STUDIO_CONTENT_TOOLKIT_PUBLIC_CLAIM', null],
};

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';

// The Momentum Hub member tool pages. Their real page (member markup, member JS,
// embedded copy) now lives under api/_hub, which Vercel bundles into this
// function but never serves as a static route, so /storysculpt.html no longer
// leaks either. WBR-385.
//
// Why a shell and not a plain server gate: a cold browser navigation to
// /storysculpt carries no Supabase token. The member session lives in
// localStorage, not a cookie, so the server cannot know the visitor at the
// moment it must return HTML. It therefore returns a neutral shell to everyone
// (no member markup, no member JS, no prompts) and hands the real <body> to the
// authenticated fragment request only after it checks the same eee entitlement
// the client gate checks. The client gate then runs a second time inside the
// injected body, exactly as before, so it stays as the second layer the order
// asked to keep.
const TOOLS = new Set(['storysculpt', 'navigator', 'vault', 'eee', 'certainty']);

// Each page opens on its own app key, or the Momentum Hub bundle; the Hub
// workspace opens for anyone with any Hub app (WBR-442, per-app access).
export const ACCESS_KEY = { storysculpt: 'storysculpt', navigator: 'navigator', vault: 'vault', certainty: 'certainty', eee: 'hub' };

function bearer(req) {
  const value = String(req.headers.authorization || '');
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}

function readTool(tool) {
  return readFileSync(join(process.cwd(), 'api', '_hub', tool + '.html'), 'utf8');
}

function splitDoc(html) {
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return { head: head ? head[1] : '', body: body ? body[1] : '' };
}

// Server-side entitlement check, the same target_app_key the member app uses.
// The token must resolve to a real user AND that user must hold eee access.
async function hasToolAccess(token, appKey) {
  if (!token) return false;
  const userRes = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }
  });
  if (!userRes.ok) return false;
  if (appKey === 'vault') {
    const vaultRes = await fetch(SUPABASE_URL + '/rest/v1/rpc/has_vault_access', {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (vaultRes.ok && (await vaultRes.json().catch(() => false)) === true) return true;
  }
  const accRes = await fetch(SUPABASE_URL + '/rest/v1/rpc/has_studio_app_access', {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_app_key: appKey })
  });
  return accRes.ok && (await accRes.json().catch(() => false)) === true;
}

// The neutral shell. It reuses the tool's own <head> so fonts, CSS, the theme
// bootstrap, Supabase, and Lucide are all present and the gate looks native.
// The body carries no member markup: only a boot gate and a loader that pulls
// the real body once entitlement is proven server-side.
function shellHtml(head, tool) {
  return `<!DOCTYPE html>
<html lang="en">
<head>${head}</head>
<body>
  <main class="eee-gate" id="hub-boot-gate"><section class="eee-gate-box"><span class="studio-mark">MH</span><h1 id="hub-boot-title">Checking your membership.</h1><p id="hub-boot-copy">Your Studio access will be ready in a moment.</p><a class="primary-button" id="hub-boot-button" href="/"><span>Return to Studio</span></a></section></main>
  <script>
  (function () {
    var SB_URL = ${JSON.stringify(SUPABASE_URL)};
    var SB_KEY = ${JSON.stringify(SUPABASE_ANON_KEY)};
    var TOOL = ${JSON.stringify(tool)};
    var ACCESS = ${JSON.stringify(ACCESS_KEY[tool])};
    function gate(kind) {
      var t = document.getElementById('hub-boot-title');
      var c = document.getElementById('hub-boot-copy');
      var b = document.getElementById('hub-boot-button');
      if (kind === 'sign-in') {
        // Return here after sign-in (WBR-445): a gifted book link must land in
        // the book, not on Studio home. Studio only honours local paths.
        var back = window.location.pathname + window.location.search;
        if (TOOL === 'vault' && /[?&]claim=/.test(window.location.search)) {
          if (t) t.textContent = 'Your book is ready.';
          if (c) c.textContent = 'Enter your email on the next page and we will send you a link that opens it. New here? That works too.';
        } else if (TOOL === 'vault') {
          if (t) t.textContent = 'Sign in to open your Solution Vault.';
          if (c) c.textContent = 'Use the email address your book or membership was sent to.';
        } else {
          if (t) t.textContent = 'Sign in to enter the Momentum Hub.';
          if (c) c.textContent = 'Use the Studio email connected to your membership.';
        }
        if (b) { b.href = '/?next=' + encodeURIComponent(back); var s = b.querySelector('span'); if (s) s.textContent = TOOL === 'vault' && /[?&]claim=/.test(window.location.search) ? 'Get my book' : 'Go to Studio sign in'; }
      } else if (kind === 'claim') {
        if (t) t.textContent = 'This gift link is no longer active.';
        if (c) c.textContent = 'Ask David for the current link. Anything already on your shelf is still there.';
        if (b) { b.href = '/'; var s4 = b.querySelector('span'); if (s4) s4.textContent = 'Return to My Studio'; }
      } else if (TOOL === 'vault' && /[?&]book=/.test(window.location.search)) {
        // WBR-519: an unknown or ungranted book link gets a way back, not a
        // dead end: Return to My Studio plus Back to Book Shelf.
        if (t) t.textContent = 'This book is not in this account\u2019s library.';
        if (c) c.textContent = 'The link may be mistyped, or the book was sent to a different email address. If so, sign out and sign in with that one.';
        if (b) { b.href = '/'; var s3 = b.querySelector('span'); if (s3) s3.textContent = 'Return to My Studio'; }
        if (b && !document.getElementById('hub-boot-shelf')) {
          var shelf = document.createElement('a');
          shelf.className = 'secondary-button';
          shelf.id = 'hub-boot-shelf';
          shelf.href = '/vault';
          shelf.style.marginLeft = '10px';
          var shelfLabel = document.createElement('span');
          shelfLabel.textContent = 'Back to Book Shelf';
          shelf.appendChild(shelfLabel);
          b.parentNode.insertBefore(shelf, b.nextSibling);
        }
      } else {
        if (t) t.textContent = 'This app is not included in your Studio access.';
        if (c) c.textContent = 'Your other Studio access remains unchanged.';
        if (b) { b.href = '/'; var s2 = b.querySelector('span'); if (s2) s2.textContent = 'Return to My Studio'; }
      }
      if (window.lucide) window.lucide.createIcons();
    }
    async function runScripts(root) {
      var scripts = Array.prototype.slice.call(root.querySelectorAll('script'));
      for (var i = 0; i < scripts.length; i++) {
        var old = scripts[i];
        var s = document.createElement('script');
        for (var j = 0; j < old.attributes.length; j++) s.setAttribute(old.attributes[j].name, old.attributes[j].value);
        if (old.src) {
          await new Promise(function (resolve) { s.onload = resolve; s.onerror = resolve; old.parentNode.replaceChild(s, old); });
        } else {
          s.textContent = old.textContent;
          old.parentNode.replaceChild(s, old);
        }
      }
    }
    async function boot() {
      try {
        if (!window.supabase) { gate('access'); return; }
        var sb = window.supabase.createClient(SB_URL, SB_KEY);
        var session = (await sb.auth.getSession()).data.session;
        if (!session) { gate('sign-in'); return; }
        // A gift claim link (/vault?claim=<code>) adds its book before the
        // access check, so a first-time reader is let in by the book itself.
        var claimProblem = null;
        var claimCode = TOOL === 'vault' ? new URLSearchParams(window.location.search).get('claim') : null;
        if (claimCode) {
          try {
            var claimed = await sb.rpc('claim_solution_vault_book', { p_code: claimCode });
            if (claimed && !claimed.error && claimed.data && claimed.data.ok) {
              window.history.replaceState({}, '', '/vault?book=' + encodeURIComponent(claimed.data.slug));
            } else {
              claimProblem = (claimed && claimed.data && claimed.data.error) || 'error';
            }
          } catch (e) { claimProblem = 'error'; }
          if (claimProblem) {
            window.history.replaceState({}, '', '/vault');
            try { sessionStorage.setItem('vault_claim_problem', claimProblem); } catch (e) {}
          }
        }
        var access = false;
        if (TOOL === 'vault') {
          try {
            var vCheck = await sb.rpc('has_vault_access');
            if (vCheck && !vCheck.error && vCheck.data === true) access = true;
          } catch (e) {}
        }
        if (!access) {
          var aCheck = await sb.rpc('has_studio_app_access', { target_app_key: ACCESS });
          if (aCheck && !aCheck.error && aCheck.data === true) access = true;
        }
        if (!access) { gate(claimProblem ? 'claim' : 'access'); return; }
        var res = await fetch('/api/hub-page?tool=' + encodeURIComponent(TOOL) + '&fragment=1', {
          headers: { Authorization: 'Bearer ' + session.access_token }
        });
        if (!res.ok) { gate('access'); return; }
        var body = await res.text();
        // Swap the whole document body for the real page, then re-run its
        // scripts in order and replay the load lifecycle the page expects
        // (storysculpt runs its init inline; navigator waits on window.onload).
        document.body.innerHTML = body;
        await runScripts(document.body);
        try { document.dispatchEvent(new Event('DOMContentLoaded')); } catch (e) {}
        try { window.dispatchEvent(new Event('load')); } catch (e) {}
      } catch (error) {
        gate('access');
      }
    }
    boot();
  })();
  </script>
</body>
</html>`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  // Also used to stop the raw StorySculpt knowledge from being downloaded
  // directly. The server still reads those files over the filesystem; this only
  // blocks the public HTTP route. WBR-385.
  if (String((req.query && req.query.deny) || '') === '1') {
    res.status(403).send('Not available.');
    return;
  }

  const tool = String((req.query && req.query.tool) || '').toLowerCase();
  if (tool === 'free-guide') {
    const guide = req.query.guide;
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).send('Method not allowed.');
    }
    if (typeof guide !== 'string' || !Object.hasOwn(FREE_GUIDES, guide)) {
      return res.status(404).send('Guide not found.');
    }
    const [key, legacy] = FREE_GUIDES[guide];
    const code = process.env[key];
    if (!legacy && !(typeof code === 'string' && /^[a-f0-9]{18,64}$/.test(code))) {
      return res.status(404).send('Guide not found.');
    }
    const location = typeof code === 'string' && /^[a-f0-9]{18,64}$/.test(code)
      ? '/vault?claim=' + code
      : 'https://coloradomastermind.onlinecoursehost.com/courses/' + legacy + '?couponCode=MASTERMIND';
    res.setHeader('Location', location);
    return res.status(302).send('');
  }
  if (!TOOLS.has(tool)) {
    res.status(404).send('Not found.');
    return;
  }

  let doc;
  try {
    doc = splitDoc(readTool(tool));
  } catch (error) {
    res.status(500).send('This page is temporarily unavailable.');
    return;
  }

  const isFragment = String((req.query && req.query.fragment) || '') === '1';
  if (isFragment) {
    const ok = await hasToolAccess(bearer(req), ACCESS_KEY[tool]);
    if (!ok) {
      res.status(403).json({ error: 'This app is not included in your Studio access.' });
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(doc.body);
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(shellHtml(doc.head, tool));
}
