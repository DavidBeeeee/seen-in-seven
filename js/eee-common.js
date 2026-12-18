const EEE_SUPABASE_URL = 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const EEE_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';
const eeeSb = supabase.createClient(EEE_SUPABASE_URL, EEE_SUPABASE_KEY, window.StudioEgress ? StudioEgress.clientOptions() : undefined);

function eeeElement(id) {
  return document.getElementById(id);
}

function eeeRefreshIcons() {
  if (window.lucide) window.lucide.createIcons({ attrs: { 'stroke-width': 1.8 } });
}

function eeeSetTheme(theme) {
  const light = theme === 'light';
  document.documentElement.classList.toggle('studio-light', light);
  try { localStorage.setItem('sis_theme_v1', light ? 'light' : 'dark'); } catch (error) {}
}

async function eeeProfileFor(session) {
  const { data, error } = await eeeSb.from('users').select('*').eq('auth_id', session.user.id).maybeSingle();
  if (error) throw error;
  return data;
}

// Each Hub page opens on its own app key, or the Momentum Hub bundle; the Hub
// workspace opens for anyone with any Hub app. WBR-442, per-app access.
const EEE_PAGE_ACCESS = { storysculpt: 'storysculpt', navigator: 'navigator', vault: 'vault', certainty: 'certainty', eee: 'hub' };
const EEE_APP_PATHS = { '/storysculpt': 'storysculpt', '/navigator': 'navigator', '/vault': 'vault', '/certainty': 'certainty', '/boardroom': 'boardroom' };

function eeePageAccessKey() {
  const page = String(window.location.pathname || '').split('/').filter(Boolean)[0] || 'eee';
  return EEE_PAGE_ACCESS[page] || 'hub';
}

async function eeeHasAccess() {
  if (eeePageAccessKey() === 'vault') {
    try {
      const { data: vaultAllowed, error: vaultError } = await eeeSb.rpc('has_vault_access');
      if (!vaultError && vaultAllowed === true) return true;
    } catch (error) {}
  }
  const { data, error } = await eeeSb.rpc('has_studio_app_access', { target_app_key: eeePageAccessKey() });
  if (error) throw error;
  return data === true;
}

// Show only the Hub apps this person has: links and tool cards for the others
// are hidden, so a StorySculpt-only member sees StorySculpt, not four locks.
async function eeeApplyAppAccess() {
  let apps;
  try {
    const { data, error } = await eeeSb.rpc('my_hub_apps');
    if (error || !Array.isArray(data)) return;
    apps = new Set(data);
  } catch (error) {
    return;
  }
  document.querySelectorAll('a[href]').forEach(link => {
    const app = EEE_APP_PATHS[link.getAttribute('href')];
    if (!app || apps.has(app)) return;
    const holder = link.closest('.eee-tool') || link.closest('.nav-item') || link;
    holder.hidden = true;
    holder.setAttribute('data-app-not-included', app);
  });
}

function eeeShowGate(kind) {
  // A page may name itself on its gate (Certainty, WBR-458).
  if (typeof window.EEEStudioGate === 'function' && window.EEEStudioGate(kind) === true) return;
  const gate = eeeElement('eee-access-gate');
  const app = eeeElement('eee-app');
  if (app) app.hidden = true;
  if (!gate) return;
  gate.hidden = false;
  const title = eeeElement('eee-gate-title');
  const copy = eeeElement('eee-gate-copy');
  const button = eeeElement('eee-gate-button');
  if (kind === 'sign-in') {
    title.textContent = 'Sign in to enter EEE.';
    copy.textContent = 'Use the Studio email connected to your membership.';
    button.textContent = 'Go to Studio sign in';
    button.href = '/?access=eee';
  } else {
    title.textContent = 'This app is not included in your Studio access.';
    copy.textContent = 'Your other Studio access remains unchanged.';
    button.textContent = 'Return to My Studio';
    button.href = '/';
  }
  eeeRefreshIcons();
}

async function eeeInitialize(onReady) {
  const { data } = await eeeSb.auth.getSession();
  const session = data && data.session;
  if (!session) {
    eeeShowGate('sign-in');
    return;
  }

  const [profile, allowed] = await Promise.all([eeeProfileFor(session), eeeHasAccess()]);
  if (!profile || !allowed) {
    eeeShowGate('access');
    return;
  }

  const gate = eeeElement('eee-access-gate');
  const app = eeeElement('eee-app');
  if (gate) gate.hidden = true;
  if (app) app.hidden = false;
  const email = eeeElement('eee-account-email');
  const avatar = eeeElement('eee-account-avatar');
  const menuEmail = eeeElement('eee-menu-email') || eeeElement('menu-email');
  if (email) email.textContent = session.user.email || '';
  if (menuEmail) menuEmail.textContent = session.user.email || '';
  if (avatar) avatar.textContent = String(profile.name || session.user.email || 'E').charAt(0).toUpperCase();
  await eeeApplyAppAccess();
  if (typeof onReady === 'function') await onReady({ session, profile, sb: eeeSb });
  eeeRefreshIcons();
}

document.addEventListener('click', event => {
  const themeButton = event.target.closest('[data-eee-theme]');
  if (themeButton) eeeSetTheme(document.documentElement.classList.contains('studio-light') ? 'dark' : 'light');
  const signOut = event.target.closest('[data-eee-sign-out]');
  if (signOut) eeeSb.auth.signOut().then(() => { window.location.href = '/'; });

  const accountBtn = event.target.closest('#account-button, #eee-account-button, .account-button, .eee-account');
  const accountMenu = eeeElement('account-menu') || eeeElement('eee-account-menu');
  if (accountBtn && accountMenu) {
    accountMenu.hidden = !accountMenu.hidden;
    accountBtn.setAttribute('aria-expanded', !accountMenu.hidden);
    return;
  }
  if (accountMenu && !event.target.closest('#account-menu, #eee-account-menu')) {
    accountMenu.hidden = true;
    const btn = eeeElement('account-button') || eeeElement('eee-account-button') || document.querySelector('.account-button, .eee-account');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
});

eeeSb.auth.onAuthStateChange((event, session) => {
  if (event !== 'SIGNED_OUT' || session) return;
  setTimeout(() => eeeShowGate('sign-in'), 0);
});

// A current access token for each API call (2026-10-12). The tools used to keep
// the token from page load, and Supabase tokens expire after about an hour, so
// a member who left StorySculpt, Navigator or Certainty open got "Please sign
// in again" on their next step. getSession() refreshes an expired token.
async function eeeAccessToken(fallback) {
  try {
    const { data } = await eeeSb.auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (token) return token;
  } catch (error) {
    // Fall back to the token the page started with.
  }
  return fallback || '';
}

window.EEEStudio = { initialize: eeeInitialize, refreshIcons: eeeRefreshIcons, supabase: eeeSb, accessToken: eeeAccessToken, showGate: eeeShowGate };
