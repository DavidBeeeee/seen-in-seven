// ── VOICE-TO-TEXT SYSTEM ───────────────────────────────
// Uses the browser's native Web Speech API.
// Wraps every eligible text input/textarea with a mic button.
// Skips: email inputs, hidden inputs, checkboxes, admin fields.
// Uses MutationObserver so dynamically rendered prompt textareas
// (added by renderVideoPrompts) get mic buttons automatically.

(function initVoiceToText() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return; // browser doesn't support — hide everything, nothing breaks

  function isEligible(el) {
    if (!el || el.dataset.voiceAttached) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
      const t = (el.type || 'text').toLowerCase();
      // Skip email, password, hidden, checkbox, number, tel
      return t === 'text' || t === '' || t === 'search';
    }
    return false;
  }

  function shouldSkip(el) {
    // Skip email-related inputs and admin page inputs
    const id = el.id || '';
    const cls = el.className || '';
    const skip = ['email', 'auth-email', 'gate-email', 'settings-email', 'admin'];
    if (skip.some(s => id.toLowerCase().includes(s) || cls.toLowerCase().includes(s))) return true;
    if (el.type === 'email') return true;
    if (el.autocomplete === 'email') return true;
    return false;
  }

  function attachMic(el) {
    if (!isEligible(el) || shouldSkip(el)) return;
    el.dataset.voiceAttached = '1';

    const isTextarea = el.tagName.toLowerCase() === 'textarea';

    // Wrap el in a relative-positioned container
    const parent = el.parentNode;
    if (!parent) return;

    const wrap = document.createElement('div');
    wrap.className = 'voice-input-wrap' + (isTextarea ? ' is-textarea' : '');

    parent.insertBefore(wrap, el);
    wrap.appendChild(el);

    // Mic button
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voice-btn';
    btn.title = 'Click to speak';
    btn.innerHTML = '🎤';
    btn.setAttribute('aria-label', 'Voice input');

    // Listening badge
    const badge = document.createElement('span');
    badge.className = 'voice-listening-badge';
    badge.innerHTML = '<strong>Listening</strong> &nbsp;<em>(tap to stop)</em>';
    badge.style.display = 'none';

    wrap.appendChild(badge);
    wrap.appendChild(btn);

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (active && active.btn === btn) {
        stopListening();
      } else {
        startListening(el, btn, badge);
      }
    });
  }

  // Each listening session owns its field, its button and the text that was
  // in the field when it started. Chrome keeps delivering the last words for a
  // moment after stop, so a session's late results still land after that
  // starting text, and a session's own end can never switch off a newer one
  // (David, 2026-10-17: start, stop, start again wiped what was there).
  let active = null;
  const latestSession = new WeakMap();

  function startListening(el, btn, badge) {
    if (active) finishSession(active);

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    const session = {
      recognition, el, btn, badge,
      base: el.value ? el.value.trimEnd() + ' ' : '',
      finalText: '',
      timer: null,
      live: true,
    };
    active = session;
    latestSession.set(el, session);

    btn.classList.add('listening');
    btn.innerHTML = '🟢';
    badge.style.display = 'block';

    recognition.onresult = (event) => {
      // A newer session on this field has taken over; this one is history.
      if (latestSession.get(el) !== session) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const text = event.results[i][0].transcript;
        if (event.results[i].isFinal) session.finalText += text + ' ';
        else interim = text;
      }
      el.value = session.base + session.finalText + interim;
      // Existing handlers (autosave, auto-grow, word count) run as if typed.
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (session.live) {
        clearTimeout(session.timer);
        session.timer = setTimeout(() => finishSession(session), 3000);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'permission-denied') {
        finishSession(session);
        btn.title = 'Microphone access denied';
        btn.innerHTML = '🚫';
        setTimeout(() => { if (!btn.classList.contains('listening')) { btn.innerHTML = '🎤'; btn.title = 'Click to speak'; } }, 3000);
        return;
      }
      finishSession(session);
    };

    recognition.onend = () => finishSession(session);

    try {
      recognition.start();
      session.timer = setTimeout(() => finishSession(session), 10000);
    } catch (_) {
      finishSession(session);
    }
  }

  // Stops one session. stop(), not abort(), so the words still being
  // recognised arrive and are kept.
  function finishSession(session) {
    if (!session || !session.live) return;
    session.live = false;
    clearTimeout(session.timer);
    try { session.recognition.stop(); } catch (_) {}
    session.btn.classList.remove('listening');
    session.btn.innerHTML = '🎤';
    session.badge.style.display = 'none';
    if (active === session) active = null;
  }

  function stopListening() {
    finishSession(active);
  }

  // Attach to all existing eligible inputs on load
  function attachAll() {
    document.querySelectorAll('textarea, input[type="text"], input:not([type])').forEach(attachMic);
  }

  // Watch for dynamically added inputs (renderVideoPrompts, etc)
  const observer = new MutationObserver((mutations) => {
    mutations.forEach(m => {
      m.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return; // element nodes only
        // Check the node itself
        if (node.matches && node.matches('textarea, input[type="text"], input:not([type])')) {
          attachMic(node);
        }
        // Check descendants
        node.querySelectorAll && node.querySelectorAll('textarea, input[type="text"], input:not([type])').forEach(attachMic);
      });
    });
  });

  // Start observing once DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      attachAll();
      observer.observe(document.body, { childList: true, subtree: true });
    });
  } else {
    attachAll();
    observer.observe(document.body, { childList: true, subtree: true });
  }
})();

// ── STATE ──────────────────────────────────────────────
const state = {
  posted:null, blocker:null, history:null, business:null,
  goal:null, minigoal:null, minigoalText:'', name:'',
  level:null, videos:{}, videoStatus:{}, videoAnswersByLevel:{}, journeyMaps:{1:[],2:[]},
  mvoQ2:null, mvoQ3:null, mvoQ4:null,
  topicFreewrite: '',
  l1Videos: null,
  l1VideoStatus: null,
  l2Videos: null,
  l2VideoStatus: null,
  videoPosted:{},   // { [videoIndex]: { posted:bool, url:string } } — points
  videoPostedByLevel:{1:{},2:{}},
  engage:{},        // { sponsor_vubli, sponsor_temu, graduation, call } — points
  phase2: {
    custom:{},
    contentMode:'simple',
    audienceContext:'',
    messageContext:'',
    knowledgeContext:'',
    firstScriptNotes:'',
    contentIntent:null,
    contentIntentTitle:'',
    commitmentPain:null,
    commitmentPainCustom:'',
    commitmentPainTitle:'',
    commitmentPainText:'',
    commitmentPainType:'',
    commitmentPains:[],
    commitmentDesire:null,
    commitmentDesireCustom:'',
    commitmentDesireTitle:'',
    commitmentDesireText:'',
    commitmentDesireType:'',
    commitmentDesires:[],
    commitmentReasons:[],
    commitmentDeclaration:'',
    missionStatement:'',
    missionGeneratedAt:'',
    mvoMode:'simple',
    storyDirection:'',
    storyDirections:[],
    postedSelections:[],
    blockers:[],
    storyDiscoveryMode:'',
    storyMapImportedAt:'',
    firstVideoNote:'',
    skippedJourneyParts:[],
    resume:null
  }
};

function normalizeJourneyLevel(level) {
  return Number(level) === 2 ? 2 : 1;
}

function ensureVideoPostedByLevel() {
  const current = state.videoPostedByLevel && typeof state.videoPostedByLevel === 'object'
    ? state.videoPostedByLevel
    : {};
  state.videoPostedByLevel = {
    1: Object.assign({}, current[1] || current['1'] || {}),
    2: Object.assign({}, current[2] || current['2'] || {})
  };
  return state.videoPostedByLevel;
}

function archiveActiveJourneyLevel(level = state.level) {
  const number = normalizeJourneyLevel(level);
  ensureVideoPostedByLevel()[number] = Object.assign({}, state.videoPosted || {});
  if (number === 1) {
    state.l1Videos = Object.assign({}, state.videos || {});
    state.l1VideoStatus = Object.assign({}, state.videoStatus || {});
  } else {
    state.l2Videos = Object.assign({}, state.videos || {});
    state.l2VideoStatus = Object.assign({}, state.videoStatus || {});
  }
}

function activateJourneyLevel(level) {
  const number = normalizeJourneyLevel(level);
  const archivedVideos = number === 1 ? state.l1Videos : state.l2Videos;
  const archivedStatus = number === 1 ? state.l1VideoStatus : state.l2VideoStatus;
  const preservedAnswers = state.videoAnswersByLevel[String(number)] || {};
  // Edited per-level source answers take precedence over an older script archive.
  state.videos = Object.assign({}, archivedVideos || {}, preservedAnswers);
  state.videoStatus = Object.assign({}, archivedStatus || {});
  state.videoPosted = Object.assign({}, ensureVideoPostedByLevel()[number] || {});
}

function migrateJourneyLevelState() {
  const activeLevel = normalizeJourneyLevel(state.level);
  ensureVideoPostedByLevel();
  const activeArchive = activeLevel === 1 ? state.l1Videos : state.l2Videos;
  if (!activeArchive || Object.keys(activeArchive).length === 0) {
    archiveActiveJourneyLevel(activeLevel);
  } else if (Object.keys(state.videoPostedByLevel[activeLevel] || {}).length === 0) {
    state.videoPostedByLevel[activeLevel] = Object.assign({}, state.videoPosted || {});
  }
}

function journeyHasScripts(videos) {
  return Object.keys(videos || {}).some(key => key.startsWith('script_v') && videos[key]);
}

function journeyFilmingComplete(status) {
  return Array.from({length:7}, (_, index) => status && status[index])
    .every(value => value === 'filmed' || value === 'skipped');
}

const ONBOARDING_ORDER = ['screen-0','screen-1','screen-3','screen-2a','screen-commit-desire','screen-6','screen-recap','screen-story-discovery','screen-journey-map','screen-mvo2','screen-script','plan-screen'];
let screenOrder = ['screen-0','screen-1'];
let currentIndex = 0;
let currentVideoIndex = 0;
let currentPreviewVideoNum = 1;
let transitioning = false;
let _dashboardShown = false; // prevents double showDashboard during auth race
let editingFromPlan = false;
let mvoQ2Skipped = false;
let maxProgressPct = 0;    // L1 blue bar — never decreases
let maxProgressL2Pct = 0;  // L2 green bar — never decreases
let journeyMapMode = 'onboarding';
let journeyMapLevel = 1;
let journeyMapReturnVideo = null;
let journeyOnboardingIndex = 0;

const SAVE_KEY = 'bwb_challenge_v1';
let authScreenMode = 'signin';

// ── ENGAGEMENT LINKS ──────────────────────────────────
// David Bee: paste the real URLs here when ready. While a URL is empty,
// its dashboard card stays hidden — nothing broken shows to users.
//
// MT-159, WBR-208. Both of these were empty from the day the cards were built,
// so both cards had never rendered to anybody. Half of it is answered now:
// David put the Midweek Momentum Meeting live on /777meeting on 2026-09-15 and
// it points here. Verified on 2026-09-16 as a live Calendly booking page,
// "15-60 Minute Strategy Session - David Bee", HTTP 200.
//
// `graduation` stays empty on purpose. No graduation URL exists yet, and the
// rule above is the right one: a card pointing at nothing is worse than no
// card. It fills in when there is a real page to fill it with, and not before.
const ENGAGE_LINKS = {
  graduation: '',   // Graduation Event page/replay URL
  schedule: 'https://calendly.com/davidbee/free'      // 1-1 call scheduling URL
};

// ── THEME ─────────────────────────────────────────────
const THEME_KEY = 'sis_theme_v1';
function applyTheme(theme) {
  const isLight = theme === 'light';
  document.body.classList.toggle('light-mode', isLight);
  const settingsToggle = document.getElementById('settings-theme-label');
  if (settingsToggle) settingsToggle.textContent = isLight ? 'Dark mode' : 'Light mode';
}
function toggleTheme() {
  const current = localStorage.getItem(THEME_KEY) || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch(e) {}
  applyTheme(next);
}
// Apply saved theme immediately on load
(function() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) applyTheme(saved);
  } catch(e) {}
})();

function getOnboardingOrder() {
  return [...ONBOARDING_ORDER];
}

function ensureFullOnboardingOrder() {
  screenOrder = getOnboardingOrder();
}

function resetPhase2() {
  state.phase2 = {
    custom:{},
    contentMode:'simple',
    audienceContext:'',
    messageContext:'',
    knowledgeContext:'',
    firstScriptNotes:'',
    contentIntent:null,
    contentIntentTitle:'',
    commitmentPain:null,
    commitmentPainCustom:'',
    commitmentPainTitle:'',
    commitmentPainText:'',
    commitmentPainType:'',
    commitmentPains:[],
    commitmentDesire:null,
    commitmentDesireCustom:'',
    commitmentDesireTitle:'',
    commitmentDesireText:'',
    commitmentDesireType:'',
    commitmentDesires:[],
    commitmentReasons:[],
    commitmentDeclaration:'',
    missionStatement:'',
    missionGeneratedAt:'',
    mvoMode:'simple',
    storyDirection:'',
    storyDirections:[],
    postedSelections:[],
    blockers:[],
    storyDiscoveryMode:'',
    storyMapImportedAt:'',
    firstVideoNote:'',
    skippedJourneyParts:[],
    resume:null
  };
  return state.phase2;
}

function ensurePhase2() {
  state.phase2 = Object.assign({
    custom:{},
    contentMode:'simple',
    audienceContext:'',
    messageContext:'',
    knowledgeContext:'',
    firstScriptNotes:'',
    contentIntent:null,
    contentIntentTitle:'',
    commitmentPain:null,
    commitmentPainCustom:'',
    commitmentPainTitle:'',
    commitmentPainText:'',
    commitmentPainType:'',
    commitmentPains:[],
    commitmentDesire:null,
    commitmentDesireCustom:'',
    commitmentDesireTitle:'',
    commitmentDesireText:'',
    commitmentDesireType:'',
    commitmentDesires:[],
    commitmentReasons:[],
    commitmentDeclaration:'',
    missionStatement:'',
    missionGeneratedAt:'',
    mvoMode:'simple',
    storyDirection:'',
    storyDirections:[],
    postedSelections:[],
    blockers:[],
    storyDiscoveryMode:'',
    storyMapImportedAt:'',
    firstVideoNote:''
  }, state.phase2 || {});
  state.phase2.custom = Object.assign({}, state.phase2.custom || {});
  state.phase2.commitmentReasons = Array.isArray(state.phase2.commitmentReasons) ? state.phase2.commitmentReasons : [];
  state.phase2.skippedJourneyParts = Array.isArray(state.phase2.skippedJourneyParts) ? state.phase2.skippedJourneyParts : [];
  state.phase2.storyDirections = Array.isArray(state.phase2.storyDirections)
    ? state.phase2.storyDirections.filter(Boolean)
    : [];
  if (!state.phase2.storyDirections.length && state.phase2.storyDirection) {
    state.phase2.storyDirections = [state.phase2.storyDirection];
  }
  state.phase2.postedSelections = Array.isArray(state.phase2.postedSelections)
    ? state.phase2.postedSelections.filter(Boolean)
    : [];
  if (!state.phase2.postedSelections.length && state.posted) {
    state.phase2.postedSelections = String(state.posted).split(',').map(v => v.trim()).filter(Boolean);
  }
  state.phase2.blockers = Array.isArray(state.phase2.blockers)
    ? state.phase2.blockers.filter(v => v && v !== 'custom')
    : [];
  if (!state.phase2.blockers.length && state.blocker && state.blocker !== 'custom') {
    state.phase2.blockers = String(state.blocker).split(',').map(v => v.trim()).filter(v => v && v !== 'custom');
  }
  state.phase2.commitmentPains = Array.isArray(state.phase2.commitmentPains)
    ? state.phase2.commitmentPains.filter(v => v && v !== 'custom')
    : [];
  if (!state.phase2.commitmentPains.length && state.phase2.commitmentPain && state.phase2.commitmentPain !== 'custom') {
    state.phase2.commitmentPains = String(state.phase2.commitmentPain).split(',').map(v => v.trim()).filter(v => v && v !== 'custom');
  }
  state.phase2.commitmentDesires = Array.isArray(state.phase2.commitmentDesires)
    ? state.phase2.commitmentDesires.filter(v => v && v !== 'custom')
    : [];
  if (!state.phase2.commitmentDesires.length && state.phase2.commitmentDesire && state.phase2.commitmentDesire !== 'custom') {
    state.phase2.commitmentDesires = String(state.phase2.commitmentDesire).split(',').map(v => v.trim()).filter(v => v && v !== 'custom');
  }
  // A map saved before journey-import-2 kept the ai mode, which reopens an empty
  // paste box over seven saved answers. Choosing AI again clears the timestamp.
  if (state.phase2.storyDiscoveryMode === 'ai' && state.phase2.storyMapImportedAt) state.phase2.storyDiscoveryMode = 'imported';
  return state.phase2;
}

function escapeHTML(value) {
  return String(value == null ? '' : value)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

let _sbTracked = false;
async function trackSession() {
  if (_sbTracked) return;
  _sbTracked = true;
  try {
    if (typeof recordPreauthEvent === 'function') await recordPreauthEvent('first_script_generated', {
      level: state.level || null,
      completed_videos: Object.keys(state.videoStatus || {}).length
    });
  } catch(e) {
    // Tracking failure is silent — never block the user
  }
}

// ── SCREEN NAVIGATION ─────────────────────────────────
let _screenAnimTimers = [];
let scriptEditSaveTimer = null;
let suppressResumeTracking = false;
// False until this page has its real place. A signed-in load saves during its database
// restore, and saving the default position then would overwrite the saved level and video.
let resumePositionApplied = false;

function updateAppBackButton(screenId) {
  const button = document.getElementById('app-back-button');
  if (!button) return;
  const hiddenScreens = ['screen-0', 'plan-screen', 'screen-script-loading'];
  button.classList.toggle('visible', !hiddenScreens.includes(screenId));
}

function rememberResumeState(screenId) {
  if (suppressResumeTracking || !screenId || screenId === 'screen-script-loading') return;
  resumePositionApplied = true;
  const p2 = ensurePhase2();
  p2.resume = {
    screenId,
    currentIndex,
    journeyPart: journeyOnboardingIndex,
    videoIndex: currentVideoIndex,
    journeyMode: journeyMapMode,
    journeyLevel: journeyMapLevel,
    updatedAt: new Date().toISOString()
  };
  saveProgress();
}

function appBack() {
  const active = document.querySelector('.screen.active');
  const id = active && active.id;
  if (id === 'screen-journey-map') return backFromJourneyMap();
  if (id === 'screen-video-intro') return backFromVideoIntro();
  if (id === 'screen-7') return goBackToPrompts();
  if (id === 'screen-script') return goBackToPrompts();
  goBack();
}

function showScreen(id, direction='forward') {
  const next = document.getElementById(id);
  if (!next) {
    console.warn('[SeenInSeven] showScreen: element not found:', id);
    return;
  }

  // Cancel cosmetic animation timers from any previous call
  _screenAnimTimers.forEach(t => clearTimeout(t));
  _screenAnimTimers = [];

  // SYNCHRONOUS screen swap — never deferred, so a rapid second call
  // can never leave us with no active screen (this was the blank-screen bug).
  document.querySelectorAll('.screen.active').forEach(s => {
    if (s !== next) s.classList.remove('active', 'anim-in', 'anim-out');
  });

  next.classList.remove('anim-out');
  next.classList.add('active', 'anim-in');

  // Only the cosmetic anim-in cleanup is deferred
  const t = setTimeout(() => { next.classList.remove('anim-in'); }, 350);
  _screenAnimTimers.push(t);

  updateProgress(id);
  updateAppBackButton(id);
  rememberResumeState(id);
  // Force scroll to top — setTimeout(0) ensures it fires after layout settles on iOS
  setTimeout(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, 0);
}

function goNext() {
  const cur = screenOrder[currentIndex];

  if (cur === 'screen-0') {
    // Expand to full order immediately — default to the new-user path, updated after screen-1.
    ensureFullOnboardingOrder();
    if (typeof logEvent === 'function') logEvent('onboarding_started', {source: 'start_button'});
  }

  if (cur === 'screen-1') {
    // User is going through fresh onboarding — clear any previously restored answers
    // so their new answers always win after the first routing question.
    ensureFullOnboardingOrder();
    state.blocker = null; state.history = null; state.goal = null;
    state.minigoal = null; state.minigoalText = ''; state.business = null;
    state.mvoQ2 = null; state.mvoQ3 = null; state.mvoQ4 = null;
    const signedIn = typeof getCurrentUser === 'function' && !!getCurrentUser();
    if (!signedIn) {
      state.videos = {};
      state.videoStatus = {};
      state.videoPosted = {};
      state.videoPostedByLevel = {1:{},2:{}};
      state.l1VideoStatus = null;
      state.l1Videos = null;
      state.l2VideoStatus = null;
      state.l2Videos = null;
    }
    // Returning members keep both levels' source maps when they re-run onboarding.
    if (!signedIn) state.journeyMaps = {1:[],2:[]};
    maxProgressPct = 0;
    maxProgressL2Pct = 0;
    const prevPhase2 = ensurePhase2();
    const storyDirection = prevPhase2.storyDirection;
    const storyDirections = prevPhase2.storyDirections.slice();
    const contentIntent = prevPhase2.contentIntent;
    const contentIntentTitle = prevPhase2.contentIntentTitle;
    resetPhase2();
    const freshPhase2 = ensurePhase2();
    freshPhase2.storyDirections = storyDirections;
    freshPhase2.storyDirection = storyDirection;
    freshPhase2.contentIntent = contentIntent;
    freshPhase2.contentIntentTitle = contentIntentTitle;
    state.level = storyDirections.includes('expertise') || storyDirection === 'expertise' ? 2 : 1;
  }

  currentIndex++;
  if (currentIndex >= screenOrder.length) currentIndex = screenOrder.length-1;
  let nextId = screenOrder[currentIndex];

  if (nextId === 'screen-journey-map') {
    journeyMapMode = 'onboarding';
    journeyMapLevel = Number(state.level || 1);
    journeyMapReturnVideo = null;
    journeyOnboardingIndex = 0;
    renderJourneyMap();
  }
  if (nextId === 'screen-1') renderStoryDirectionCards();
  else if (nextId === 'screen-3') renderPostedCards();
  else if (nextId === 'screen-2a') renderChoiceGrid(BLOCKER_OPTIONS, 'blocker', 'blocker-choice-grid');
  else if (nextId === 'screen-commit-desire') renderCommitmentCards('desire');
  else if (nextId === 'screen-6') renderCommitmentDeclaration();
  else if (nextId === 'screen-recap') {
    populateRecap();
    setTimeout(maybeShowSaveProgressOverlay, 450);
  }
  else if (nextId === 'screen-mvo2') renderVideoOneBridge();
  else if (nextId === 'screen-7') {
    currentVideoIndex = 0;
    buildVideoDots('video-dots');
    buildVideoDots('script-dots');
    buildVideoDots('vi-dots');
    renderVideoPrompts(0);
  }
  showScreen(nextId);
}

function goBack() {
  if (currentIndex > 0) {
    currentIndex--;
    const prevId = screenOrder[currentIndex];
    if (prevId === 'screen-journey-map') renderJourneyMap();
    else if (prevId === 'screen-1') renderStoryDirectionCards();
    else if (prevId === 'screen-3') renderPostedCards();
    else if (prevId === 'screen-2a') renderChoiceGrid(BLOCKER_OPTIONS, 'blocker', 'blocker-choice-grid');
    else if (prevId === 'screen-commit-desire') renderCommitmentCards('desire');
    else if (prevId === 'screen-6') renderCommitmentDeclaration();
    else if (prevId === 'screen-recap') populateRecap();
    else if (prevId === 'screen-mvo2') renderVideoOneBridge();
    showScreen(prevId, 'back');
  }
}


async function goToRecapWithNameCheck() {
  const nameInput = document.getElementById('user-name');
  if (!nameInput.value.trim()) {
    nameInput.style.borderColor = 'var(--teal)';
    nameInput.placeholder = "Just your first name... we use it in your scripts ✨";
    nameInput.focus();
    setTimeout(() => {
      nameInput.style.borderColor = '';
      nameInput.placeholder = "So we can personalize your scripts";
    }, 2500);
    return;
  }
  await goToRecap();
}

async function completeCommitmentAccount() {
  const nameInput = document.getElementById('user-name');
  const emailInput = document.getElementById('commit-email');
  const passwordInput = document.getElementById('commit-password');
  const message = document.getElementById('commit-account-message');
  const button = document.getElementById('commitment-submit-btn');
  const name = String(nameInput && nameInput.value || '').trim();
  if (!name) {
    if (nameInput) { nameInput.focus(); nameInput.placeholder = 'Your first name helps make this feel like yours.'; }
    return;
  }
  setUserName(name);
  const session = typeof getCurrentSession === 'function' ? await getCurrentSession() : null;
  if (session && session.user) {
    await goToRecap();
    return;
  }
  const email = String(emailInput && emailInput.value || '').trim().toLowerCase();
  const password = String(passwordInput && passwordInput.value || '');
  if (!email || !email.includes('@')) {
    if (emailInput) emailInput.focus();
    if (message) { message.textContent = 'Add the email you want to use when you come back.'; message.style.display = ''; }
    return;
  }
  if (password.length < 6) {
    if (passwordInput) passwordInput.focus();
    if (message) { message.textContent = 'Your password needs at least 6 characters.'; message.style.display = ''; }
    return;
  }
  if (button) { button.disabled = true; button.textContent = 'Setting Up Your Account...'; }
  if (message) message.style.display = 'none';
  try {
    const check = await _sb.rpc('check_email_exists', { lookup_email: email });
    if (check.data && (check.data.has_level || check.data.has_access)) {
      throw new Error('That email already has an account. Use Sign In at the top, then return here if you still want to redo your answers.');
    }
    const signup = await signUpWithPassword(email, password, 'onboarding_password');
    if (typeof logEvent === 'function') logEvent('password_signup_started', { source: 'commitment', email });
    if (signup && signup.session) {
      await new Promise(resolve => setTimeout(resolve, 0));
    } else if (message) {
      message.textContent = 'Your account is set up. Keep going now. We will remind you to confirm your email later so your work stays connected to this account.';
      message.style.display = '';
    }
    await goToRecap();
  } catch (error) {
    if (message) { message.textContent = error && error.message ? error.message : 'We could not create your account just now.'; message.style.display = ''; }
  } finally {
    if (button) { button.disabled = false; button.textContent = 'I’m Ready To Tell This Story'; }
  }
}

async function goToRecap() {
  // If the user went through onboarding fresh (not continuing),
  // clear any previously cached scripts so generation runs fresh
  const hasExistingScripts = Object.keys(state.videos || {}).some(k => k.startsWith('script_v'));
  if (hasExistingScripts) {
    Object.keys(state.videos).forEach(k => {
      if (k.startsWith('script_v') || k.startsWith('sections_v')) {
        delete state.videos[k];
      }
    });
    state.videoStatus = {};
    state.videoPosted = {};
    if (normalizeJourneyLevel(state.level) === 1) {
      state.l1VideoStatus = {};
      state.l1Videos = Object.assign({}, state.videoAnswersByLevel['1'] || {});
    } else {
      state.l2VideoStatus = {};
      state.l2Videos = Object.assign({}, state.videoAnswersByLevel['2'] || {});
    }
    ensureVideoPostedByLevel()[normalizeJourneyLevel(state.level)] = {};
  }
  renderCommitmentDeclaration();
  saveProgress();
  await generateMissionForRecap();
  if (typeof logEvent === 'function') {
    logEvent('onboarding_completed', {
      level: state.level || null,
      posted: state.posted || null
    });
  }
  populateRecap();
  goNext();
}

// ── AUTH FLOW ─────────────────────────────────────────
async function handleEmailSubmit() {
  const input   = document.getElementById('auth-email-input');
  const errEl   = document.getElementById('auth-email-error');
  const btn     = document.getElementById('auth-send-btn');
  const checkEl = document.getElementById('auth-checking');
  const email   = input ? input.value.trim() : '';

  if (!email || !email.includes('@') || !email.includes('.')) {
    if (errEl) { errEl.textContent = 'Please enter a valid email address.'; errEl.style.display = 'block'; }
    return;
  }

  if (btn) { btn.textContent = 'Checking...'; btn.disabled = true; }
  if (checkEl) checkEl.style.display = 'block';
  if (errEl) errEl.style.display = 'none';
  if (typeof logEvent === 'function') logEvent('email_submitted', {source: 'screen-email', email: email, mode: authScreenMode});

  try {
    // Check if this email already has an account with data
    // Uses a SECURITY DEFINER RPC to bypass RLS (user isn't authenticated yet)
    const { data: emailCheck } = await _sb
      .rpc('check_email_exists', { lookup_email: email });

    if (emailCheck && (emailCheck.has_level || emailCheck.has_access)) {
      // Existing participant or entitled buyer — send magic link and show inline confirmation.
      // Paid buyers can legitimately have access before they have chosen a challenge level.
      await sendMagicLink(email);
      if (typeof logEvent === 'function') logEvent('magic_link_requested', {source: 'returning_user', email: email});
      if (checkEl) checkEl.style.display = 'none';
      if (btn) { btn.textContent = 'Continue →'; btn.disabled = false; }
      const emailScreen = document.getElementById('screen-email');
      if (emailScreen) {
        const existing = emailScreen.querySelector('.email-sent-msg');
        if (!existing) {
          const msg = document.createElement('div');
          msg.className = 'email-sent-msg';
          msg.style.cssText = 'margin-top:16px;padding:16px 18px;background:rgba(74,222,128,0.08);border:1px solid rgba(74,222,128,0.25);border-radius:12px;line-height:1.7;';
          msg.innerHTML = `
            <div style="font-size:17px;font-weight:700;color:var(--cream);margin-bottom:6px;">Welcome back! 👋</div>
            <div style="font-size:14px;color:var(--muted);">We recognize you${emailCheck.has_level ? ". You've already started your SeenInSeven scripts" : ' and your SeenInSeven access is active'}. Check your inbox for a magic link to continue.</div>
            <div style="margin-top:12px;font-size:13px;color:var(--muted);">Wrong email? <button onclick="document.querySelector('.email-sent-msg').remove();document.getElementById('auth-email-input').value='';document.getElementById('auth-email-input').focus();" style="background:none;border:none;color:var(--teal);cursor:pointer;font-size:13px;text-decoration:underline;padding:0;font-family:inherit;">Try a different one →</button></div>`;
          const btnRow = emailScreen.querySelector('.btn-row');
          if (btnRow) btnRow.after(msg);
        }
      }
      return;
    }

    if (authScreenMode === 'signin') {
      if (checkEl) checkEl.style.display = 'none';
      if (btn) { btn.textContent = 'Send Sign-In Link →'; btn.disabled = false; }
      if (errEl) {
        errEl.textContent = 'No saved challenge found for that email yet. Start the challenge first, then we can save your progress.';
        errEl.style.display = 'block';
      }
      return;
    }

    // New user save prompt — send link silently and continue through questions
    sendMagicLink(email, 'onboarding_save').catch(() => {});
    if (typeof logEvent === 'function') logEvent('magic_link_requested', {source: 'new_user', email: email});

  } catch(e) {
    if (authScreenMode === 'signin') {
      if (checkEl) checkEl.style.display = 'none';
      if (btn) { btn.textContent = 'Send Sign-In Link →'; btn.disabled = false; }
      if (errEl) {
        errEl.textContent = e && e.message ? e.message : 'We could not send the sign-in link. Please try again.';
        errEl.style.display = 'block';
      }
      return;
    }
    // A save-progress check may fail transiently without blocking local onboarding.
  }

  if (checkEl) checkEl.style.display = 'none';
  if (btn) { btn.textContent = 'Continue →'; btn.disabled = false; }
  goNext();
}

function skipAuth() {
  if (typeof logEvent === 'function') logEvent('auth_skipped', {source: 'screen-email', mode: authScreenMode});
  if (authScreenMode === 'signin') {
    screenOrder = ['screen-0','screen-1'];
    currentIndex = 0;
    showScreen('screen-0');
    return;
  }
  goNext();
}

function showSignInScreen() {
  authScreenMode = 'signin';
  screenOrder = ['screen-0','screen-email'];
  currentIndex = 1;
  resetEmailScreenCopy('Welcome <span class="accent">back.</span>', 'Sign in with your password, or use a magic link if you prefer.', 'Sign In →');
  const toggle = document.getElementById('auth-password-toggle');
  if (toggle) { toggle.style.display = ''; toggle.textContent = 'Use a magic link instead →'; }
  const pwWrap = document.getElementById('auth-password-wrap');
  const hint = document.getElementById('auth-email-hint');
  const btn = document.getElementById('auth-send-btn');
  if (pwWrap) pwWrap.style.display = 'block';
  if (hint) hint.style.display = 'none';
  if (btn) btn.onclick = handlePasswordSignIn;
  showScreen('screen-email');
}

function showSaveEmailScreen() {
  authScreenMode = 'save';
  if (screenOrder.indexOf('screen-email') === -1) {
    screenOrder.splice(Math.max(currentIndex + 1, 1), 0, 'screen-email');
  }
  currentIndex = screenOrder.indexOf('screen-email');
  resetEmailScreenCopy('Save your <span class="accent">progress.</span>', 'Enter your email and we will send a magic link so your challenge can follow you across devices.', 'Save And Continue →');
  showScreen('screen-email');
}

function resetEmailScreenCopy(titleHtml, subText, buttonText) {
  const title = document.querySelector('#screen-email .screen-title');
  const sub = document.querySelector('#screen-email .screen-sub');
  const btn = document.getElementById('auth-send-btn');
  const err = document.getElementById('auth-email-error');
  const msg = document.querySelector('#screen-email .email-sent-msg');
  if (title) title.innerHTML = titleHtml;
  if (sub) sub.textContent = subText;
  if (btn) { btn.textContent = buttonText; btn.disabled = false; btn.onclick = handleEmailSubmit; }
  if (err) err.style.display = 'none';
  if (msg) msg.remove();
  // Reset to magic-link mode. Returning sign-in explicitly switches to password.
  const pwWrap = document.getElementById('auth-password-wrap');
  const pwInput = document.getElementById('auth-password-input');
  const hint = document.getElementById('auth-email-hint');
  const toggle = document.getElementById('auth-password-toggle');
  if (pwWrap) pwWrap.style.display = 'none';
  if (pwInput) pwInput.value = '';
  if (hint) hint.style.display = '';
  if (toggle) { toggle.style.display = 'none'; toggle.textContent = 'Have a password? Sign in with it →'; }
}

function togglePasswordSignIn() {
  const pwWrap = document.getElementById('auth-password-wrap');
  const hint = document.getElementById('auth-email-hint');
  const btn = document.getElementById('auth-send-btn');
  const toggle = document.getElementById('auth-password-toggle');
  if (!pwWrap) return;
  const isShowing = pwWrap.style.display !== 'none';
  pwWrap.style.display = isShowing ? 'none' : 'block';
  if (hint) hint.style.display = isShowing ? '' : 'none';
  if (btn) { btn.textContent = isShowing ? 'Send Sign-In Link →' : 'Sign In →'; btn.onclick = isShowing ? handleEmailSubmit : handlePasswordSignIn; }
  if (toggle) toggle.textContent = isShowing ? 'Have a password? Sign in with it →' : 'Use magic link instead →';
  const err = document.getElementById('auth-email-error');
  if (err) err.style.display = 'none';
}

async function handlePasswordSignIn() {
  const emailInput = document.getElementById('auth-email-input');
  const pwInput = document.getElementById('auth-password-input');
  const errEl = document.getElementById('auth-email-error');
  const btn = document.getElementById('auth-send-btn');
  const email = emailInput ? emailInput.value.trim() : '';
  const password = pwInput ? pwInput.value.trim() : '';
  if (!email || !email.includes('@') || !email.includes('.')) {
    if (errEl) { errEl.textContent = 'Please enter a valid email address.'; errEl.style.display = 'block'; }
    return;
  }
  if (!password) {
    if (errEl) { errEl.textContent = 'Please enter your password.'; errEl.style.display = 'block'; }
    return;
  }
  if (btn) { btn.textContent = 'Signing in...'; btn.disabled = true; }
  if (errEl) errEl.style.display = 'none';
  try {
    await signInWithPassword(email, password);
    // onAuthStateChange handles navigation after successful sign-in
  } catch(e) {
    if (errEl) { errEl.textContent = e.message || 'Sign in failed. Try a magic link instead.'; errEl.style.display = 'block'; }
    if (btn) { btn.textContent = 'Sign In →'; btn.disabled = false; }
  }
}

const SAVE_PROGRESS_OVERLAY_KEY = 'sis_save_progress_overlay_seen_v2';

function hasSeenSaveProgressOverlay() {
  try {
    return sessionStorage.getItem(SAVE_PROGRESS_OVERLAY_KEY) === '1';
  } catch(e) {
    return false;
  }
}

function maybeShowSaveProgressOverlay() {
  const isAuthenticated = typeof getCurrentUser === 'function' && getCurrentUser();
  if (isAuthenticated) return;
  if (hasSeenSaveProgressOverlay()) return;
  const overlay = document.getElementById('save-progress-overlay');
  if (!overlay) return;
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closeSaveProgressOverlay(markSeen = true) {
  if (markSeen) {
    try { sessionStorage.setItem(SAVE_PROGRESS_OVERLAY_KEY, '1'); } catch(e) {}
  }
  const overlay = document.getElementById('save-progress-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

function skipSaveProgressOverlay() {
  if (typeof logEvent === 'function') logEvent('auth_skipped', {source: 'save_progress_overlay'});
  closeSaveProgressOverlay(true);
}

async function handleSaveProgressEmail() {
  const input = document.getElementById('save-progress-email');
  const err = document.getElementById('save-progress-error');
  const btn = document.getElementById('save-progress-btn');
  const email = input ? input.value.trim() : '';
  if (!email || !email.includes('@') || !email.includes('.')) {
    if (err) { err.textContent = 'Please enter a valid email address.'; err.style.display = 'block'; }
    return;
  }
  if (err) err.style.display = 'none';
  if (btn) { btn.disabled = true; btn.textContent = 'Sending...'; }
  try {
    await sendMagicLink(email, 'save_progress_overlay');
    if (typeof logEvent === 'function') logEvent('magic_link_requested', {source: 'save_progress_overlay', email: email});
    if (btn) btn.textContent = 'Check your inbox';
    setTimeout(() => closeSaveProgressOverlay(true), 900);
  } catch(e) {
    if (err) { err.textContent = 'Something went wrong sending the magic link. You can skip and keep going on this device.'; err.style.display = 'block'; }
    if (btn) { btn.disabled = false; btn.textContent = 'Send Magic Link'; }
  }
}

function advancePastAuth() {
  // Called by supabase.js when magic link auth completes
  // Ensure screenOrder is fully expanded
  if (screenOrder.length <= 2) {
    ensureFullOnboardingOrder();
  }
  // Save onboarding to DB now that we have a user
  saveOnboardingToDb();
  currentIndex = screenOrder.indexOf('screen-recap');
  populateRecap();
  showScreen('screen-recap');
  window.scrollTo(0, 0);
}

function journeyProgressVideoCount(videoStatus = state.videoStatus, videos = state.videos) {
  let count = 0;
  for (let index = 0; index < 7; index++) {
    const status = videoStatus && videoStatus[index];
    const hasFinishedStatus = status === 'filmed' || status === 'skipped';
    const hasScript = !!(videos && videos['script_v' + index]);
    if (hasFinishedStatus || hasScript) count++;
  }
  return count;
}

function updateProgress(id) {
  const wrap = document.getElementById('progress-bar-wrap');

  // Update header username and nav visibility
  const usernameEl = document.getElementById('header-username');
  const navEl = document.getElementById('header-nav');
  const dashBtn = document.getElementById('header-dashboard-btn');
  const signInBtn = document.getElementById('header-signin-btn');
  if (usernameEl) usernameEl.textContent = state.name || '';
  // Show nav only when authenticated or on dashboard
  const isAuthenticated = typeof getCurrentUser === 'function' && getCurrentUser();
  const onDashboard = id === 'plan-screen';
  if (navEl) navEl.style.display = (isAuthenticated || onDashboard) ? 'flex' : 'none';
  if (signInBtn) signInBtn.style.display = (!isAuthenticated && id !== 'screen-email' && !onDashboard) ? '' : 'none';
  // Hide Dashboard button when already on dashboard
  if (dashBtn) dashBtn.style.display = onDashboard ? 'none' : '';

  const activeLevel = Number(state.level) === 2 ? 2 : 1;
  if ((activeLevel === 1 && wrap.classList.contains('progress-l1-complete')) ||
      (activeLevel === 2 && wrap.classList.contains('progress-l2-complete'))) return;

  const videosDone = journeyProgressVideoCount();
  const fill   = document.getElementById('progress-fill');
  const fillL2 = document.getElementById('progress-fill-l2');

  // Small phase bonus within each video's working cycle
  const phaseBonus = id === 'screen-video-intro' ? 1.5
                   : id === 'screen-7' ? 3.5
                   : id === 'screen-script' ? 6 : 0;

  if (activeLevel === 2) {
    fill.style.width = '100%';
    let pct2;
    if (videosDone === 0) {
      // Onboarding: green grows 0-15% through the active Phase 2 onboarding screens.
      const screen7idx = Math.max(screenOrder.indexOf('screen-script'), screenOrder.indexOf('screen-mvo2'));
      const startIdx = Math.max(screenOrder.indexOf('screen-content-intent'), 0);
      if (screen7idx > 0 && currentIndex >= startIdx) {
        pct2 = Math.min(((currentIndex - startIdx) / Math.max(screen7idx - startIdx, 1)) * 15, 15);
      } else {
        pct2 = 0;
      }
    } else {
      pct2 = Math.min(15 + (videosDone / 7) * 85 + phaseBonus, 100);
    }
    maxProgressL2Pct = Math.max(maxProgressL2Pct, pct2);
    fillL2.style.width = maxProgressL2Pct + '%';
    fillL2.style.opacity = maxProgressL2Pct > 0 ? '1' : '0';
  } else if (videosDone > 0) {
    const pct1 = Math.min((videosDone / 7) * 100 + phaseBonus, 100);
    maxProgressPct = Math.max(maxProgressPct, pct1);
    fill.style.width = maxProgressPct + '%';
  } else {
    // Onboarding phase: blue bar creeps 0→15% from screen-0 to screen-7
    const setupEnd = Math.max(screenOrder.indexOf('screen-script'), screenOrder.indexOf('screen-mvo2'));
    const setupPct = setupEnd > 0 ? Math.min((currentIndex / setupEnd) * 15, 15) : 0;
    maxProgressPct = Math.max(maxProgressPct, setupPct);
    fill.style.width = maxProgressPct + '%';
  }

  document.getElementById('progress-label').textContent = 'YOUR JOURNEY';
}

// ── AUTO-ADVANCE ───────────────────────────────────────
let _autoAdvanceLock = false;
function autoAdvance(el, key, value) {
  if (_autoAdvanceLock) return;
  _autoAdvanceLock = true;
  el.classList.add('selecting');
  state[key] = value;
  if (key === 'blocker') {
    const p2 = ensurePhase2();
    p2.commitmentPain = value;
    p2.commitmentPainTitle = blockerLabels[value] || value;
    p2.commitmentPainText = blockerFullText[value] || blockerLabels[value] || value;
    p2.commitmentPainType = 'card';
  }
  saveProgress();
  setTimeout(() => {
    el.classList.remove('selecting');
    goNext();
    _autoAdvanceLock = false;
  }, 300);
}

const STORY_DIRECTION_LABELS = {
  story: 'I want to share my story.',
  expertise: 'I want to share what I know.',
  chapter: 'I am living a chapter right now.',
  voice: 'I want to find my voice as I go.'
};

function formatMultiValue(raw, labelsMap, separator = ' ') {
  const items = Array.isArray(raw)
    ? raw
    : String(raw || '').split(',').map(v => v.trim());
  const seen = new Set();
  const out = [];
  items.forEach(item => {
    if (!item || seen.has(item)) return;
    seen.add(item);
    out.push((labelsMap && labelsMap[item]) || item);
  });
  return out.join(separator);
}

function renderStoryDirectionCards() {
  const p2 = ensurePhase2();
  const selected = new Set(p2.storyDirections || []);
  document.querySelectorAll('#screen-1 .choice-card[data-value]').forEach(card => {
    card.classList.toggle('selected', selected.has(card.dataset.value));
  });
  const btn = document.getElementById('story-direction-continue-btn');
  if (btn) btn.disabled = selected.size === 0;
}

function toggleStoryDirection(el, direction) {
  const p2 = ensurePhase2();
  const current = new Set(p2.storyDirections || []);
  if (current.has(direction)) current.delete(direction);
  else current.add(direction);
  p2.storyDirections = Array.from(current);
  p2.storyDirection = p2.storyDirections.includes('expertise')
    ? 'expertise'
    : (p2.storyDirections[0] || '');
  p2.contentIntent = p2.storyDirections.includes('expertise')
    ? 'teach'
    : (p2.storyDirections.length ? 'person' : null);
  p2.contentIntentTitle = formatMultiValue(p2.storyDirections, STORY_DIRECTION_LABELS, ' ');
  renderStoryDirectionCards();
  saveProgress();
}

function continueStoryDirection() {
  const p2 = ensurePhase2();
  if (!p2.storyDirections || !p2.storyDirections.length) return;
  const nextLevel = p2.storyDirections.includes('expertise') ? 2 : 1;
  if (state.level && Number(state.level) !== nextLevel) {
    captureVideoAnswersByLevel();
    archiveActiveJourneyLevel(state.level);
    state.level = nextLevel;
    activateJourneyLevel(nextLevel);
  } else state.level = nextLevel;
  saveProgress();
  goNext();
}

function selectStoryDirection(el, direction) {
  toggleStoryDirection(el, direction);
}

function renderPostedCards() {
  const p2 = ensurePhase2();
  const selected = new Set(p2.postedSelections || []);
  document.querySelectorAll('#screen-3 .choice-card[data-value]').forEach(card => {
    card.classList.toggle('selected', selected.has(card.dataset.value));
  });
  const btn = document.getElementById('posted-continue-btn');
  if (btn) btn.disabled = selected.size === 0;
}

function togglePostedOption(el, value) {
  const p2 = ensurePhase2();
  let current = new Set(p2.postedSelections || []);
  if (value === 'no') {
    current = current.has('no') ? new Set() : new Set(['no']);
  } else {
    current.delete('no');
    if (current.has(value)) current.delete(value);
    else current.add(value);
  }
  p2.postedSelections = Array.from(current);
  state.posted = p2.postedSelections.length ? p2.postedSelections.join(',') : null;
  renderPostedCards();
  saveProgress();
}

function continuePosted() {
  const p2 = ensurePhase2();
  if (!p2.postedSelections || !p2.postedSelections.length) return;
  state.posted = p2.postedSelections.join(',');
  saveProgress();
  goNext();
}

function chooseStoryDiscovery(el, mode) {
  const p2 = ensurePhase2();
  p2.storyMapImportedAt = '';
  p2.storyDiscoveryMode = mode === 'ai' ? 'ai' : 'self';
  if (el) el.classList.add('selecting');
  saveProgress();
  if (typeof logEvent === 'function') logEvent('story_discovery_selected', { level: state.level || 1, mode: p2.storyDiscoveryMode });
  setTimeout(goNext, 300);
}

function selectCardAnswer(el, key, value) {
  if (!el) return;
  const grid = el.closest('.choice-grid');
  if (grid) grid.querySelectorAll('.choice-card').forEach(card => card.classList.remove('selected'));
  el.classList.add('selected');
  state[key] = value;
  saveProgress();
}

// ── LEVEL DETERMINATION + V2 ONBOARDING DATA ──────────
const blockerLabels = {
  ideas:"I don't know what to say.",
  camera:"I don't like how I come across.",
  care:"I'm worried people won't care.",
  procrastinating:"I keep putting it off.",
  custom:'Custom answer'
};
const blockerFullText = {
  ideas:'I stare at the camera and go completely blank.',
  camera:'My voice, face, energy, or delivery makes me dislike my videos.',
  care:"I don't want to post into silence or feel embarrassed.",
  procrastinating:"I've been meaning to start, but life just keeps happening."
};
const historyLabels = {
  no:'No, never.',
  few:'Yes, a few times.',
  felloff:'Yes, but I fell off.',
  consistent:'Yes, consistently before.',
  stops:'Posts sometimes but keeps falling off',
  was:'Was consistent once, took a break'
};
const businessLabels = {
  yes:"I have an active business I'm growing.",
  building:"I'm in the early stages of building something.",
  no:'Not yet... still figuring out my thing.',
  story:"I'm mostly sharing my story and lived experience."
};
const goalLabels = {};
const miniGoalMap = {};

const CONTENT_INTENT_OPTIONS = [
  {e:'🙋', v:'person', t:'Who I am as a person.', s:'My personality, my values, my story. I want people to know me before they know what I do.'},
  {e:'🎯', v:'teach', t:'What I know and can teach.', s:'My expertise, my experience, the specific thing I have spent years getting good at.'},
  {e:'🛤️', v:'journey', t:"Where I've been and where I'm going.", s:'I am in the middle of something real and I want to document the journey as it happens.'},
  {e:'🤷', v:'unsure', t:"I'm not sure yet.", s:'I will figure it out as I go. Help me find my footing first.'}
];

// screen-2a — "what's holding you back from posting" (autoAdvance sets state.blocker)
const BLOCKER_OPTIONS = [
  {e:'🧠', v:'ideas', t:"I don't know what to say.", s:'I stare at the camera and go completely blank.'},
  {e:'😬', v:'camera', t:"I don't like how I come across.", s:'My voice, face, energy, or delivery makes me dislike my videos.'},
  {e:'👀', v:'care', t:"I'm worried people won't care.", s:"I don't want to post into silence or feel embarrassed."},
  {e:'⏰', v:'procrastinating', t:'I keep putting it off.', s:"I've been meaning to start, but life just keeps happening."}
];

// screen-3 — "what are you building toward" (autoAdvance sets state.business)
const BUSINESS_OPTIONS = [
  {e:'🚀', v:'yes', t:"I have an active business I'm growing.", s:'I have clients, an offer, a service, or products I am intentionally selling or sharing.'},
  {e:'🔨', v:'building', t:"I'm in the early stages of building something.", s:"I have a direction but haven't fully launched yet."},
  {e:'🌱', v:'no', t:'Not yet... still figuring out my thing.', s:'I want to start creating but I am still exploring what I want to say.'},
  {e:'🧭', v:'story', t:"I'm mostly sharing my story and lived experience.", s:'I may build something later, but right now I need to show up and be seen with zero agenda.'}
];

const COMMITMENT_COPY = {
  pain: {
    1: [
      {e:'🗣️', v:'l1_loneliness', t:'The loneliness of feeling like I have something real to say but nobody knows I exist.', full:"The thing that weighs on me most is knowing I have a perspective and a story worth sharing, while living like someone who has never said it out loud. It's not that I don't want to be seen. It's that I haven't figured out how to make myself start, and the silence has started to feel permanent."},
      {e:'👀', v:'l1_watching', t:'The frustration of always watching and never participating even though I have something to say.', full:"I have spent more time consuming other people's content than I want to admit, watching people share things I already know, perspectives I already have, stories that aren't more interesting than mine. And I'm still in the audience. That gap between knowing I belong in the conversation and actually being in it is what I'm most tired of living in."},
      {e:'⏳', v:'l1_stuck', t:'The missed opportunities of seeing others keep moving ahead while I stay exactly where I am.', full:"The thing that scares me most isn't failure. It's looking up in another year and realizing I haven't moved. People I started alongside are building audiences, starting conversations, and creating things that matter to real people, while I'm still in the same place I was when I first thought about doing this."},
      {e:'📖', v:'l1_regret', t:"The regret of carrying a story worth telling that I'm not confident enough to share.", full:"There are things I know, things I've lived through, and things I wish someone had told me when I needed it most. And I carry them almost entirely to myself. Not because they don't matter. Because somewhere along the way I convinced myself that I needed to be more ready, more polished, more certain before I had the right to say them out loud."}
    ],
    2: [
      {e:'🧠', v:'l2_income', t:'The frustration of knowing this deeply while almost nobody knows I am the person to ask.', full:"I have spent years learning this through work, experience, mistakes, and paying attention. People close to me know they can ask me about it, but almost none of that knowledge exists publicly. I am tired of carrying something useful as though it only counts in private conversations."},
      {e:'📣', v:'l2_louder', t:'The frustration of watching shallow advice shape the conversation while my perspective stays private.', full:"I keep seeing confident advice spread through my field even when it leaves out the part that matters most. I can see the missing context from experience, yet I have mostly watched from the edge instead of adding my own perspective. I am tired of letting volume decide which ideas get heard."},
      {e:'🎁', v:'l2_free', t:'The regret of giving my best guidance privately without building anything people can return to.', full:"I explain this in conversations, messages, meetings, and moments when someone needs help, then the insight disappears when the conversation ends. I want to create a public body of thought that the right person can find, use, and return to even when I am not there to explain it again."},
      {e:'⌛', v:'l2_window', t:'The fear that I will keep waiting for permission while the work I could contribute remains invisible.', full:"I have spent too long treating public visibility as something I will earn after one more achievement, credential, plan, or burst of confidence. Waiting has kept my perspective out of conversations where it could matter, and I am ready to stop asking an imaginary gatekeeper for permission."}
    ]
  },
  desire: {
    1: [
      {e:'💛', v:'l1_known', t:'The joy of being known by exactly the right people for exactly who you are.', full:"What I'm actually chasing isn't fame or followers. It's the specific feeling of someone finding me, watching something I made, and thinking 'this is exactly who I was looking for.' To be known not as a version of myself I performed, but as the real one. That's what I want to feel before this is over."},
      {e:'✨', v:'l1_change', t:'The moment you realize your story actually changes something for someone.', full:"Somewhere in these seven videos there's a person who needs to hear exactly what I have to say, at exactly the moment I say it. I don't know who they are yet. But the idea that my story could land at the right moment for the right person, and actually shift something for them, is the reason I'm doing this."},
      {e:'🏁', v:'l1_finish', t:'The identity of being someone who showed up, followed through, and finished.', full:"Honestly, as much as this is about being seen by other people, it's also about what I need to prove to myself. That I'm someone who starts things and finishes them. That when I say I'm going to do something, I actually do it. Seven videos feels like the kind of thing that changes how I see myself, not just how others see me."},
      {e:'🤝', v:'l1_people', t:'The community of people who found you because you finally let them.', full:"What I want on the other side of this is people. Real ones who resonate with my story, who see themselves in what I share, who show up in my comments or my messages because something I said actually mattered to them. I don't want an audience. I want to find my people."}
    ],
    2: [
      {e:'🌅', v:'l2_life', t:'The reach that lets useful expertise travel farther than one private conversation.', full:"I want what I have learned to reach people I may never meet in person. The right story or explanation can help someone recognize a problem, make a better decision, or feel less alone in what they are trying to understand. I want my knowledge to keep doing useful work after I stop speaking."},
      {e:'🧲', v:'l2_clients', t:'The right people finding me already understanding how I think.', full:"I want the right people to encounter my perspective before we ever speak. Whether that leads to a conversation, an opportunity, a collaboration, or simply a follow, I want them to arrive with a real sense of what I notice, what I care about, and how I approach the work."},
      {e:'👑', v:'l2_authority', t:'The earned authority that comes from giving people a lens they can use.', full:"I want to become known for making difficult ideas clearer and helping people notice what they were missing. That kind of authority comes from being consistently useful in public, which means letting people experience how I think instead of asking them to trust a title."},
      {e:'🕊️', v:'l2_freedom', t:'The freedom that comes from publicly owning what I know and where I stand.', full:"I want the freedom to choose the work, questions, people, and ideas that deserve my energy. Building a visible body of thought gives me more ways to contribute and more chances for the right opportunities to find me, whether or not I have a formal business today."}
    ]
  }
};

const COMMITMENT_REASONS = [
  'to finally be someone who finishes what they start',
  'to get my story out before I talk myself out of it again',
  'to show up for the people who need to hear what I have to say',
  "to prove I'm ready even when I don't feel like it",
  'to stop letting fear make my decisions for me',
  "to build something real that I'm actually proud of"
];

// David, Oct 4 decision (Phase 9): Level 2 stays out of onboarding until someone finishes their first Level 1 videos.
function determineLevel() {
  const hasFinishedLevelOne = journeyFilmingComplete(state.l1VideoStatus) ||
    (Number(state.level) === 1 && journeyFilmingComplete(state.videoStatus));
  if (!hasFinishedLevelOne) {
    state.level = 1;
    return;
  }
  const p2 = ensurePhase2();
  state.level = ['teach', 'custom_teach'].includes(p2.contentIntent) ? 2 : 1;
}

function renderContentIntentGrid() {
  const grid = document.getElementById('content-intent-grid');
  if (!grid) return;
  const p2 = ensurePhase2();
  grid.innerHTML = '';
  CONTENT_INTENT_OPTIONS.forEach(o => {
    const c = document.createElement('div');
    c.className = 'choice-card' + (p2.contentIntent === o.v ? ' selected' : '');
    c.onclick = function(){ selectContentIntent(o, this); };
    c.innerHTML = '<span class="card-emoji">' + o.e + '</span><div class="card-title">' + escapeHTML(o.t) + '</div><div class="card-sub">' + escapeHTML(o.s) + '</div>';
    grid.appendChild(c);
  });

  const custom = document.createElement('div');
  custom.className = 'choice-custom';
  custom.id = 'content-intent-custom-wrap';
  custom.style.gridColumn = '1 / -1';
  custom.innerHTML =
    '<div class="choice-custom-title">Want to say it in your own words?</div>' +
    '<div class="choice-custom-copy">Write what you want these videos to communicate, then choose the direction that fits best.</div>' +
    '<textarea class="text-input" rows="3" maxlength="1000" placeholder="I want these videos to show..." oninput="setCustomAnswer(\'contentIntent\', this.value)">' + escapeHTML(p2.custom.contentIntent || '') + '</textarea>' +
    '<div class="btn-row">' +
      '<button class="btn-secondary" onclick="useCustomContentIntent(\'custom_person\')">My story and perspective</button>' +
      '<button class="btn-secondary" onclick="useCustomContentIntent(\'custom_teach\')">My expertise and teaching</button>' +
    '</div>';
  grid.appendChild(custom);
}

function updateBlockerContinueBtn() {
  const p2 = ensurePhase2();
  const hasCard = Array.isArray(p2.blockers) && p2.blockers.length > 0;
  const hasCustom = !!(p2.custom && String(p2.custom.blocker || '').trim());
  const btn = document.getElementById('blocker-continue-btn');
  if (btn) btn.disabled = !(hasCard || hasCustom);
}

function syncBlockerState() {
  const p2 = ensurePhase2();
  const selected = (Array.isArray(p2.blockers) ? p2.blockers : []).filter(Boolean);
  const customText = String((p2.custom && p2.custom.blocker) || '').trim();
  const titleParts = selected.map(v => blockerLabels[v] || v);
  const fullParts = selected.map(v => blockerFullText[v] || blockerLabels[v] || v);
  if (customText) {
    titleParts.push(customText);
    fullParts.push(customText);
  }
  state.blocker = selected.length ? selected.join(',') : (customText ? 'custom' : null);
  p2.commitmentPain = selected.length ? selected.join(',') : (customText ? 'custom' : null);
  p2.commitmentPainTitle = titleParts.join(' ');
  p2.commitmentPainText = fullParts.join(' ');
  p2.commitmentPainType = selected.length && customText ? 'mixed' : (customText ? 'custom' : (selected.length ? 'card' : ''));
}

function toggleBlockerOption(value, el) {
  const p2 = ensurePhase2();
  const current = new Set(p2.blockers || []);
  if (current.has(value)) current.delete(value);
  else current.add(value);
  p2.blockers = Array.from(current);
  syncBlockerState();
  if (el) el.classList.toggle('selected', current.has(value));
  updateBlockerContinueBtn();
  saveProgress();
}

function continueBlocker() {
  const p2 = ensurePhase2();
  const hasCard = Array.isArray(p2.blockers) && p2.blockers.length > 0;
  const hasCustom = !!(p2.custom && String(p2.custom.blocker || '').trim());
  if (!hasCard && !hasCustom) return;
  syncBlockerState();
  saveProgress();
  goNext();
}

function renderChoiceGrid(options, key, containerId) {
  const grid = document.getElementById(containerId);
  if (!grid) return;
  const p2 = ensurePhase2();
  const selected = key === 'blocker' ? new Set(p2.blockers || []) : new Set();
  grid.innerHTML = '';
  options.forEach(o => {
    const c = document.createElement('div');
    c.className = 'choice-card' + (selected.has(o.v) ? ' selected' : '');
    c.onclick = key === 'blocker'
      ? function(){ toggleBlockerOption(o.v, this); }
      : function(){ autoAdvance(this, key, o.v); };
    c.innerHTML = '<span class="card-emoji">' + o.e + '</span><div class="card-title">' + escapeHTML(o.t) + '</div><div class="card-sub">' + escapeHTML(o.s) + '</div>';
    grid.appendChild(c);
  });
  if (key === 'blocker') {
    const input = document.getElementById('blocker-custom');
    if (input) input.value = (p2.custom && p2.custom.blocker) || '';
    updateBlockerContinueBtn();
  }
}

function selectContentIntent(option, el) {
  const p2 = ensurePhase2();
  p2.contentIntent = option.v;
  p2.contentIntentTitle = option.t;
  if (el) el.classList.add('selecting');
  saveProgress();
  setTimeout(goNext, 300);
}

function useCustomContentIntent(route) {
  const p2 = ensurePhase2();
  const text = String(p2.custom.contentIntent || '').trim();
  if (!text) {
    const input = document.querySelector('#content-intent-custom-wrap textarea');
    if (input) {
      input.placeholder = 'Add a sentence first, then choose a direction.';
      input.focus();
    }
    return;
  }
  p2.contentIntent = route === 'custom_teach' ? 'custom_teach' : 'custom_person';
  p2.contentIntentTitle = text;
  saveProgress();
  goNext();
}

function renderChoiceCustom(key, title, copy, buttonText) {
  const old = document.getElementById(key + '-custom-wrap');
  if (old) old.remove();
  const p2 = ensurePhase2();
  const wrap = document.createElement('div');
  wrap.className = 'choice-custom';
  wrap.id = key + '-custom-wrap';
  wrap.innerHTML =
    '<div class="choice-custom-title">' + escapeHTML(title) + '</div>' +
    '<div class="choice-custom-copy">' + escapeHTML(copy) + '</div>' +
    '<textarea class="text-input" rows="3" maxlength="1000" placeholder="Say it in your own words..." oninput="setCustomAnswer(\'' + key + '\', this.value)">' + escapeHTML(p2.custom[key] || '') + '</textarea>' +
    '<div class="btn-row"><button class="btn-secondary" onclick="useCustomRouteAnswer(\'' + key + '\',\'custom\')">' + escapeHTML(buttonText) + '</button></div>';
  return wrap;
}

function setCustomAnswer(key, value) {
  const p2 = ensurePhase2();
  p2.custom[key] = String(value || '').slice(0, 1000);
  if (key === 'blocker') {
    syncBlockerState();
    updateBlockerContinueBtn();
  }
  saveProgress();
}

function useCustomRouteAnswer(key, fallbackValue) {
  if (key === 'blocker') return continueBlocker();
  const p2 = ensurePhase2();
  const text = (p2.custom[key] || '').trim();
  if (!text) return;
  if (key === 'minigoal') {
    state.minigoal = fallbackValue;
    state.minigoalText = text;
    const fill = document.getElementById('commitment-fill');
    if (fill) fill.textContent = text.toLowerCase();
  } else {
    state[key] = fallbackValue;
  }
  saveProgress();
  goNext();
}

function setPhase2Field(key, value) {
  const p2 = ensurePhase2();
  p2[key] = String(value || '').slice(0, key === 'knowledgeContext' ? 12000 : 1200);
  if (key === 'commitmentDesireCustom' || key === 'commitmentPainCustom') {
    const kind = key === 'commitmentPainCustom' ? 'pain' : 'desire';
    syncCommitmentState(kind);
    updateCommitmentContinueBtn(kind);
  }
  saveProgress();
}

function setTalkContext(value) {
  const p2 = ensurePhase2();
  const text = String(value || '').slice(0, 12000);
  state.topicFreewrite = text;
  p2.knowledgeContext = text;
  const input = document.getElementById('freewrite-input');
  if (input && input.value !== text) input.value = text;
  const count = document.getElementById('knowledge-count');
  if (count) count.textContent = text.length.toLocaleString() + ' / 12,000 characters';
  saveProgress();
}

function setKnowledgeContext(value) {
  const p2 = ensurePhase2();
  p2.knowledgeContext = String(value || '').slice(0, 12000);
  const input = document.getElementById('knowledge-context');
  if (input && input.value !== p2.knowledgeContext) input.value = p2.knowledgeContext;
  const count = document.getElementById('knowledge-count');
  if (count) count.textContent = p2.knowledgeContext.length.toLocaleString() + ' / 12,000 characters';
  saveProgress();
}

function renderContextMode() {
  const p2 = ensurePhase2();
  setContextMode(p2.contentMode || 'simple', false);
}

function setContextMode(mode, persist = true) {
  const p2 = ensurePhase2();
  p2.contentMode = mode === 'extended' ? 'extended' : 'simple';
  const simple = document.getElementById('context-simple-btn');
  const extended = document.getElementById('context-extended-btn');
  const card = document.getElementById('context-mode-card');
  const extendedPrompts = document.getElementById('extended-prompts');
  if (simple) simple.classList.toggle('active', p2.contentMode === 'simple');
  if (extended) extended.classList.toggle('active', p2.contentMode === 'extended');
  if (extendedPrompts) extendedPrompts.style.display = p2.contentMode === 'extended' ? 'block' : 'none';
  if (card) {
    card.textContent = p2.contentMode === 'extended'
      ? 'Extended gives the script builder more of your story, your audience, and your point of view.'
      : 'Simple is fast. We will use the answers you already gave, plus anything you paste below.';
  }
  if (persist) saveProgress();
}

function renderContextDetails() {
  renderTalkContext();
}

function renderTalkContext() {
  const p2 = ensurePhase2();
  const extended = document.getElementById('extended-prompts');
  const audience = document.getElementById('audience-context');
  const message = document.getElementById('message-context');
  const knowledge = document.getElementById('freewrite-input');
  setContextMode(p2.contentMode || 'simple', false);
  if (extended) extended.style.display = p2.contentMode === 'extended' ? 'block' : 'none';
  if (audience) audience.value = p2.audienceContext || '';
  if (message) message.value = p2.messageContext || '';
  if (knowledge) knowledge.value = state.topicFreewrite || p2.knowledgeContext || '';
  setTalkContext(state.topicFreewrite || p2.knowledgeContext || '');
}

// ── SEVEN-PART JOURNEY MAP ───────────────────────────
function ensureJourneyMaps() {
  if (window.SISJourneyMap) state.journeyMaps = SISJourneyMap.normalizeMap(state.journeyMaps);
  else if (!state.journeyMaps || typeof state.journeyMaps !== 'object') state.journeyMaps = {1:[],2:[]};
  return state.journeyMaps;
}

function journeyAnswersForLevel(level) {
  const maps = ensureJourneyMaps();
  return maps[Number(level) === 2 ? 2 : 1];
}

function journeyDirectionFor(videoIdx, level = state.level) {
  return String(journeyAnswersForLevel(level)[Number(videoIdx)] || '').trim();
}

function journeyWordCount(value) {
  return String(value || '').trim().split(/\s+/).filter(Boolean).length;
}

// A full story part should be readable without scrolling inside its own box.
function journeyAnswerRows(value) {
  return Math.max(3, Math.min(14, Math.ceil(journeyWordCount(value) / 13)));
}

function journeyOnboardingContext() {
  const p2 = ensurePhase2();
  const postedText = formatMultiValue(state.posted, historyLabels, ' ');
  const blockerText = formatMultiValue(state.blocker, blockerLabels, ' ');
  return [
    state.name ? 'My name: ' + state.name : '',
    postedText ? 'My posting experience: ' + postedText : '',
    state.history ? 'My past content experience: ' + state.history : '',
    state.business ? 'My current work or business stage: ' + (businessLabels[state.business] || state.business) : '',
    blockerText ? 'What has been getting in my way: ' + blockerText : '',
    state.goal ? 'What I want from this experience: ' + state.goal : '',
    state.minigoalText ? 'My immediate goal in my own words: ' + state.minigoalText : '',
    p2.contentIntentTitle ? 'What I want these videos to do: ' + p2.contentIntentTitle : '',
    p2.commitmentPainText ? 'What I want to move away from: ' + p2.commitmentPainText : '',
    p2.commitmentDesireText ? 'What I want to move toward: ' + p2.commitmentDesireText : '',
    p2.audienceContext ? 'Who I want to reach: ' + p2.audienceContext : ''
  ].filter(Boolean).join('\n');
}


// Full story notes are the script's source material. Keep the short map and its
// detailed notes visible together without mixing the two journey levels.
function journeyNoteStore(level) {
  const number = Number(level) === 2 ? 2 : 1;
  if (number === Number(state.level || 1)) return state.videos;
  if (!state.videoAnswersByLevel || typeof state.videoAnswersByLevel !== 'object') state.videoAnswersByLevel = {};
  if (!state.videoAnswersByLevel[String(number)]) state.videoAnswersByLevel[String(number)] = {};
  const saved = state.videoAnswersByLevel[String(number)];
  const archived = (number === 1 ? state.l1Videos : state.l2Videos) || {};
  Object.keys(archived).forEach(key => {
    if (/^v[1-6]p\d+$/.test(key) && saved[key] === undefined) saved[key] = archived[key];
  });
  return saved;
}

function journeyNoteProgress(level) {
  const store = journeyNoteStore(level);
  const lists = storyNoteQuestions(level);
  return {
    saved: lists.reduce((total, list) => total + list.filter(q => String(store[q.key] || '').trim()).length, 0),
    total: lists.reduce((total, list) => total + list.length, 0)
  };
}

function renderJourneyDetailNotes(level, index) {
  if (index === 0) return '';
  const questions = storyNoteQuestions(level)[index - 1] || [];
  const store = journeyNoteStore(level);
  const saved = questions.filter(q => String(store[q.key] || '').trim()).length;
  const headline = saved ? saved + ' of ' + questions.length + ' detailed answers saved. Review or edit.'
    : 'Add ' + questions.length + ' detailed answers (optional).';
  return '<details class="journey-story-notes">' +
    '<summary id="journey-story-note-count-' + level + '-' + index + '">' + escapeHTML(headline) + '</summary>' +
    '<p>These are the actual scenes and facts the video writer uses. The short summary above is only the map.</p>' +
    questions.map((question, order) =>
      '<div class="journey-story-note-item">' +
      '<label for="journey-story-note-' + level + '-' + index + '-' + order + '">' +
      (order + 1) + '. ' + escapeHTML(question.label) + '</label>' +
      '<textarea class="journey-answer-input" id="journey-story-note-' + level + '-' + index + '-' + order +
      '" rows="' + journeyAnswerRows(store[question.key] || '') + '" maxlength="4000" ' +
      'oninput="setJourneyStoryNote(' + level + ', \'' + question.key + '\', this.value)">' +
      escapeHTML(store[question.key] || '') + '</textarea></div>'
    ).join('') + '</details>';
}

function setJourneyStoryNote(level, key, value) {
  if (!/^v[1-6]p\d+$/.test(String(key || ''))) return;
  const store = journeyNoteStore(level);
  store[key] = String(value || '').slice(0, 4000);
  const chapter = Number(key.match(/^v(\d+)p/)[1]) + 1;
  const countEl = document.getElementById('journey-story-note-count-' + level + '-' + chapter);
  if (countEl) {
    const questions = storyNoteQuestions(level)[chapter - 2] || [];
    const saved = questions.filter(q => String(store[q.key] || '').trim()).length;
    countEl.textContent = saved + ' of ' + questions.length + ' detailed answers saved. Review or edit.';
  }
  const totalEl = document.getElementById('journey-import-count');
  if (totalEl) {
    const progress = journeyNoteProgress(level);
    totalEl.textContent = progress.saved + ' of ' + progress.total + ' detailed answers saved';
  }
  clearTimeout(videoAnswerSaveTimer);
  videoAnswerSaveTimer = setTimeout(saveProgress, 600);
}

function renderJourneyMap() {
  if (!window.SISJourneyMap) return;
  const level = Number(journeyMapLevel) === 2 ? 2 : 1;
  const questions = SISJourneyMap.QUESTIONS[level];
  const answers = journeyAnswersForLevel(level);
  const p2 = ensurePhase2();
  const list = document.getElementById('journey-question-list');
  const tabs = document.getElementById('journey-level-tabs');
  const note = document.getElementById('journey-map-note');
  const confirm = document.getElementById('journey-confirm-btn');
  const title = document.getElementById('journey-map-title');
  const subtitle = document.getElementById('journey-map-subtitle');
  if (!list) return;

  if (tabs) tabs.style.display = journeyMapMode === 'settings' ? 'flex' : 'none';
  [1, 2].forEach(number => {
    const tab = document.getElementById('journey-level-' + number);
    if (tab) tab.classList.toggle('active', number === level);
  });
  if (journeyMapMode === 'onboarding' && p2.storyDiscoveryMode === 'ai') {
    if (title) title.innerHTML = 'Use AI to help find <span class="accent">your story.</span>';
    if (subtitle) subtitle.textContent = 'Copy the guide into the AI you already use, pick a story, then paste the finished seven-part answer here.';
    if (note) note.textContent = 'The AI only knows what you share in that conversation. You can change every answer before we use it.';
    if (confirm) confirm.style.display = 'none';
    list.innerHTML = '<section class="journey-ai-workflow">' +
      '<div class="journey-question-top"><span class="journey-step">Step 1</span></div>' +
      '<h3>Copy your Story Discovery guide.</h3><p>It includes the answers you already gave us, so you do not have to start over.</p>' +
      '<button class="btn-secondary" type="button" onclick="openJourneyHelp()">Open And Copy My Guide</button>' +
      '<div class="journey-question-top" style="margin-top:24px;"><span class="journey-step">Step 2</span></div>' +
      '<h3>Paste it into your favorite AI.</h3><p>Pick the story that feels most true to you. It writes a draft, then reply revise and it makes it stronger. Copy the final version.</p>' +
      '<div class="journey-question-top" style="margin-top:24px;"><span class="journey-step">Step 3</span></div>' +
      '<h3>Paste your final seven-part story notes below.</h3>' +
      '<label for="journey-import" style="margin-top:24px;display:block;">Paste your finished seven-part notes</label>' +
      '<textarea class="journey-answer-input" id="journey-import" rows="10" aria-describedby="journey-import-error" placeholder="PART 1\nMy commitment...\n\nPART 2\nAbout: Where this started\n1. My first scene...\n2. Another detail...\n\nContinue through PART 7."></textarea>' +
      '<p class="journey-import-error" id="journey-import-error" role="alert" hidden style="margin-top:10px;color:#e8705a;font-size:14px;line-height:1.5;"></p>' +
      '<button class="btn-primary" style="margin-top:14px;" type="button" onclick="importJourneyMap()">Review My Story →</button>' +
      '</section>';
    return;
  }
  const reviewingImport = journeyMapMode === 'onboarding' && p2.storyDiscoveryMode === 'imported';
  const reviewingSelf = journeyMapMode === 'onboarding' && p2.storyDiscoveryMode === 'self-review';
  const reviewingMap = reviewingImport || reviewingSelf;
  if (title) title.innerHTML = reviewingMap ? 'Here is your <span class="accent">seven-part story.</span>' : journeyMapMode === 'onboarding' ? 'Build your <span class="accent">seven-part story.</span>' : 'Edit your <span class="accent">seven-part story.</span>';
  if (subtitle) subtitle.textContent = reviewingMap
    ? 'Review the seven-part journey and the source notes behind it before writing your videos.'
    : journeyMapMode === 'onboarding'
    ? 'We will ask one small question at a time. Short, imperfect answers are welcome.'
    : 'These private directions guide future scripts. They are not finished scripts.';
  if (note) note.textContent = journeyMapMode === 'onboarding'
    ? (reviewingMap ? 'The short summaries orient the videos. Open any part to see or edit its detailed story answers.' : 'Finding Your Hero’s Journey • Part ' + (journeyOnboardingIndex + 1) + ' of 7 • About ' + Math.max(2, (7 - journeyOnboardingIndex) * 2) + ' minutes left')
    : 'Editing Level ' + level + '. Saved changes guide future scripts and intentional regenerations only.';
  if (confirm) { confirm.style.display = ''; confirm.textContent = journeyMapMode === 'onboarding' ? (reviewingMap ? 'This Feels Right →' : (journeyOnboardingIndex < 6 ? 'Save And Continue →' : 'Finish My Story →')) : 'Save My Journey →'; }

  const visibleIndexes = journeyMapMode === 'onboarding' && !reviewingMap ? [journeyOnboardingIndex] : questions.map((_, index) => index);
  const noteProgress = journeyNoteProgress(level);
  const completedParts = answers.filter(answer => SISJourneyMap.isUsableAnswer(answer)).length;
  const scriptStore = level === Number(state.level || 1) ? state.videos : (level === 1 ? state.l1Videos : state.l2Videos) || {};
  const existingScripts = Array.from({ length: 7 }, (_, index) => index + 1)
    .filter(number => String(scriptStore['script_v' + (number - 1)] || '').trim());
  const reviewIntro = reviewingMap
    ? '<div class="journey-story-summary" role="status">' +
      '<strong>' + completedParts + ' of 7 story parts saved</strong>' +
      '<span id="journey-import-count">' + noteProgress.saved + ' of ' + noteProgress.total + ' detailed answers saved</span>' +
      '<p>' + (reviewingImport && noteProgress.saved
        ? 'Your detailed answers were saved as the source for each video. Expand a part to check the scenes and wording. If your AI invented dialogue or details, correct them here before you film.'
        : 'The seven-part outline is saved. Detailed scene notes are optional now and can also be added before each video.') + '</p>' +
      (existingScripts.length ? '<p class="journey-story-existing">Existing scripts for Videos ' +
        existingScripts.join(', ') + ' will not automatically update. Review or regenerate affected scripts intentionally without deleting your story answers.</p>' : '') +
      '</div>' : '';
  list.innerHTML = reviewIntro + visibleIndexes.map(index => {
    const question = questions[index];
    const value = answers[index] || '';
    const count = journeyWordCount(value);
    return `
      <article class="journey-question-card">
        <div class="journey-question-top">
          <span class="journey-step">Part ${index + 1} of Your Story</span>
          <span class="journey-word-count" id="journey-count-${index}">${count} ${count === 1 ? 'word' : 'words'}</span>
        </div>
        <label for="journey-answer-${index}">${escapeHTML(question)}</label>
        <p class="journey-question-explainer">${escapeHTML((SISJourneyMap.EXPLANATIONS[level] || [])[index] || '')}</p>
        <textarea class="journey-answer-input" id="journey-answer-${index}" rows="${journeyAnswerRows(value)}" placeholder="Say what happened, in your own words."
          oninput="setJourneyMapAnswer(${index}, this.value)" maxlength="4000">${escapeHTML(value)}</textarea>
        ${reviewingMap || journeyMapMode === 'settings' ? renderJourneyDetailNotes(level, index) : ''}
        <div class="journey-question-actions">
          <button class="journey-ai-btn" type="button" onclick="openJourneyPartHelp(${index})">Use My AI To Help</button>
          ${journeyMapMode === 'onboarding' && !reviewingMap ? '<button class="journey-unsure-btn" type="button" onclick="skipJourneyPart()">Skip For Now</button>' : ''}
        </div>
      </article>`;
  }).join('');
  if (journeyMapMode === 'video' && journeyMapReturnVideo != null) {
    Array.from(list.children).forEach((card, index) => {
      card.style.display = index === Number(journeyMapReturnVideo) ? '' : 'none';
    });
  }
}

// A paste that cannot be read says why, in the box's own terms, instead of
// changing a placeholder nobody can see behind the pasted text.
function journeyImportProblem(detail) {
  const how = ' Start each part on its own line with its number and a period, like 1. through 7. Asking your AI to "put the seven lines in a plain code block" and using its copy button usually fixes this.';
  if (!detail || detail.blank) return 'Paste your seven numbered answers first.';
  if (detail.draft) return 'This looks like the draft. Reply revise to your AI, then copy the final map from the code block it gives you.';
  if (detail.empty && detail.empty.length) return 'Part ' + detail.empty.join(', ') + ' has a number but no words yet.' + how;
  const found = detail.found || [];
  if (!found.length) return 'I could not find any numbered parts in what you pasted.' + how;
  const next = found.length + 1;
  return 'I found ' + found.length + ' of 7 parts, then could not find a line starting with ' + next + '.' + how;
}

// The questions each of Parts 2 through 7 answers, taken from the video definitions so the
// AI prompt, the paste reader, and the script generator all use one list.
function storyNoteQuestions(level) {
  const videos = Number(level) === 2 ? level2Videos : level1Videos;
  return videos.slice(1).map(video => (video.prompts || []).map(prompt => ({
    key: prompt.key,
    label: String(prompt.label || '').replace(/\s*___\s*$/, '').trim(),
    hint: prompt.hint || ''
  })));
}

// Story notes carry one line per part for the map, and an answer for each of that
// video's questions. The answers are what the script is written from.
function importStoryNotes(notes, level) {
  const questions = storyNoteQuestions(level);
  const answers = journeyAnswersForLevel(level);
  notes.parts.forEach((part, index) => {
    answers[index] = part.about;
    if (index === 0) return;
    const store = journeyNoteStore(level);
    questions[index - 1].forEach((question, order) => {
      if (part.answers[order]) store[question.key] = part.answers[order];
    });
  });
}

function importJourneyMap() {
  const field = document.getElementById('journey-import');
  const error = document.getElementById('journey-import-error');
  const notes = window.SISJourneyMap && SISJourneyMap.parseStoryNotes(
    field && field.value,
    storyNoteQuestions(journeyMapLevel).map(list => list.length)
  );
  if (notes) {
    if (!notes.ok) {
      if (error) { error.textContent = notes.problems.join(' ') + ' Ask your AI for the complete final notes, then paste them again.'; error.hidden = false; }
      if (field) field.focus();
      if (typeof logEvent === 'function') logEvent('story_map_import_unread', { format: 'notes', problems: notes.problems.length });
      return;
    }
    if (error) { error.textContent = ''; error.hidden = true; }
    importStoryNotes(notes, journeyMapLevel);
    const p2 = ensurePhase2();
    p2.storyMapImportedAt = new Date().toISOString();
    // saveProgress replaces state.phase2, so anything set on p2 after it is lost.
    p2.storyDiscoveryMode = 'imported';
    saveProgress();
    if (typeof logEvent === 'function') logEvent('story_map_imported', { level: journeyMapLevel, parts: 7, format: 'notes' });
    journeyOnboardingIndex = 0;
    renderJourneyMap();
    window.scrollTo(0, 0);
    return;
  }
  const detail = window.SISJourneyMap && SISJourneyMap.parseImportedMapDetail(field && field.value);
  if (detail && !detail.answers && /draft of part/i.test(field && field.value || '')) detail.draft = true;
  const parsed = detail && detail.answers;
  if (!parsed || parsed.length !== 7) {
    if (error) { error.textContent = journeyImportProblem(detail); error.hidden = false; }
    if (field) field.focus();
    if (typeof logEvent === 'function') logEvent('story_map_import_unread', { found: detail ? detail.found.length : 0 });
    return;
  }
  if (error) { error.textContent = ''; error.hidden = true; }
  const answers = journeyAnswersForLevel(journeyMapLevel);
  parsed.forEach((answer, index) => { answers[index] = answer; });
  const p2 = ensurePhase2();
  p2.storyMapImportedAt = new Date().toISOString();
  // saveProgress replaces state.phase2, so anything set on p2 after it is lost.
  p2.storyDiscoveryMode = 'imported';
  saveProgress();
  if (typeof logEvent === 'function') logEvent('story_map_imported', { level: journeyMapLevel, parts: parsed.length });
  journeyOnboardingIndex = 0;
  renderJourneyMap();
  window.scrollTo(0, 0);
}

let journeyHelpTarget = '';

function openJourneyPartHelp(index) {
  if (!window.SISJourneyMap) return;
  const answers = journeyAnswersForLevel(journeyMapLevel);
  const prompt = SISJourneyMap.buildPartHelperPrompt(
    journeyMapLevel,
    index,
    answerHelpOnboardingContext(),
    answers.slice(0, index)
  );
  const title = document.getElementById('journey-help-title');
  const description = document.getElementById('journey-help-description');
  const field = document.getElementById('journey-help-prompt');
  const overlay = document.getElementById('journey-help-overlay');
  if (title) title.textContent = 'Get help with Part ' + (Number(index) + 1) + '.';
  if (description) description.textContent = 'Copy this into the AI you already use. It will give you one paragraph to paste here.';
  if (field) field.value = prompt;
  journeyHelpTarget = 'journey-answer-' + index;
  resetHelpNextStep('journey', 'When it gives you your paragraph, copy it.');
  if (overlay) overlay.hidden = false;
  if (typeof logEvent === 'function') logEvent('journey_part_help_opened', { level: journeyMapLevel, part: Number(index) + 1 });
}

function setJourneyMapAnswer(index, value) {
  const answers = journeyAnswersForLevel(journeyMapLevel);
  answers[Number(index)] = String(value || '').slice(0, 4000);
  const count = journeyWordCount(value);
  const label = document.getElementById('journey-count-' + index);
  if (label) {
    label.textContent = count + (count === 1 ? ' word' : ' words');
  }
  clearTimeout(videoAnswerSaveTimer);
  videoAnswerSaveTimer = setTimeout(saveProgress, 600);
}

function setJourneyAnswerUnsure(index) {
  const input = document.getElementById('journey-answer-' + index);
  if (input) {
    input.value = "I'm not sure yet.";
    setJourneyMapAnswer(index, input.value);
  }
}

function skipJourneyPart() {
  const p2 = ensurePhase2();
  if (!Array.isArray(p2.skippedJourneyParts)) p2.skippedJourneyParts = [];
  if (!p2.skippedJourneyParts.includes(journeyOnboardingIndex)) p2.skippedJourneyParts.push(journeyOnboardingIndex);
  journeyAnswersForLevel(journeyMapLevel)[journeyOnboardingIndex] = '';
  if (typeof logEvent === 'function') logEvent('story_map_part_skipped', { level: journeyMapLevel, part: journeyOnboardingIndex + 1 });
  if (journeyOnboardingIndex < 6) {
    journeyOnboardingIndex += 1;
    saveProgress();
    renderJourneyMap();
    window.scrollTo(0, 0);
  } else {
    p2.storyDiscoveryMode = 'self-review';
    saveProgress();
    renderJourneyMap();
    window.scrollTo(0, 0);
  }
}

function selectJourneyMapLevel(level) {
  journeyMapLevel = Number(level) === 2 ? 2 : 1;
  renderJourneyMap();
}

function openJourneyHelp() {
  if (!window.SISJourneyMap) return;
  const prompt = SISJourneyMap.buildHelperPrompt(
    journeyMapLevel,
    state.topicFreewrite || ensurePhase2().knowledgeContext || '',
    journeyOnboardingContext(),
    storyNoteQuestions(journeyMapLevel)
  );
  const field = document.getElementById('journey-help-prompt');
  const title = document.getElementById('journey-help-title');
  const description = document.getElementById('journey-help-description');
  const overlay = document.getElementById('journey-help-overlay');
  if (field) field.value = prompt;
  if (title) title.textContent = 'Find your full seven-part story.';
  if (description) description.textContent = 'Copy this into the AI you already use. It will offer three story ideas, help you choose, write a draft, revise it once, then give you your story notes to paste back here.';
  journeyHelpTarget = 'journey-import';
  resetHelpNextStep('journey', 'Pick a story, then reply revise to its draft. Copy the final notes.');
  if (overlay) overlay.hidden = false;
  if (typeof logEvent === 'function') logEvent('journey_help_opened', { level: journeyMapLevel });
}

// After a prompt is copied, the helper says what happens next and leads back to the box.
function resetHelpNextStep(prefix, step) {
  const box = document.getElementById(prefix + '-help-next');
  const stepText = document.getElementById(prefix + '-help-step');
  const copy = document.getElementById(prefix + '-help-copy');
  if (box) box.hidden = true;
  if (stepText) stepText.textContent = step;
  const prompt = document.getElementById(prefix + '-help-prompt');
  if (copy) { copy.textContent = 'Copy Full Prompt'; copy.className = 'btn-primary'; }
  if (prompt) prompt.hidden = false;
}

// A blocked clipboard must not strand the member, so the next step shows either way.
async function copyHelpPrompt(field, copyText) {
  try {
    await copyText(field.value);
    return true;
  } catch (e) {
    field.focus();
    field.select();
    try { return document.execCommand('copy'); } catch (err) { return false; }
  }
}

function revealHelpNextStep(prefix, button, copied) {
  const box = document.getElementById(prefix + '-help-next');
  const title = box && box.querySelector('.help-next-title');
  if (title) title.textContent = copied ? 'Copied. Here is what to do next:' : 'Your prompt is selected. Copy it, then:';
  const prompt = document.getElementById(prefix + '-help-prompt');
  if (prompt) prompt.hidden = copied;
  if (button) { button.textContent = 'Copy Prompt Again'; button.className = 'btn-secondary'; }
  if (box) { box.hidden = false; box.scrollIntoView({ block:'nearest' }); }
}

function focusPasteBox(field) {
  if (!field) return;
  const section = field.closest('details');
  if (section) section.open = true;
  field.scrollIntoView({ block:'center' });
  field.focus();
  field.classList.add('paste-here');
  setTimeout(() => field.classList.remove('paste-here'), 2500);
}

function firstAnswerBox() {
  const screen = document.querySelector('.screen.active');
  if (!screen) return null;
  const scope = screen.querySelector('details') || screen;
  const boxes = Array.from(scope.querySelectorAll('textarea:not([readonly])'));
  return boxes.find(box => !box.value.trim()) || boxes[0] || null;
}

function pasteJourneyHelpAnswer() {
  closeJourneyHelp();
  focusPasteBox(document.getElementById(journeyHelpTarget) || firstAnswerBox());
}

function pasteAnswerHelpAnswer() {
  closeAnswerHelp();
  focusPasteBox(firstAnswerBox());
}

function closeJourneyHelp() {
  const overlay = document.getElementById('journey-help-overlay');
  if (overlay) overlay.hidden = true;
}

async function copyJourneyHelpPrompt(button) {
  const field = document.getElementById('journey-help-prompt');
  if (!field || !window.SISJourneyMap) return;
  revealHelpNextStep('journey', button, await copyHelpPrompt(field, SISJourneyMap.copyText));
  if (typeof logEvent === 'function') logEvent('journey_help_copied', { level: journeyMapLevel });
}

function answerHelpOnboardingContext() {
  const p2 = ensurePhase2();
  return [
    journeyOnboardingContext(),
    p2.messageContext ? 'What I want the right person to understand or feel: ' + p2.messageContext : '',
    p2.commitmentDeclaration ? 'My commitment: ' + p2.commitmentDeclaration : '',
    p2.missionStatement ? 'My private mission statement: ' + p2.missionStatement : ''
  ].filter(Boolean).join('\n');
}

function answerHelpOverview() {
  const p2 = ensurePhase2();
  const values = [state.topicFreewrite, p2.knowledgeContext]
    .map(value => String(value || '').trim())
    .filter((value, index, all) => value && all.indexOf(value) === index);
  return values.join('\n\n');
}

function mvoAnswerHelpQuestions(level, mode) {
  const questionNumbers = Number(level) === 1 && mode === 'simple' ? [3] : [2, 3, 4];
  const questions = questionNumbers.map(qNum => {
    const data = MVO_DATA['q' + qNum][level];
    return {
      label: data.question,
      hint: getMvoSubtitle(qNum, level, mode),
      value: mvoAnswerText(qNum, level)
    };
  });
  if (Number(level) === 2 && mode === 'extended') {
    questions.push({
      label: 'Anything else you would like to add?',
      hint: 'Add any detail that would help this first script feel more accurate, specific, or useful.',
      value: ensurePhase2().firstScriptNotes || ''
    });
  }
  return questions;
}

function answerHelpQuestions(videoIdx, mode) {
  const level = state.level || 1;
  if (Number(videoIdx) === 0) return mvoAnswerHelpQuestions(level, mode);
  const definition = getVideos()[videoIdx];
  if (mode === 'simple') {
    const easy = getEasyPrompt(videoIdx, level);
    return easy ? [{
      label: easy.label,
      hint: easy.hint,
      value: state.videos[easy.key] || ''
    }] : [];
  }
  return (definition && definition.prompts || []).map(prompt => ({
    label: prompt.label,
    hint: prompt.hint,
    value: state.videos[prompt.key] || ''
  }));
}

function answerHelpPreviousScripts(videoIdx) {
  const scripts = [];
  for (let index = 0; index < Number(videoIdx); index++) {
    const raw = state.videos['script_v' + index] || '';
    if (!raw) continue;
    scripts.push({
      video: index + 1,
      locked: !!state.videos['locked_v' + index],
      script: finalScriptText(index, raw, state.level || 1)
    });
  }
  return scripts;
}

let activeAnswerHelpLogContext = null;
let answerHelpRequestId = 0;

function openAnswerHelp(videoIdx, mode) {
  if (!window.SISAnswerHelp) return;
  answerHelpRequestId += 1;
  const normalizedMode = mode === 'extended' ? 'extended' : 'simple';
  const questions = answerHelpQuestions(videoIdx, normalizedMode);
  const prompt = SISAnswerHelp.buildPrompt({
    level: state.level || 1,
    videoIndex: Number(videoIdx),
    mode: normalizedMode,
    questions,
    journeyDirection: journeyDirectionFor(videoIdx),
    previousScripts: answerHelpPreviousScripts(videoIdx),
    onboardingContext: answerHelpOnboardingContext(),
    overview: answerHelpOverview()
  });
  const title = document.getElementById('answer-help-title');
  const description = document.getElementById('answer-help-description');
  const context = document.getElementById('answer-help-context');
  const field = document.getElementById('answer-help-prompt');
  const copyButton = document.getElementById('answer-help-copy');
  const overlay = document.getElementById('answer-help-overlay');
  if (title) title.textContent = 'Find a stronger Video ' + (Number(videoIdx) + 1) + ' answer.';
  if (description) description.textContent = 'Copy this prompt into ChatGPT, Claude, Gemini, or another AI. It will offer three different directions before writing a paste-ready answer.';
  if (context) context.textContent = 'Level ' + (state.level || 1) + ' · Video ' + (Number(videoIdx) + 1) + ' · ' + (normalizedMode === 'extended' ? 'Extended' : 'Simple');
  if (field) {
    field.value = prompt;
    field.scrollTop = 0;
  }
  if (copyButton) copyButton.disabled = false;
  resetHelpNextStep('answer', 'Choose a direction. When it writes your answer, copy it.');
  if (overlay) overlay.hidden = false;
  activeAnswerHelpLogContext = {
    source: 'video_answers',
    level: state.level || 1,
    video_number: Number(videoIdx) + 1,
    prompt_mode: normalizedMode
  };
  if (typeof logEvent === 'function') {
    logEvent('answer_help_opened', activeAnswerHelpLogContext);
  }
}

function openCurrentMvoAnswerHelp() {
  openAnswerHelp(0, ensurePhase2().mvoMode || 'simple');
}

async function openOverviewAnswerHelp() {
  const requestId = ++answerHelpRequestId;
  const title = document.getElementById('answer-help-title');
  const description = document.getElementById('answer-help-description');
  const context = document.getElementById('answer-help-context');
  const field = document.getElementById('answer-help-prompt');
  const copyButton = document.getElementById('answer-help-copy');
  const overlay = document.getElementById('answer-help-overlay');
  if (title) title.textContent = 'Build your full character bio.';
  if (description) description.textContent = 'Copy this into ChatGPT, Claude, Gemini, or another AI. It will assess what it knows, ask up to five useful questions, then create the full Overview after you answer.';
  if (context) context.textContent = 'Onboarding · Overview · Full History';
  if (field) field.value = 'Loading your Overview prompt...';
  if (copyButton) copyButton.disabled = true;
  resetHelpNextStep('answer', 'When it writes your character bio, copy it.');
  if (overlay) overlay.hidden = false;
  activeAnswerHelpLogContext = {
    source: 'overview_character_bio',
    level: state.level || 1
  };
  try {
    const response = await fetch('/assets/overview-character-bio-prompt.txt?v=overview-help-1');
    if (!response.ok) throw new Error('Overview prompt could not be loaded.');
    const basePrompt = String(await response.text()).trim();
    if (requestId !== answerHelpRequestId) return;
    const onboarding = answerHelpOnboardingContext();
    const currentOverview = answerHelpOverview();
    const appContext = [
      'CURRENT SEENINSEVEN CONTEXT',
      '',
      'Selected level: Level ' + (state.level || 1),
      onboarding || '(No additional onboarding details were provided.)',
      '',
      'CURRENT OVERVIEW DRAFT',
      '',
      currentOverview || '(blank)',
      '',
      'APP-SPECIFIC FINAL FORMAT',
      '',
      'Keep the completed character bio under 11,500 characters so it can be pasted into the SeenInSeven Overview field without being cut off.'
    ].join('\n');
    if (field) {
      field.value = basePrompt + '\n\n' + appContext;
      field.scrollTop = 0;
    }
    if (copyButton) copyButton.disabled = false;
    if (typeof logEvent === 'function') logEvent('answer_help_opened', activeAnswerHelpLogContext);
  } catch (error) {
    if (requestId !== answerHelpRequestId) return;
    if (field) field.value = 'The Overview prompt could not be loaded. Please close this window and try again.';
    if (copyButton) copyButton.disabled = true;
    if (typeof logEvent === 'function') {
      logEvent('answer_help_failed', {
        source: 'overview_character_bio',
        message: String(error && error.message || error || 'Unknown error').slice(0, 180)
      });
    }
  }
}

function closeAnswerHelp() {
  answerHelpRequestId += 1;
  const overlay = document.getElementById('answer-help-overlay');
  if (overlay) overlay.hidden = true;
}

async function copyAnswerHelpPrompt(button) {
  const field = document.getElementById('answer-help-prompt');
  if (!field || !window.SISAnswerHelp) return;
  revealHelpNextStep('answer', button, await copyHelpPrompt(field, SISAnswerHelp.copyText));
  if (typeof logEvent === 'function') {
    logEvent('answer_help_copied', activeAnswerHelpLogContext || {
      source: 'unknown',
      level: state.level || 1
    });
  }
}

async function copyCurrentJourney(button) {
  if (!window.SISJourneyMap) return;
  await SISJourneyMap.copyText(SISJourneyMap.formatJourney(journeyMapLevel, journeyAnswersForLevel(journeyMapLevel)));
  if (button) {
    const old = button.textContent;
    button.textContent = 'Journey Copied!';
    setTimeout(() => { button.textContent = old; }, 1600);
  }
}

function completeJourneyMap() {
  const answers = journeyAnswersForLevel(journeyMapLevel);
  const p2 = ensurePhase2();
  const reviewingMap = journeyMapMode === 'onboarding' && (p2.storyDiscoveryMode === 'imported' || p2.storyDiscoveryMode === 'self-review');
  const missing = journeyMapMode === 'onboarding' && !reviewingMap
    ? (!String(answers[journeyOnboardingIndex] || '').trim() ? journeyOnboardingIndex : -1)
    : journeyMapMode === 'video' && journeyMapReturnVideo != null && !String(answers[journeyMapReturnVideo] || '').trim()
      ? Number(journeyMapReturnVideo)
      : -1;
  if (missing >= 0) {
    const input = document.getElementById('journey-answer-' + missing);
    if (input) {
      input.focus();
      input.closest('.journey-question-card')?.classList.add('needs-answer');
      setTimeout(() => input.closest('.journey-question-card')?.classList.remove('needs-answer'), 1400);
    }
    return;
  }
  saveProgress();
  if (typeof logEvent === 'function') logEvent('journey_map_completed', {
    level: journeyMapLevel,
    answered: answers.filter(answer => SISJourneyMap.isUsableAnswer(answer)).length
  });
  if (journeyMapMode === 'onboarding') {
    if (reviewingMap) {
      goNext();
      return;
    }
    if (typeof logEvent === 'function') logEvent('story_map_part_saved', { level: journeyMapLevel, part: journeyOnboardingIndex + 1 });
    if (journeyOnboardingIndex < 6) {
      journeyOnboardingIndex += 1;
      saveProgress();
      renderJourneyMap();
      window.scrollTo(0, 0);
    } else {
      p2.storyDiscoveryMode = 'self-review';
      saveProgress();
      renderJourneyMap();
      window.scrollTo(0, 0);
    }
    return;
  }
  if (journeyMapReturnVideo != null) {
    const video = journeyMapReturnVideo;
    journeyMapReturnVideo = null;
    renderVideoPrompts(video);
    showScreen('screen-7');
    currentIndex = screenOrder.indexOf('screen-7');
    return;
  }
  showDashboard();
}

function backFromJourneyMap() {
  if (journeyMapMode === 'onboarding') {
    const p2 = ensurePhase2();
    if (p2.storyDiscoveryMode === 'self-review') {
      p2.storyDiscoveryMode = 'self';
      journeyOnboardingIndex = 6;
      saveProgress();
      renderJourneyMap();
      return;
    }
    if (p2.storyDiscoveryMode !== 'imported' && journeyOnboardingIndex > 0) {
      journeyOnboardingIndex -= 1;
      saveProgress();
      renderJourneyMap();
      return;
    }
    goBack();
    return;
  }
  if (journeyMapReturnVideo != null) {
    const video = journeyMapReturnVideo;
    journeyMapReturnVideo = null;
    renderVideoPrompts(video);
    showScreen('screen-7');
    currentIndex = screenOrder.indexOf('screen-7');
    return;
  }
  showDashboard();
}

function openJourneyMapFromDashboard() {
  journeyMapMode = 'settings';
  journeyMapLevel = Number(state.level || 1);
  journeyMapReturnVideo = null;
  renderJourneyMap();
  showScreen('screen-journey-map');
}

function openJourneyMapSettings() {
  closeSettings();
  openJourneyMapFromDashboard();
}

function editJourneyDirection(videoIdx) {
  journeyMapMode = 'video';
  journeyMapLevel = Number(state.level || 1);
  journeyMapReturnVideo = Number(videoIdx);
  renderJourneyMap();
  showScreen('screen-journey-map');
}

function commitmentSelectionKey(kind) {
  return kind === 'pain' ? 'commitmentPains' : 'commitmentDesires';
}

function updateCommitmentContinueBtn(kind) {
  const p2 = ensurePhase2();
  const isPain = kind === 'pain';
  const arr = p2[commitmentSelectionKey(kind)] || [];
  const customText = String(p2[isPain ? 'commitmentPainCustom' : 'commitmentDesireCustom'] || '').trim();
  const btn = document.getElementById(isPain ? 'commit-pain-continue-btn' : 'commit-desire-continue-btn');
  if (btn) btn.disabled = !(arr.length > 0 || customText);
}

function syncCommitmentState(kind) {
  const p2 = ensurePhase2();
  const isPain = kind === 'pain';
  const arr = (p2[commitmentSelectionKey(kind)] || []).filter(Boolean);
  const customText = String(p2[isPain ? 'commitmentPainCustom' : 'commitmentDesireCustom'] || '').trim();
  const cards = [].concat((COMMITMENT_COPY[kind] && COMMITMENT_COPY[kind][1]) || [], (COMMITMENT_COPY[kind] && COMMITMENT_COPY[kind][2]) || []);
  const titles = [];
  const fulls = [];
  arr.forEach(val => {
    const found = cards.find(card => card.v === val);
    titles.push(found ? found.t : val);
    fulls.push(found ? (found.full || found.t) : val);
  });
  if (customText) {
    titles.push(customText);
    fulls.push(customText);
  }
  const joinedValue = arr.length ? arr.join(',') : (customText ? 'custom' : null);
  const mode = arr.length && customText ? 'mixed' : (customText ? 'custom' : (arr.length ? 'card' : ''));
  if (isPain) {
    p2.commitmentPain = joinedValue;
    p2.commitmentPainTitle = titles.join(' ');
    p2.commitmentPainText = fulls.join(' ');
    p2.commitmentPainType = mode;
  } else {
    p2.commitmentDesire = joinedValue;
    p2.commitmentDesireTitle = titles.join(' ');
    p2.commitmentDesireText = fulls.join(' ');
    p2.commitmentDesireType = mode;
  }
}

function toggleCommitmentCard(kind, value, el) {
  const p2 = ensurePhase2();
  const key = commitmentSelectionKey(kind);
  const current = new Set(p2[key] || []);
  if (current.has(value)) current.delete(value);
  else current.add(value);
  p2[key] = Array.from(current);
  syncCommitmentState(kind);
  if (el) el.classList.toggle('selected', current.has(value));
  updateCommitmentContinueBtn(kind);
  saveProgress();
}

function continueCommitment(kind) {
  const p2 = ensurePhase2();
  const isPain = kind === 'pain';
  const arr = p2[commitmentSelectionKey(kind)] || [];
  const customText = String(p2[isPain ? 'commitmentPainCustom' : 'commitmentDesireCustom'] || '').trim();
  if (!arr.length && !customText) return;
  syncCommitmentState(kind);
  saveProgress();
  goNext();
}

function renderCommitmentCards(kind) {
  const p2 = ensurePhase2();
  const isPain = kind === 'pain';
  const grid = document.getElementById(isPain ? 'commit-pain-grid' : 'commit-desire-grid');
  if (!grid) return;
  const level = state.level || 1;
  const cards = COMMITMENT_COPY[kind][level] || COMMITMENT_COPY[kind][1];
  const selectedSet = new Set(p2[commitmentSelectionKey(kind)] || []);
  const subtitle = document.getElementById('commit-pain-subtitle');
  if (isPain && subtitle) {
    subtitle.textContent = level === 2
      ? 'What pain would finally be out of your life if your videos actually generated you real income and you were seen as an expert in your industry?'
      : 'What pain would finally be out of your life if you felt genuinely comfortable showing up and were getting massive exposure and increased influence in your community?';
  }
  grid.innerHTML = '';
  cards.forEach(cardData => {
    const card = document.createElement('div');
    card.className = 'choice-card' + (selectedSet.has(cardData.v) ? ' selected' : '');
    card.onclick = function(){ toggleCommitmentCard(kind, cardData.v, this); };
    card.innerHTML = '<span class="card-emoji">' + cardData.e + '</span><div class="card-title">' + escapeHTML(cardData.t) + '</div>';
    grid.appendChild(card);
  });
  grid.after(renderCommitmentCustom(kind));
  updateCommitmentContinueBtn(kind);
}

function renderCommitmentCustom(kind) {
  const isPain = kind === 'pain';
  const key = isPain ? 'commitmentPainCustom' : 'commitmentDesireCustom';
  const old = document.getElementById(kind + '-commit-custom');
  if (old) old.remove();
  const p2 = ensurePhase2();
  const wrap = document.createElement('div');
  wrap.className = 'choice-custom';
  wrap.id = kind + '-commit-custom';
  wrap.innerHTML =
    '<div class="choice-custom-title">' + (isPain ? 'If none of these is quite right, say it in your own words.' : 'If none of these is quite right, describe the real thing you want.') + '</div>' +
    '<textarea class="text-input" rows="3" maxlength="1000" placeholder="' + (isPain ? "What's the real pain you're carrying?" : 'What would actually change in your life if this worked?') + '" oninput="setPhase2Field(\'' + key + '\', this.value)">' + escapeHTML(p2[key] || '') + '</textarea>' +
    '<div class="btn-row"><button class="btn-secondary" onclick="continueCommitment(\'' + kind + '\')">Continue with My Words →</button></div>';
  return wrap;
}

function selectCommitment(kind, value, advance = false, el = null) {
  const p2 = ensurePhase2();
  if (value === 'custom') {
    const customText = String(p2[kind === 'pain' ? 'commitmentPainCustom' : 'commitmentDesireCustom'] || '').trim();
    if (!customText) return;
    syncCommitmentState(kind);
    saveProgress();
    if (advance) setTimeout(() => goNext(), 300);
    return;
  }
  toggleCommitmentCard(kind, value, el);
  if (advance) setTimeout(() => continueCommitment(kind), 300);
}

function setUserName(value) {
  state.name = String(value || '').trim().slice(0, 80);
  renderCommitmentDeclaration();
  saveProgress();
}

function naturalList(items) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return list[0] + ' and ' + list[1];
  return list.slice(0, -1).join(', ') + ', and ' + list[list.length - 1];
}

function removeLeadingTo(text) {
  return String(text || '').replace(/^to\s+/i, '');
}

function buildCommitmentDeclaration() {
  const p2 = ensurePhase2();
  const name = state.name || 'I';
  const reasons = naturalList(p2.commitmentReasons);
  const base = 'I, ' + name + ", commit to finishing all 7 videos no matter how long it takes, because this isn't a race or a streak challenge. It's a story I'm sharing with the people who need to hear it. I'm doing this because I want";
  return reasons ? base + ' ' + reasons + '.' : base + '...';
}

let _chipLocked = false;
function toggleCommitmentReason(reason) {
  // Lock prevents layout-shift ghost taps on mobile from registering
  if (_chipLocked) return;
  _chipLocked = true;
  setTimeout(() => { _chipLocked = false; }, 400);

  const p2 = ensurePhase2();
  const current = new Set(p2.commitmentReasons || []);
  if (current.has(reason)) current.delete(reason);
  else current.add(reason);
  p2.commitmentReasons = Array.from(current);
  // Targeted update — avoids rebuilding the chip DOM (prevents scroll jumps on mobile)
  p2.commitmentDeclaration = buildCommitmentDeclaration();
  const text = document.getElementById('commitment-declaration-text');
  if (text) text.textContent = p2.commitmentDeclaration;
  const reasonsEl = document.getElementById('commitment-reasons');
  if (reasonsEl) {
    reasonsEl.querySelectorAll('.commit-reason-chip').forEach(chip => {
      chip.classList.toggle('selected', p2.commitmentReasons.includes(chip.dataset.reason));
    });
  }
  saveProgress();
}

function toggleCommitmentReasonByIndex(index) {
  const reason = COMMITMENT_REASONS[index];
  if (reason) toggleCommitmentReason(reason);
}

function renderCommitmentDeclaration() {
  const p2 = ensurePhase2();
  const authenticated = typeof getCurrentUser === 'function' && !!getCurrentUser();
  const input = document.getElementById('user-name');
  if (input && input.value !== (state.name || '')) input.value = state.name || '';
  const title = document.getElementById('commit-title');
  if (title) {
    title.innerHTML = state.name
      ? "Let's make it <span class=\"accent\">real, " + escapeHTML(state.name) + ".</span>"
      : "Let's make it <span class=\"accent\">real.</span>";
  }
  const wrap = document.getElementById('commitment-declaration-wrap');
  const text = document.getElementById('commitment-declaration-text');
  const reasons = document.getElementById('commitment-reasons');
  if (wrap) wrap.style.display = state.name ? 'block' : 'none';
  const emailGroup = document.getElementById('commit-email-group');
  const passwordGroup = document.getElementById('commit-password-group');
  const emailInput = document.getElementById('commit-email');
  if (emailGroup) emailGroup.style.display = authenticated ? 'none' : '';
  if (passwordGroup) passwordGroup.style.display = authenticated ? 'none' : '';
  if (emailInput && authenticated && !emailInput.value) emailInput.value = getCurrentUser().email || '';
  p2.commitmentDeclaration = buildCommitmentDeclaration();
  if (text) text.textContent = p2.commitmentDeclaration;
  if (reasons) {
    reasons.innerHTML = COMMITMENT_REASONS.map((reason, idx) => {
      const selected = (p2.commitmentReasons || []).includes(reason);
      return '<button type="button" class="commit-reason-chip' + (selected ? ' selected' : '') + '" data-reason="' + escapeHTML(reason) + '" onclick="toggleCommitmentReasonByIndex(' + idx + ')">' + escapeHTML(reason) + '</button>';
    }).join('');
  }
}

function cleanMissionText(text) {
  return String(text || '')
    .replace(/[—–]/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .trim();
}

function buildMissionUserMessage() {
  const p2 = ensurePhase2();
  const custom = p2.custom || {};
  const selectedBlockersText = formatMultiValue(p2.blockers && p2.blockers.length ? p2.blockers : state.blocker, blockerFullText, ' ');
  const customBlockerText = String(custom.blocker || '').trim();
  const blockerText = [selectedBlockersText, customBlockerText].filter(Boolean).join(' ');
  const postedText = formatMultiValue(p2.postedSelections && p2.postedSelections.length ? p2.postedSelections : state.posted, historyLabels, ' ');
  return [
    'Name: ' + (state.name || '(not provided)'),
    'Posting history: ' + (postedText || '(not provided)'),
    'What they are building: ' + (businessLabels[state.business] || state.business || '(not provided)'),
    'How they want to show up: ' + (p2.contentIntentTitle || p2.contentIntent || '(not provided)'),
    'What has been holding them back: ' + (blockerText || '(not provided)') + ' (source: ' + (customBlockerText ? (selectedBlockersText ? 'mixed' : 'custom') : 'card') + ')',
    'The pain they are running from: ' + (p2.commitmentPainText || '(not provided)') + ' (source: ' + (p2.commitmentPainType || 'card') + ')',
    'The vision they are running toward: ' + (p2.commitmentDesireText || '(not provided)') + ' (source: ' + (p2.commitmentDesireType || 'card') + ')',
    'Why they are committing to finish: ' + ((p2.commitmentReasons || []).join('; ') || '(not provided)'),
    'Their level: ' + ((state.level || 1) === 2 ? 'L2 Authority Series' : 'L1 Relatable Hero')
  ].join('\n');
}

function buildMissionFallback() {
  const p2 = ensurePhase2();
  const selectedBlockersText = formatMultiValue(p2.blockers && p2.blockers.length ? p2.blockers : state.blocker, blockerFullText, ' ');
  const customBlockerText = String((p2.custom && p2.custom.blocker) || '').trim();
  const blocker = [selectedBlockersText, customBlockerText].filter(Boolean).join(' ') || 'waiting until this feels easier';
  const pain = p2.commitmentPainText || blocker;
  const vision = p2.commitmentDesireText || 'becoming someone who follows through';
  const reasons = naturalList(p2.commitmentReasons) || 'finish what you started';
  return cleanMissionText('I am done letting ' + pain.charAt(0).toLowerCase() + pain.slice(1) + ' keep me quiet. I am moving toward ' + vision.charAt(0).toLowerCase() + vision.slice(1) + ', not because I need to perform, but because the right people cannot find the version of me I keep hidden. I am finishing these 7 videos because I want to ' + removeLeadingTo(reasons) + '.');
}

async function generateMissionForRecap() {
  const btn = document.getElementById('commitment-submit-btn');
  const original = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Writing your mission...'; }
  let missionText;
  try {
    const mission = await callGenerationAPI({
      mode: 'mission',
      userContext: buildMissionUserMessage()
    });
    missionText = cleanMissionText(mission) || buildMissionFallback();
  } catch(e) {
    missionText = cleanMissionText(buildMissionFallback());
  }
  const updatedPhase2 = ensurePhase2();
  updatedPhase2.missionStatement = cleanMissionText(missionText);
  updatedPhase2.missionGeneratedAt = new Date().toISOString();
  updatedPhase2.commitmentDeclaration = buildCommitmentDeclaration();
  state.phase2 = updatedPhase2;
  saveProgress();
  if (btn) { btn.disabled = false; btn.textContent = original || "I'm ready. Let's do this."; }
}

const MVO_TOPIC_CARDS = [
  {icon:'🌿',text:'Health, wellness, and feeling your best',
   village_full:'people on a wellness journey who want to feel better in their body, their energy, and their everyday life',
   village_hook:'If you are someone working on your health and how you feel in your own skin'},
  {icon:'💫',text:'Wealth, abundance, and building what is truly yours',
   village_full:'people building their finances or their business who want something real and grounded, not hype',
   village_hook:'If you are building wealth or a business and want someone who speaks plainly about what actually works'},
  {icon:'🌸',text:'Love, relationships, and the connections that matter',
   village_full:'people working on their relationships and the way they show up for the people they love and for themselves',
   village_hook:'If you are someone who wants to feel more connected and more at peace in your relationships'},
  {icon:'✨',text:'Good vibes, stories, and things that light you up',
   village_full:'people who want more joy, laughter, and lightness in their everyday life',
   village_hook:'If you just want more good things in your feed and something genuinely worth stopping to watch'}
];

const MVO_DATA = {
  q2:{
    1:{question:"What's been holding you back from posting?",
       placeholder:"Describe what's actually been in your way...",
       cards:[
         {icon:'😬',text:'Getting on camera feels terrifying',
          before_short:'the camera thing',
          before_full:'I have wanted to do this, but every time I think about filming, something shuts it down. The camera feels like a judgment I am not ready to face.'},
         {icon:'📋',text:'I never know what to say',
          before_short:'not knowing what to say',
          before_full:'I sit down to plan a video and my mind goes completely blank. I know I have something worth sharing. I just cannot seem to get it out.'},
         {icon:'⏳',text:'I do not feel ready yet',
          before_short:'waiting to feel ready',
          before_full:'There is always something that feels like it needs to happen first. More confidence, a better setup, a clearer plan. The readiness never quite arrives.'},
         {icon:'🔄',text:'I keep putting it off',
          before_short:'the endless delay',
          before_full:'I have been meaning to start for longer than I want to admit. Life gets in the way, or I get in the way. It just keeps not happening.'}
       ]},
    2:{question:"Who needs what you know, and what part of life or work are they trying to understand?",
       placeholder:"Describe the people you want to reach and what they need help seeing...",
       cards:MVO_TOPIC_CARDS}
  },
  q3:{
    1:{question:"What made you decide today is the day?",
       placeholder:"What actually pushed you to start today?",
       cards:[
         {icon:'👀',text:'I saw someone just like me doing it',
          catalyst_full:'Something shifted when I watched someone who looked just like me, no big following, no fancy setup, just showing up, and it was actually working. If they could do it, the reason I could not was only me.'},
         {icon:'🔥',text:'I got tired of waiting to feel ready',
          catalyst_full:'I realized the feeling of ready is not coming. No amount of planning or consuming more content is going to get me there. The only way forward is to start, and the only day I can start is today.'},
         {icon:'💬',text:'Someone told me I needed to start',
          catalyst_full:'Someone I trust looked at me and said it was time. And somewhere under all my reasons for waiting, I knew they were right. So here I am.'},
         {icon:'⚡',text:'I just decided. No more waiting.',
          catalyst_full:'There was no big moment. I just decided. I looked at where I was heading if I kept waiting and decided that was not the version of this story I wanted to tell.'}
       ]},
    2:{question:"What has kept you from making what you know visible until now?",
       placeholder:"Describe the specific expert visibility blocker you keep running into...",
       cards:[
         {icon:'🧠',text:'I know too much and struggle to make it simple',
          before_full:'I understand the subject deeply, which makes it hard to know where to begin or what to leave out. Every short explanation feels incomplete, so I keep waiting until I can say everything instead of publishing the clearest useful piece.'},
         {icon:'📣',text:'Talking about my expertise feels self-promotional',
          before_full:'I am comfortable doing the work and helping someone who asks, but publicly saying what I know feels like claiming attention I have not earned. I keep confusing visibility with bragging, which makes staying behind the work feel safer.'},
         {icon:'📜',text:'I keep thinking my experience does not count yet',
          before_full:'I have real experience, but I keep comparing it with someone who has a bigger title, longer resume, larger audience, or more formal credentials. That comparison gives me a permanent reason to wait before speaking with confidence.'},
         {icon:'🫥',text:'I have been hiding behind the work itself',
          before_full:'I have let the work, referrals, private conversations, or people around me speak on my behalf. Putting my own face and voice beside what I know feels like a separate skill, and it is the part I have kept avoiding.'}
       ]}
  },
  q4:{
    1:{question:"What do you want to make videos about?",
       placeholder:"What topic or niche do you want to focus on?",
       cards:MVO_TOPIC_CARDS},
    2:{question:"Why does sharing this now matter enough for you to begin?",
       placeholder:"What made staying quiet stop feeling acceptable?",
       cards:[
         {icon:'💬',text:'People keep asking me about this privately',
          crack_full:'People already come to me with these questions in private, and I keep giving answers that disappear when the conversation ends. I am starting now because the same perspective could help someone I will never meet unless I make it public.'},
         {icon:'⚠️',text:'I keep watching incomplete advice create avoidable problems',
          crack_full:'I keep seeing advice spread without the context that makes it useful, and I know from experience what gets missed. Staying silent has started to feel like choosing not to contribute when I have something honest and practical to add.'},
         {icon:'🚪',text:'I am done waiting for permission to claim what I know',
          crack_full:'I have treated visibility like something another achievement or credential would eventually grant me. I am starting now because the permission was never coming from outside me, and waiting longer would only make my knowledge harder to find.'},
         {icon:'🧭',text:'The right person needs this perspective now',
          crack_full:'There is someone trying to solve a problem I recognize, and the usual explanations are leaving out what they most need to see. I am starting now because my perspective can give that person a clearer next decision.'}
       ]}
  }
};


const INTRO_COPY = {
  1: {
    L1: {
      label: 'Video 1 of 7: The Origin Signal',
      title: "Let's Start With Why You're Here",
      body: "You're about to build your first script. This is Video 1 of 7, the one that opens the door. After this, the series lets people meet you, understand what first changed your thinking, watch that realization survive real tests, feel the hardest part of the story, discover what the fall eventually taught you, and see who you are now. Seven videos. One connected story. This is where it starts.",
      result: 'Recognition',
      framework: [
        {name:'Hook',                   trigger:'Audience Signal'},
        {name:'Identity',               trigger:'Trust Layer'},
        {name:'The Waiting Struggle',   trigger:'Empathy Lock / Mirror Moment'},
        {name:'The Start Declaration',  trigger:'Open Loop'}
      ],
      triggers: ['Audience Signal','Empathy Lock','Mirror Moment','Contrast Shift','Trust Layer','Open Loop','Relationship Primer']
    },
    L2: {
      label: 'Video 1 of 7: The Origin Signal',
      title: "Let's Start With Why You're Here",
      body: "You're about to build your first expert script. This is Video 1 of 7, where you step out from behind what you know and let people see why your voice belongs in the conversation. You do not need a business, clients, or a polished public identity. You need real experience, something you care about, and the willingness to begin.",
      result: 'Recognition',
      framework: [
        {name:'Hook',                     trigger:'Audience Signal'},
        {name:'Expertise',                trigger:'Trust Layer'},
        {name:'The Market Gap',           trigger:'Empathy Lock / Mirror Moment'},
        {name:'The Solution Declaration', trigger:'Open Loop'}
      ],
      triggers: ['Audience Signal','Empathy Lock','Mirror Moment','Contrast Shift','Trust Layer','Open Loop','Relationship Primer']
    }
  },
  2: {
    L1: {
      label: "Video 2 of 7: Here's Who I Am",
      title: 'Let Them Meet The Real You',
      body: "Before people care where your story goes, they need to know the person living it. Share the background that shaped you, something people may not expect, and the thing you naturally keep caring about. You are not explaining the lesson yet. You are giving them a human reason to stay.",
      result: 'Recognition',
      framework: [
        {name:'Hook',                 trigger:'Pattern Interrupt'},
        {name:'Your Background',      trigger:'Human Context'},
        {name:'The Unexpected Detail',trigger:'Identity Contrast'},
        {name:'What You Care About',  trigger:'Recognition'}
      ],
      triggers: ['Pattern Interrupt','Human Context','Identity Contrast','Recognition','Curiosity']
    },
    L2: {
      label: 'Video 2 of 7: Before I Knew What It Was',
      title: 'Let Them Meet The Person You Were',
      body: "Let people see what normal life looked like, what quietly pulled against it, and why staying with the identity you already understood felt like the reasonable choice. This chapter is about being recognized, not being impressive.",
      result: 'Recognition',
      framework: [
        {name:'The Unexpected Detail', trigger:'Pattern Interrupt'},
        {name:'The Ordinary Life',     trigger:'Human Context'},
        {name:'The Unclaimed Ability', trigger:'Recognition'},
        {name:'Why You Stayed',        trigger:'Unresolved Refusal'}
      ],
      triggers: ['Pattern Interrupt','Human Context','Recognition','Identity Tension','Unresolved Refusal']
    }
  },
  3: {
    L1: {
      label: 'Video 3 of 7: What I Used To Think Was True',
      title: 'Show Them What Changed Your Mind',
      body: "Start with something you used to think was true and let the audience watch the old idea stop making sense. The script will build the realization from the experience and cost you describe, so the new truth feels discovered instead of announced.",
      result: 'Insight',
      framework: [
        {name:'Hook',                             trigger:'Pattern Break'},
        {name:'The Struggle Story',               trigger:'Discovery Arc'},
        {name:'The "Aha" Moment',                 trigger:'Cognitive Reframe'},
        {name:'The Cost of Staying Invisible',    trigger:'Cost Revelation / Simplicity Signal'}
      ],
      triggers: ['Pattern Break','Discovery Arc','Cognitive Reframe','The "Aha" Transfer','Cost Revelation','Simplicity Signal','Authority Anchor']
    },
    L2: {
      label: 'Video 3 of 7: What I See Differently',
      title: 'Show What Made The Old Idea Break',
      body: "Let the audience watch something you once accepted stop matching what you could see. The script will build one unresolved contradiction through the story, then reveal the first useful professional lens only after the evidence earns it.",
      result: 'Insight',
      framework: [
        {name:'Hook',                     trigger:'Pattern Break'},
        {name:'The Familiar Explanation',  trigger:'Familiar Model'},
        {name:'The Evidence It Could Not Explain', trigger:'Cognitive Dissonance'},
        {name:'The First New Lens',        trigger:'Cognitive Reframe'}
      ],
      triggers: ['Pattern Break','Cognitive Dissonance','Cognitive Reframe','The "Aha" Transfer','Simplicity Signal']
    }
  },
  4: {
    L1: {
      label: "Video 4 of 7: When The Insight Met Reality",
      title: 'Show What Happened When You Lived It',
      body: "Your first realization now has to survive real life. Show what you did differently, the situations that tested it, what began working, and what those wins made you believe. Leave the unresolved pressure visible without jumping ahead to the fall or the larger lesson.",
      result: 'Trust',
      framework: [
        {name:'The Changed Action', trigger:'Behavioral Proof'},
        {name:'The Real Tests',     trigger:'Escalating Resistance'},
        {name:'The Partial Win',    trigger:'Earned Confidence'},
        {name:'The Unseen Limit',   trigger:'Unresolved Tension'}
      ],
      triggers: ['Behavioral Proof','Escalating Resistance','Earned Confidence','Unresolved Tension','Midpoint Orientation']
    },
    L2: {
      label: 'Video 4 of 7: Before I Knew It Would Work',
      title: 'Show The Choice You Made Without Proof',
      body: "Show what you tried after the first realization, why the old way still looked tempting, and what you chose while the result remained uncertain. The first meaningful sign belongs at the end, where it gives the audience hope without turning your experience into a lesson.",
      result: 'Trust',
      framework: [
        {name:'The New Lens In Practice', trigger:'Behavioral Proof'},
        {name:'The Old Way Still Winning', trigger:'Human Temptation'},
        {name:'The Choice Before Proof', trigger:'Character In Action'},
        {name:'The First Meaningful Result', trigger:'Earned Hope'}
      ],
      triggers: ['Behavioral Proof','Human Temptation','Character In Action','Earned Hope','Midpoint Pull']
    }
  },
  5: {
    L1: {
      label: 'Video 5 of 7: The Hardest Part',
      title: 'Tell The Fall That Almost Ruined You',
      body: "Return to the larger story you have been telling. This is the failure or loss that felt capable of destroying your life, identity, future, or reason to continue. Your own choice or blind spot helped cause it, every way back seemed to fail, and recovery did not feel guaranteed. Do not give the lesson yet.",
      result: 'Trust',
      framework: [
        {name:'Evidence Of Defeat', trigger:'Charged Evidence'},
        {name:'Your Responsibility',trigger:'Causal Responsibility'},
        {name:'The Actual Loss',    trigger:'Human Stakes'},
        {name:'The Failed Recovery',trigger:'Unresolved Tension'}
      ],
      triggers: ['Charged Evidence','Causal Responsibility','Human Stakes','Failed Recovery','Ethical Bridge']
    },
    L2: {
      label: 'Video 5 of 7: The Hardest Part',
      title: 'Tell The Failure That Nearly Ended It',
      body: "Return to the larger work, craft, calling, or expertise story you have been telling. This is not another difficult attempt. Something real was lost, broken, ended, or seemed impossible to restore. Your own decision or blind spot helped cause it, what you knew did not save you, and every attempted way back failed. Do not give the lesson yet.",
      result: 'Trust',
      framework: [
        {name:'Evidence Of Defeat', trigger:'Charged Evidence'},
        {name:'Your Responsibility',trigger:'Causal Responsibility'},
        {name:'The Actual Loss',    trigger:'Professional Stakes'},
        {name:'The Failed Recovery',trigger:'Unresolved Tension'}
      ],
      triggers: ['Charged Evidence','Causal Responsibility','Professional Stakes','Failed Recovery','Ethical Bridge']
    }
  },
  6: {
    L1: {
      label: 'Video 6 of 7: What I See Differently Now',
      title: 'Share The Bigger Realization',
      body: "Now reveal what only became clear after the hardest part. This second realization must be earned by that experience, but it does not have to connect to the first realization. Show the aftermath, the understanding it produced, and what became different because you lived it.",
      result: 'Authority',
      framework: [
        {name:'Hook',                  trigger:'Earned Reversal'},
        {name:'How It Became Clear',   trigger:'Discovery Arc'},
        {name:'The Bigger Realization',trigger:'Cognitive Reframe'},
        {name:'What Changed',          trigger:'Simplicity Signal'}
      ],
      triggers: ['Earned Reversal','Discovery Arc','Cognitive Reframe','Aha Transfer','Cost Revelation','Simplicity Signal','Natural Invitation']
    },
    L2: {
      label: 'Video 6 of 7: The Counterintuitive Truth',
      title: 'Name The Larger Truth You Actually Live',
      body: "Reveal the significant way you live or work that common sense would reject, then ground it in the experience or repeated evidence that made it impossible for you to dismiss. That source may come from the fall, an earlier realization, or a different part of your life. The audience should leave with an earned lens rather than a slogan or pitch.",
      result: 'Earned Perspective',
      framework: [
        {name:'Hook',                  trigger:'Pattern Interrupt'},
        {name:'Contradicting Evidence',trigger:'Earned Conviction'},
        {name:'The Larger Truth',      trigger:'Cognitive Reframe'},
        {name:'Lived Practice',        trigger:'Experiential Authority'}
      ],
      triggers: ['Pattern Interrupt','Earned Conviction','Cognitive Reframe','Usable Lens','Observable Practice','Earned Perspective']
    }
  },
  7: {
    L1: {
      label: 'Video 7 of 7: What I Learned',
      title: 'Bring The Whole Journey Home',
      body: "The app will connect who you were, what challenged you, what the fall cost, what you eventually carried back, and who you are now. Your current example and unfinished flaw keep the return honest while the full journey gives the audience a reason to stay.",
      result: 'Loyalty',
      framework: [
        {name:'The Earlier Self',    trigger:'Full Circle Recognition'},
        {name:'The Connected Journey',trigger:'Narrative Satisfaction'},
        {name:'What You Carry Back',trigger:'Reciprocity'},
        {name:'What Remains',       trigger:'Honest Reflection'},
        {name:'The New Chapter',    trigger:'Unfolding Horizon'}
      ],
      triggers: ['Full Circle Loop','Narrative Satisfaction','New Normal Declaration','Reciprocity','Bridge to Forever','Authority Affirmation','Unfolding Horizon']
    },
    L2: {
      label: 'Video 7 of 7: What I Carry Forward',
      title: 'Return With What Only You Can Carry',
      body: "The app will connect the ordinary person you were, the beliefs that changed, the trial, the fall, and the larger truth you now carry. Your current proof and unresolved flaw keep the authority human while the full journey shows what makes your perspective worth following.",
      result: 'Loyalty',
      framework: [
        {name:'The Earlier Expert',         trigger:'Full Circle Recognition'},
        {name:'The Connected Journey',      trigger:'Narrative Satisfaction'},
        {name:'Your Earned Difference',     trigger:'Authority Through Experience'},
        {name:'What Remains',               trigger:'Honest Authority'},
        {name:'What Continues',             trigger:'Unfolding Horizon'}
      ],
      triggers: ['Full Circle Loop','Narrative Satisfaction','New Normal Declaration','Reciprocity','Bridge to Forever','Authority Affirmation','Unfolding Horizon']
    }
  }
};

const SIMPLE_VIDEO_INTROS = [
  'This first video tells people who you are and why you are starting. You do not have to sound confident. You only have to sound honest.',
  'This video helps people meet the person behind the story. Share what life was like before things began to change.',
  'This video shares something you used to believe and the moment it stopped feeling true.',
  'This video shows what you tried after your thinking changed. Tell us what happened in real life, even if it was not perfect.',
  'This video tells the hardest part of the story. Share only what feels safe, and keep the focus on what truly happened.',
  'This video shares the bigger lesson you earned from the hard part. Explain it the way you would explain it to one person who needs it.',
  'This final video brings the journey to today. Show who you are now, what is still unfinished, and where you are going next.'
];

const VIDEO_ORIENTATION = [
  { making:'A short introduction that tells people who you are and why you are starting.', share:'Be honest about what brought you here, what made posting hard, and why you are choosing to begin now.', next:'We will organize those thoughts into your opening script. You can change every word before filming.' },
  { making:'The beginning of your story, before the change happened.', share:'Show what everyday life looked like then and one detail that helps someone recognize the earlier version of you.', next:'We will turn that background into a clear story that helps viewers feel connected to you.' },
  { making:'The moment an old belief stopped making sense.', share:'Tell us what you used to believe, why it seemed true, and what happened that made you question it.', next:'We will shape the experience into a script that lets the viewer discover the new belief with you.' },
  { making:'The part where you tried something different in real life.', share:'Describe what you changed, what tested you, and the first sign that you might be moving in the right direction.', next:'We will organize the action and result without pretending everything was solved yet.' },
  { making:'The hardest chapter in the larger story.', share:'Share what happened, what it cost, and the part you played. You decide how personal to be, and you can skip this for now.', next:'We will handle the story carefully and stop before the recovery or lesson.' },
  { making:'The bigger truth you earned from the difficult experience.', share:'Explain what became clear afterward and how it changed the way you live, work, or see the world.', next:'We will turn that lesson into something useful without making it sound like a lecture.' },
  { making:'The ending of this chapter and the beginning of the next one.', share:'Show who you are now, what is still unfinished, and what you are moving toward.', next:'We will connect the full journey and give viewers a natural reason to stay with you.' }
];

const VIDEO_EASY_PROMPTS = {
  1: [
    null,
    { label: 'What should someone know about your background, what makes you unexpected, what you naturally care about, and what made staying the same feel safer?', hint: 'Share whatever feels most important. The AI will organize it into the story.', key: 'easyAnswer_v1' },
    { label: 'What is one thing you used to think was true that is not true?', hint: 'Explain how it shaped you, what made you question it, and why the old way of thinking matters.', key: 'easyAnswer_v2' },
    { label: 'After your first realization, what did you do differently and what happened when real life tested it?', hint: 'Describe the actions you changed, the situations that challenged you, what began working, what that success made you believe, and what still felt unresolved.', key: 'easyAnswer_v3' },
    { label: 'In the part of your life you have been discussing, what failure, loss, or period was so devastating that you thought it might ruin you or that you might never recover? What did you do, avoid, refuse to see, or get completely wrong that made it your fault?', hint: 'Tell us what collapsed, what you believed might be gone forever, and why you could not see a way back. Include what you tried afterward that still failed. Answer from who you were while it was happening, before you knew what you would eventually learn.', key: 'easyAnswer_v4' },
    { label: 'What larger truth did you discover only because you lived through that difficult experience?', hint: 'Describe what happened afterward that made it clear, what you changed because of it, and who may need the perspective you earned. It does not have to connect to your first realization.', key: 'easyAnswer_v5' },
    { label: 'What is one way you live or respond differently now, and what are you still working through?', hint: 'Use one current example. You do not need to recap the journey or explain the lesson. Include the direction you want to keep exploring if it feels clear.', key: 'easyAnswer_v6' }
  ],
  2: [
    null,
    { label: 'Before you treated this as expertise, what ability or interest kept showing up, and why did you refuse to take it seriously?', hint: 'Describe the ordinary work or life you were in, what other people might have valued before you did, and why staying where you were felt safer or more responsible.', key: 'easyAnswer_v1' },
    { label: 'What is one idea you used to accept about your work that you now strongly disagree with? Why did it make sense to you at the time, and what made the old idea stop fitting what you saw?', hint: 'Tell it like a journal entry. Include one concrete moment and who still pays the cost of the old idea. You do not need to explain the final lesson.', key: 'easyAnswer_v2' },
    { label: 'After that first change in how you saw things, what did you do differently before you knew whether it would work?', hint: 'Tell it like a journal entry. What made the old way tempting to return to, what did you choose anyway, and what small but meaningful result made continuing feel possible?', key: 'easyAnswer_v3' },
    { label: 'What is the worst failure in this part of your work or life, and what made you wonder whether you or what you were building would ever recover?', hint: 'Tell it as one honest journal entry. What happened, what part was your fault, what did you believe was gone for good, and what did you try afterward that still failed? End with what you believed at the lowest point, before the comeback or lesson.', key: 'easyAnswer_v4' },
    { label: 'What significant way of living or working do you follow that nearly everyone else considers counterintuitive or contrary to common sense?', hint: 'Describe the lived experience or repeated evidence that made you trust it, what you do differently because of it, and who may need that perspective. It may connect to the hardest part or your first realization, but neither connection is required.', key: 'easyAnswer_v5' },
    { label: 'What is one way you show up differently in your work or public voice now, and what are you still working through?', hint: 'Use one current example. You do not need to recap the journey, explain the lesson, or tell people why they should follow. Include the direction you want to keep exploring if it feels clear.', key: 'easyAnswer_v6' }
  ]
};

function getEasyPrompt(videoIdx, level) {
  const prompts = VIDEO_EASY_PROMPTS[Number(level) === 2 ? 2 : 1];
  return prompts[videoIdx] || null;
}

const videoPromptMode = {};
const VIDEO_ANSWER_KEY_PATTERN = /^(?:v[0-6]p\d+|v0decl|easyAnswer_v[1-6]|videoExtra_v[0-6])$/;
let videoAnswerSaveTimer = null;

function collectCurrentVideoAnswers() {
  const answers = {};
  Object.keys(state.videos || {}).forEach(key => {
    if (VIDEO_ANSWER_KEY_PATTERN.test(key) && typeof state.videos[key] === 'string') {
      answers[key] = state.videos[key];
    }
  });
  return answers;
}

function captureVideoAnswersByLevel() {
  if (!state.videoAnswersByLevel || typeof state.videoAnswersByLevel !== 'object') state.videoAnswersByLevel = {};
  const levelKey = String(state.level || 1);
  state.videoAnswersByLevel[levelKey] = Object.assign({}, state.videoAnswersByLevel[levelKey] || {}, collectCurrentVideoAnswers());
  return state.videoAnswersByLevel;
}

// Video 1 is written from these onboarding answers (videoOnePromptAnswers), so its screen edits them directly.
const VIDEO_ONE_SOURCE_FIELDS = new Set(['commitmentPainText', 'commitmentDesireText', 'firstVideoNote']);
function setVideoOneSource(field, value) {
  if (!VIDEO_ONE_SOURCE_FIELDS.has(field)) return;
  ensurePhase2()[field] = value;
  clearTimeout(videoAnswerSaveTimer);
  videoAnswerSaveTimer = setTimeout(saveProgress, 600);
}

function setVideoAnswer(key, value) {
  if (!VIDEO_ANSWER_KEY_PATTERN.test(key)) return;
  state.videos[key] = value;
  clearTimeout(videoAnswerSaveTimer);
  videoAnswerSaveTimer = setTimeout(saveProgress, 600);
}

const SCRIPT_LOADING_MSGS = [
  "The best video you'll make is the honest one.",
  "You don't need perfect. You need real.",
  "Every creator you admire hit record before they were ready.",
  "The script is the easy part. Pressing record is the brave part.",
  "People follow people who show up. You're showing up.",
  "Your voice is the thing no one else can replicate.",
  "The right viewer has been waiting for someone exactly like you.",
  "Done beats perfect every single time.",
  "One video changes nothing. Seven videos changes everything.",
  "You already know what to say. You just need to say it.",
  "The camera doesn't see your nerves. It sees your conviction.",
  "What you share today might be exactly what someone needs.",
  "Clarity comes from doing, not from thinking about doing.",
  "You're not performing. You're connecting.",
  "The version of you that posts this is who you're becoming.",
  "Starting is the hardest part. You already started.",
  "Your story is already inside you. This just helps you say it out loud.",
  "Every great series started with a single video. This is yours.",
];

function phase2ValueText(kind, value, customValue) {
  if (value === 'custom' && customValue) return customValue;
  const data = COMMITMENT_COPY[kind] || {};
  const cards = [].concat(data[1] || [], data[2] || []);
  const parts = String(value || '').split(',').map(v => v.trim()).filter(Boolean);
  if (parts.length > 1) {
    const texts = parts.map(part => {
      if (part === 'custom') return customValue || '';
      const match = cards.find(card => card.v === part);
      return match ? (match.full || match.t || part) : part;
    }).filter(Boolean);
    if (customValue && !parts.includes('custom')) texts.push(customValue);
    return texts.join(' ');
  }
  const found = cards.find(card => card.v === value);
  if (found) return found.full || found.t || value || '';
  return value || '';
}

function buildPhase2ContextLines() {
  const p2 = ensurePhase2();
  const lines = [];
  const custom = p2.custom || {};
  if (custom.blocker) lines.push('- Blocker in their own words: ' + custom.blocker);
  if (p2.contentIntentTitle) lines.push('- Content intent: ' + p2.contentIntentTitle);
  lines.push('- Context mode: ' + (p2.contentMode === 'extended' ? 'Extended' : 'Simple'));
  if (p2.audienceContext) lines.push('- Audience context: ' + p2.audienceContext);
  if (p2.messageContext) lines.push('- Desired audience reaction: ' + p2.messageContext);
  if (p2.firstScriptNotes) lines.push('- Extra first-script notes: ' + p2.firstScriptNotes);
  const pain = p2.commitmentPainText || phase2ValueText('pain', p2.commitmentPain, p2.commitmentPainCustom);
  const desire = p2.commitmentDesireText || phase2ValueText('desire', p2.commitmentDesire, p2.commitmentDesireCustom);
  if (pain) lines.push('- Pain content should help resolve: ' + pain);
  if (desire) lines.push('- Vision they want content to create: ' + desire);
  if (p2.commitmentDeclaration) lines.push('- Commitment declaration: ' + p2.commitmentDeclaration);
  if (p2.missionStatement) lines.push('- Dashboard mission statement: ' + p2.missionStatement);
  return lines;
}

const VIDEO_STORY_LABELS = {
  1: ['YOUR INTRODUCTION', 'HERE\'S WHO I AM', 'WHAT I USED TO THINK WAS TRUE', 'WHAT IT\'S ACTUALLY BEEN LIKE', 'THE HARDEST PART', 'WHAT I SEE DIFFERENTLY NOW', 'WHAT I LEARNED'],
  2: ['YOUR INTRODUCTION', 'HOW YOU GOT HERE', 'WHAT YOU SEE DIFFERENTLY', 'WHAT THE WORK LOOKS LIKE', 'THE HARDEST PART', 'WHAT THE HARDEST PART TAUGHT YOU', 'WHAT YOU CARRY FORWARD']
};

const LEVEL_2_STORY_BEATS = [
  // V1 — YOUR INTRODUCTION
  ['Empathy Lock: your specific flavor of why you have not been doing this',
   'Why Now: what made this attempt matter today instead of someday',
   'Who: the specific person you hope recognizes themselves in your story'],
  // V2 — YOUR ORIGIN / ORDINARY WORLD
  ['The Ordinary World: the concrete life you were living before anything changed',
   'The Hidden Thread: the interest, frustration, detour, or pattern you kept returning to',
   'The Identity Clue: why that detail may have mattered before you understood it',
   'The Refusal: what kept you from following the thread sooner'],
  // V3 — YOUR FIRST PROFESSIONAL REALIZATION (7-beat structure)
  ['The Familiar Model: what you believed before the evidence stopped fitting',
   'The Contradicting Scene: the experience or pattern the old belief could not explain',
   'Cognitive Dissonance: let both realities sit together before resolving them',
   'The First Epiphany: the bounded new lens revealed only after the evidence earns it',
   'The Human Cost: what the old belief quietly causes in a real life'],
  // V4 — THE WORK IN PUBLIC
  ['The First Lens: one brief reminder of what changed in Video 3',
   'The Recoverable Trial: where acting on that belief became uncomfortable',
   'The Temptation: why the familiar approach still looked safer or more successful',
   'The Uncertain Choice: what you did before knowing how it would turn out',
   'The Human Result: the limited sign that made continuing feel possible'],
  // V5 — THE HARDEST PART
  ['False Confidence: what you thought the first realization had solved',
   'The Collapse: the moment the failure became impossible to dismiss',
   'Your Responsibility: the decision, avoidance, or blind spot that caused or worsened it',
   'Apparent Permanent Loss: what seemed destroyed or over for good',
   'Failed Recovery: what you tried, why it failed, and why no way back was visible'],
  // V6 — THE LARGER PROFESSIONAL TRUTH
  ['The Common-Sense Model: the rule your experience refuses to support',
   'The Lived Evidence: one experience or repeated pattern that contradicts it',
   'Earned Dissonance: why the familiar explanation no longer works',
   'The Counterintuitive Truth: the larger lens revealed only in the conclusion',
   'The Observable Practice: how your choices show that you genuinely live it'],
  // V7 — WHAT YOU CARRY FORWARD
  ['Present Proof: one action that shows public ownership now',
   'One Callback: the earlier hesitation this action makes visible',
   'Honest Remainder: what remains difficult without erasing the change',
   'The Gift: the earned perspective another person can carry',
   'The Next Chapter: the relationship, direction, or work that opens from here'],
];

const VIDEO_STORY_BEATS = {
  1: [
    ['Empathy Lock: the specific reason you have not been posting',
     'Why Now: why you are doing this challenge now instead of continuing to wait'],
    ['Your Background: the part of your life that helps people understand you',
     'The Unexpected Detail: the part of you that complicates the obvious first impression',
     'What You Care About: what naturally keeps drawing your attention and why it matters'],
    ['What You Thought Was True: the old idea and how it shaped real choices',
     'What Made You Question It: the moment or evidence the old idea could not explain',
     'The First Realization: the new lens the audience reaches through your story',
     'Why It Matters: the quiet cost of continuing to think the old way'],
    ['The First Lens: the realization you began trying to live by',
     'The Recoverable Trial: the real situation that made the old way tempting again',
     'The Uncertain Choice: what you did without knowing whether it would work',
     'The Human Result: the small sign that made continuing feel possible',
     'What Remains Difficult: the pressure that has not disappeared'],
    ['False Confidence: what you thought the first realization had solved',
     'The Collapse: the moment the failure became impossible to dismiss',
     'Your Responsibility: the choice, avoidance, refusal, or blind spot that caused or worsened it',
     'Apparent Permanent Loss: what seemed destroyed or over for good',
     'Failed Recovery: what you tried, why it failed, and why no way back was visible'],
    ['What The Ordeal Exposed: the question or contradiction the fall left behind',
     'How It Became Clear: the aftermath that made the larger truth visible',
     'The Larger Realization: the hard-won meaning revealed only in the conclusion',
     'What Changed: the observable difference in your identity, choices, or life',
     'Who Needs It: the person this truth may help recognize themselves'],
    ['Present Proof: one action the earlier you would recognize as changed',
     'One Callback: the earlier struggle this action brings into focus',
     'What Remains: the unfinished or familiar part still present',
     'The Gift: the earned perspective another person can carry',
     'The Next Chapter: the direction that opens from here']
  ],
  2: LEVEL_2_STORY_BEATS
};





function populateRecap() {
  const p2 = ensurePhase2();
  const name = state.name || 'You';
  const level = state.level || 1;
  const miniMission = document.getElementById('recap-mini-mission');
  const emojiEl = document.getElementById('recap-level-emoji');
  const headingEl = document.getElementById('recap-hero-heading');
  const nameEl = document.getElementById('recap-level-name');
  const msgEl = document.getElementById('recap-level-message');

  if (miniMission) miniMission.innerHTML = '<span class="recap-mini-mission-label">Mission Statement:</span> ' + escapeHTML(cleanMissionText(p2.missionStatement || buildMissionFallback()));

  if (level === 1) {
    if (emojiEl) emojiEl.textContent = '⭐';
    if (headingEl) headingEl.innerHTML = name !== 'You'
      ? escapeHTML(name) + ", You're<br>The Hero of This Story."
      : "You're The Hero<br>of This Story.";
    if (nameEl) nameEl.textContent = 'LEVEL 1 - THE RELATABLE HERO';
    if (msgEl) msgEl.innerHTML = 'Your 7 videos are about <strong style="color:var(--cream)">you as a person</strong>: who you are, what you believe, and what you have lived through. No business required. No expertise needed. Just your voice, your story, and the willingness to show up.';
  } else {
    if (emojiEl) emojiEl.textContent = '🔥';
    if (headingEl) headingEl.innerHTML = name !== 'You'
      ? escapeHTML(name) + ", You're<br>The Hero of This Story."
      : "You're The Hero<br>of This Story.";
    if (nameEl) nameEl.textContent = 'LEVEL 2 - THE AUTHORITY SERIES';
    if (msgEl) msgEl.innerHTML = 'Your Hero’s Journey follows the <strong style="color:var(--cream)">experience that made your knowledge and perspective worth hearing</strong>. Your expertise matters because a real person had to live through something to earn it.';
  }

  p2.commitmentDeclaration = p2.commitmentDeclaration || buildCommitmentDeclaration();
}

// ── API SCRIPT ENGINE ────────────────────────────────

async function apiAuthorizationHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  try {
    const result = await _sb.auth.getSession();
    const token = result && result.data && result.data.session && result.data.session.access_token;
    if (token) headers.Authorization = 'Bearer ' + token;
  } catch(e) {}
  return headers;
}

async function callGenerationAPI(payload) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 150000);
  let response;
  try {
    response = await fetch('/api/generate', {
      method: 'POST',
      headers: await apiAuthorizationHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } catch(e) {
    if (e.name === 'AbortError') throw new Error('The request took too long and timed out. Please try again.');
    throw e;
  } finally {
    clearTimeout(timeoutId);
  }
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const error = new Error(err.error ? err.error : 'API error ' + response.status);
    error.code = err.code || '';
    throw error;
  }
  const data = await response.json();
  window._SIS_lastPromptVersion = data.promptVersion || '';
  window._SIS_lastMoment = data.moment ? String(data.moment).trim() : '';
  return data.content ? String(data.content).trim() : null;
}

async function generateValidatedScript(userMessage, level, video, mode, details) {
  const payload = Object.assign({
    mode: mode || 'script',
    userContext: userMessage,
    level,
    videoNumber: video
  }, details || {});
  const content = await callGenerationAPI(payload);
  return content;
}

const SCRIPT_RECOVERY_MESSAGES = [
  'Your story is almost ready. The writing room is giving it one more careful pass so it sounds like you, not a template.',
  'A first draft got a little tangled in the details. Your answers are safe, and a fresh take is one click away.',
  'The script is close. We held it back for one more polish pass so the story lands cleanly from beginning to end.',
  'Your story deserves better than a rushed draft. We are ready to take another swing with the same answers.',
  'The editor spotted something worth tightening. Give us one more pass and we will keep shaping the good stuff.'
];

function friendlyScriptRecoveryMessage(error) {
  const message = String(error && error.message || '').toLowerCase();
  if (message.includes('generated a lot in a short time')) {
    return 'You have made a lot of progress in a short stretch. Take a quick breather, then come back for the next script.';
  }
  if (message.includes('request took too long') || message.includes('timed out') || message.includes('did not respond')) {
    return 'The writing room took longer than expected. Your answers are saved, and a fresh pass is ready when you are.';
  }
  return SCRIPT_RECOVERY_MESSAGES[Math.floor(Math.random() * SCRIPT_RECOVERY_MESSAGES.length)];
}

// Parse [HOOK] / [OPEN LOOP] / [MEAT] / [CONCLUSION] / [CTA] sections from AI response
function parseScriptSections(scriptText) {
  if (window.SISPromptEngine) return SISPromptEngine.parseSections(scriptText);
  if (!scriptText) return null;
  const sections = { HOOK: '', 'OPEN LOOP': '', MEAT: '', CONCLUSION: '', CTA: '' };
  const sectionOrder = ['HOOK', 'OPEN LOOP', 'MEAT', 'CONCLUSION', 'CTA'];
  // Find each label and extract content between it and the next label (or end)
  for (let i = 0; i < sectionOrder.length; i++) {
    const label = sectionOrder[i];
    const tag = '[' + label + ']';
    const startIdx = scriptText.indexOf(tag);
    if (startIdx === -1) continue;
    const contentStart = startIdx + tag.length;
    // Find the next section tag
    let endIdx = scriptText.length;
    for (let j = i + 1; j < sectionOrder.length; j++) {
      const nextTag = '[' + sectionOrder[j] + ']';
      const nextIdx = scriptText.indexOf(nextTag, contentStart);
      if (nextIdx !== -1 && nextIdx < endIdx) endIdx = nextIdx;
    }
    sections[label] = scriptText.slice(contentStart, endIdx).trim();
  }
  // If no sections were parsed (AI didn't use format), return null to fall back
  const hasContent = Object.values(sections).some(v => v.length > 0);
  return hasContent ? sections : null;
}

// Build full script text from sections object
function sectionsToFullScript(sections) {
  if (!sections) return '';
  return ['HOOK', 'OPEN LOOP', 'MEAT', 'CONCLUSION', 'CTA']
    .filter(key => sections[key])
    .map(key => '[' + key + ']\n' + String(sections[key]).trim())
    .join('\n\n');
}

function finalScriptText(idx, rawScript, level) {
  const script = rawScript == null ? state.videos['script_v' + idx] || '' : rawScript;
  const activeLevel = Number(level || state.level || 1);
  if (!window.SISPromptEngine) return String(script).replace(/\[(HOOK|OPEN LOOP|MEAT|CONCLUSION|CTA)\]\s*/g, '').trim();
  return SISPromptEngine.canonicalScript(script, idx + 1, idx === 0 ? videoOneDeclaration(activeLevel) : '');
}

function archivedScriptText(collection, idx, level) {
  const scripts = collection || {};
  const raw = scripts['script_v' + idx] || '';
  if (idx !== 0 || !window.SISPromptEngine) return String(raw).replace(/\[(HOOK|OPEN LOOP|MEAT|CONCLUSION|CTA)\]\s*/g, '').trim();
  const declaration = Number(level) === 2
    ? videoOneDeclaration(2)
    : scripts.v0p0 || videoOneDeclaration(1);
  return SISPromptEngine.canonicalScript(raw, 1, declaration);
}

// Show feedback modal before regenerating — returns promise resolving to feedback string (or null if cancelled)
function showRegenModal(sectionKey) {
  return new Promise(function(resolve) {
    var overlay = document.getElementById('regen-modal-overlay');
    var textarea = document.getElementById('regen-modal-textarea');
    var title = document.getElementById('regen-modal-title');
    var submitBtn = document.getElementById('regen-modal-submit');
    var improveBtn = document.getElementById('regen-modal-improve');

    title.textContent = 'What would you like to change about the ' + sectionKey + '?';
    textarea.value = '';
    overlay.classList.add('show');
    setTimeout(function(){ textarea.focus(); }, 80);

    function cleanup() {
      overlay.classList.remove('show');
      submitBtn.onclick = null;
      improveBtn.onclick = null;
      overlay.onclick = null;
    }

    submitBtn.onclick = function() {
      var feedback = textarea.value.trim();
      cleanup();
      resolve(feedback || 'improve it');
    };

    improveBtn.onclick = function() {
      cleanup();
      resolve('improve it');
    };

    // Dismiss on backdrop click
    overlay.onclick = function(e) {
      if (e.target === overlay) { cleanup(); resolve(null); }
    };

    // Submit on Enter (Shift+Enter = newline)
    textarea.onkeydown = function(e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        var feedback = textarea.value.trim();
        cleanup();
        resolve(feedback || 'improve it');
      }
    };
  });
}

// Regenerate a single section of a script
async function regenerateSection(videoIdx, sectionKey, btnEl) {
  if (!requireUnlockedScript(videoIdx)) return;
  const editKey = 'script_v' + videoIdx;
  const sectionsKey = 'sections_v' + videoIdx;
  // Ask what they'd like to change before doing anything
  const regenFeedback = await showRegenModal(sectionKey);
  if (regenFeedback === null) return; // user dismissed modal
  if (!requireUnlockedScript(videoIdx)) return;

  await flushScriptEditSave(videoIdx);

  const originalText = btnEl ? btnEl.textContent : '';
  if (btnEl) { btnEl.textContent = '⏳ Regenerating...'; btnEl.disabled = true; }
  const sectionContainer = document.getElementById('sv-section-' + sectionKey.replace(' ', '-'));
  if (sectionContainer) sectionContainer.classList.add('is-regenerating');

  const level = state.level || 1;
  const videoNum = videoIdx + 1;
  const sections = state.videos[sectionsKey] || {};
  const currentScript = state.videos[editKey] || '';

  try {
    const newSectionText = await generateValidatedScript(
      buildAPIUserMessage(videoIdx),
      level,
      videoNum,
      'section',
      {
        sectionKey,
        existingScript: sectionsToFullScript(sections) || currentScript,
        feedback: regenFeedback
      }
    );
    if (!newSectionText) throw new Error('Empty response');
    if (isScriptLocked(videoIdx)) {
      if (btnEl) {
        btnEl.textContent = originalText;
        btnEl.disabled = true;
      }
      return;
    }

    // Update sections state
    const updatedSections = Object.assign({}, sections);
    updatedSections[sectionKey] = newSectionText.trim();
    state.videos[sectionsKey] = updatedSections;

    // Rebuild full script from updated sections
    state.videos[editKey] = sectionsToFullScript(updatedSections);

    // Also update the editor textarea if visible
    const editor = document.getElementById('script-editor');
    const finalContent = finalScriptText(videoIdx, state.videos[editKey], level);
    if (editor) editor.value = finalContent;

    // Update just this section's text in the guided view
    const sectionEl = document.getElementById('sv-section-text-' + sectionKey.replace(' ', '-'));
    if (sectionEl) sectionEl.textContent = newSectionText.trim();

    saveProgress();
    saveScriptEditToDb(videoNum, level, state.videos[editKey], finalContent);
    // Push undo snapshot after section regen — but do NOT call queueScriptSave
    // (new DB version is only created via Lock In or Delete & Start Over)
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(videoIdx);
    if (typeof flashSavedIndicator === 'function') flashSavedIndicator();
    if (btnEl) { btnEl.textContent = '✅ Done'; btnEl.disabled = false; setTimeout(() => { if (btnEl) btnEl.textContent = '↺ regenerate'; }, 2000); }
  } catch(err) {
    if (btnEl) { btnEl.textContent = '⚠️ Error'; btnEl.disabled = false; setTimeout(() => { if (btnEl) btnEl.textContent = originalText; }, 3000); }
    console.error('Regenerate section error:', err);
  } finally {
    if (sectionContainer) sectionContainer.classList.remove('is-regenerating');
  }
}

async function flushScriptEditSave(videoIdx) {
  if (scriptEditSaveTimer) {
    clearTimeout(scriptEditSaveTimer);
    scriptEditSaveTimer = null;
  }
  const script = state.videos['script_v' + videoIdx];
  if (!script || typeof saveScriptEditToDb !== 'function') return;
  const level = state.level || 1;
  await saveScriptEditToDb(videoIdx + 1, level, script, finalScriptText(videoIdx, script, level));
}

function showFullRegenerationStatus(kind, message, videoIdx) {
  const status = document.getElementById('sv-regeneration-status');
  const messageEl = document.getElementById('sv-regeneration-message');
  const retryBtn = document.getElementById('sv-regeneration-retry');
  if (!status || !messageEl || !retryBtn) return;
  status.hidden = false;
  status.dataset.video = String(videoIdx);
  status.classList.toggle('is-error', kind === 'error');
  messageEl.textContent = message;
  retryBtn.hidden = kind !== 'error';
  retryBtn.onclick = kind === 'error'
    ? () => regenerateFullScript(videoIdx, document.getElementById('sv-regen-full'))
    : null;
}

function clearFullRegenerationStatus(videoIdx) {
  const status = document.getElementById('sv-regeneration-status');
  const messageEl = document.getElementById('sv-regeneration-message');
  const retryBtn = document.getElementById('sv-regeneration-retry');
  if (!status) return;
  if (videoIdx != null && status.dataset.video !== String(videoIdx)) return;
  status.hidden = true;
  status.classList.remove('is-error');
  delete status.dataset.video;
  if (messageEl) messageEl.textContent = '';
  if (retryBtn) {
    retryBtn.hidden = true;
    retryBtn.onclick = null;
  }
}

// Regenerate the complete script while preserving the user's answers and prior script version.
async function regenerateFullScript(videoIdx, btnEl) {
  if (!requireUnlockedScript(videoIdx)) return;
  const editKey = 'script_v' + videoIdx;
  const sectionsKey = 'sections_v' + videoIdx;
  const regenFeedback = await showRegenModal('full script');
  if (regenFeedback === null) return;
  if (!requireUnlockedScript(videoIdx)) return;

  const originalText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.textContent = '⏳ Regenerating...';
    btnEl.disabled = true;
  }
  showFullRegenerationStatus(
    'working',
    'Writing a completely new script from your saved answers. Your current draft will stay here until the new one is ready.',
    videoIdx
  );
  const fullScriptElements = [
    document.getElementById('sv-beats'),
    document.getElementById('script-editor')
  ].filter(Boolean);
  fullScriptElements.forEach(element => element.classList.add('is-regenerating'));

  const level = state.level || 1;
  const videoNum = videoIdx + 1;
  const previousScript = String(state.videos[editKey] || '').trim();
  await flushScriptEditSave(videoIdx);
  if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(videoIdx);
  try {
    const script = await generateValidatedScript(
      buildAPIUserMessage(videoIdx),
      level,
      videoNum,
      'full-regeneration',
      {
        feedback: regenFeedback
      }
    );
    if (!script) throw new Error('Empty response');
    if (isScriptLocked(videoIdx)) {
      clearFullRegenerationStatus(videoIdx);
      if (btnEl) {
        btnEl.textContent = originalText;
        btnEl.disabled = true;
      }
      return;
    }
    if (String(script).trim() === previousScript) {
      throw new Error('The regeneration returned the unchanged draft, so it was not saved as a new script.');
    }

    const promptVersion = window._SIS_lastPromptVersion || '';
    const finalContent = finalScriptText(videoIdx, script, level);
    const parsedSections = parseScriptSections(script);
    state.videos[editKey] = script;
    if (parsedSections) state.videos[sectionsKey] = parsedSections;
    else delete state.videos[sectionsKey];
    state.videos['prompt_version_v' + videoIdx] = promptVersion;
    if (window._SIS_lastMoment) {
      state.videos['moment_v' + videoIdx] = window._SIS_lastMoment;
      delete state.videos['momentEdited_v' + videoIdx];
    }
    saveProgress();

    // Inserting a new script preserves the earlier version and lets the database mark this one current.
    queueScriptSave(videoNum, level, script, finalContent, promptVersion);
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(videoIdx);
    if (typeof logEvent === 'function') {
      logEvent('script_regenerated', {
        video_number: videoNum,
        level,
        scope: 'full_script',
        prompt_version: promptVersion || null
      });
    }

    _doShowScriptView(videoIdx);
    showFullRegenerationStatus(
      'success',
      'Your fresh script is ready. The previous draft is still available with Undo.',
      videoIdx
    );
    if (btnEl) {
      btnEl.textContent = '✓ Fresh Script Ready';
      btnEl.disabled = false;
      setTimeout(() => {
        if (btnEl) btnEl.textContent = originalText;
      }, 3000);
    }
    if (typeof flashSavedIndicator === 'function') flashSavedIndicator();
  } catch (err) {
    const errText = err && err.message ? err.message : String(err);
    if (btnEl) {
      btnEl.textContent = '⚠️ Try Again';
      btnEl.disabled = false;
    }
    showFullRegenerationStatus(
      'error',
      friendlyScriptRecoveryMessage(err) + ' Your previous script was preserved and has not been presented as a new draft.',
      videoIdx
    );
    console.error('Regenerate full script error:', errText);
    if (typeof logEvent === 'function') {
      logEvent('script_regeneration_failed', {
        video_number: videoNum,
        level,
        scope: 'full_script',
        error: errText,
        error_code: err && err.code || null
      });
    }
  } finally {
    fullScriptElements.forEach(element => element.classList.remove('is-regenerating'));
  }
}

function videoOneDeclaration(level) {
  const name = state.name || '';
  if (Number(level) === 2) {
    const saved = String(state.videos.v0decl || '');
    if (saved) {
      return saved.replace(" These 7 videos are how I'm establishing myself as a credible voice in my field, but", '');
    }
    return `For those of you who don't know me yet, my name is ${name}. I kinda never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me, some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of. I'm specifically doing this 7 Video Challenge because I have to share my knowledge, my experience, and my lived reality for the specific people I want to help before the world changes forever and I won't have the chance. I'm scared, I'm frustrated, I don't know how it's going to go, but I'm committed to finishing.`;
  }
  return state.videos.v0p0 || `Hi, my name is ${name}. I never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me... some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of.`;
}

function videoOnePromptAnswers(level) {
  const p2 = ensurePhase2();
  const answers = [
    { label:'Opening declaration (read-only)', value:videoOneDeclaration(level) },
    { label:"What has been making this hard", value:p2.commitmentPainText || phase2ValueText('pain', p2.commitmentPain, p2.commitmentPainCustom) || state.blocker || '' },
    { label:"What you are moving toward", value:p2.commitmentDesireText || phase2ValueText('desire', p2.commitmentDesire, p2.commitmentDesireCustom) || p2.commitmentDeclaration || '' }
  ];
  answers.push({ label:'Anything else they want to add', value:p2.firstVideoNote || p2.firstScriptNotes || '' });
  return answers;
}

function extendedPromptAnswers(videoDefinition) {
  const visible = (videoDefinition && videoDefinition.prompts || []).map(prompt => ({
    label: prompt.label.replace(/\s*___\s*$/, '').trim(),
    value: state.videos[prompt.key] || ''
  }));
  const legacy = (videoDefinition && videoDefinition.legacyPrompts || [])
    .map(prompt => ({
      label: prompt.label,
      value: state.videos[prompt.key] || ''
    }))
    .filter(answer => answer.value);
  return visible.concat(legacy);
}

function buildAPIUserMessage(videoIdx) {
  const level = state.level || 1;
  const video = videoIdx + 1;
  const p2 = ensurePhase2();
  const custom = p2.custom || {};
  const commitment = p2.commitmentDeclaration || buildCommitmentDeclaration();
  const postedLabel = formatMultiValue(p2.postedSelections && p2.postedSelections.length ? p2.postedSelections : state.posted, historyLabels, ' ');
  const blockerLabel = formatMultiValue(p2.blockers && p2.blockers.length ? p2.blockers : state.blocker, blockerLabels, ' ');
  const directionLabel = p2.storyDirections && p2.storyDirections.length
    ? p2.storyDirections.join(', ')
    : (p2.storyDirection || '');
  const onboardingLines = SISPromptEngine.buildOnboardingLines({
    name: state.name || '(not provided)',
    postingExperience: postedLabel || (state.posted === 'no' ? 'No, never' : state.posted || '(not provided)'),
    postingHistory: state.history ? (historyLabels[state.history] || state.history) : '',
    blocker: blockerLabel,
    customBlocker: custom.blocker || '',
    businessStage: state.business ? (businessLabels[state.business] || state.business) : '',
    contentIntent: p2.contentIntentTitle || p2.contentIntent || '',
    storyDirection: directionLabel,
    storyDiscoveryMode: p2.storyDiscoveryMode || '',
    contextMode: p2.contentMode === 'extended' ? 'Extended' : 'Simple',
    audienceContext: p2.audienceContext || '',
    messageContext: p2.messageContext || '',
    firstScriptNotes: p2.firstScriptNotes || '',
    commitmentPain: p2.commitmentPainText || phase2ValueText('pain', p2.commitmentPain, p2.commitmentPainCustom),
    commitmentDesire: p2.commitmentDesireText || phase2ValueText('desire', p2.commitmentDesire, p2.commitmentDesireCustom),
    commitment,
    missionStatement: p2.missionStatement || '',
    topic: state.topicFreewrite || '',
    knowledgeContext: p2.knowledgeContext || ''
  });

  const videos = getVideos();
  const previousVideos = [];
  for (let index = 0; index < videoIdx; index++) {
    const definition = videos[index];
    const easy = getEasyPrompt(index, level);
    const mode = index === 0 ? 'extended' : videoAnswerMode(index, level);
    const declaration = index === 0 ? videoOneDeclaration(level) : '';
    const rawScript = state.videos['script_v' + index] || '';
    previousVideos.push({
      video: index + 1,
      mode,
      easyAnswer: state.videos['videoExtra_v' + index] || (easy ? state.videos[easy.key] || '' : ''),
      answers: index === 0 ? videoOnePromptAnswers(level) : extendedPromptAnswers(definition),
      script: rawScript ? SISPromptEngine.canonicalScript(rawScript, index + 1, declaration) : ''
    });
  }

  const currentDefinition = videos[videoIdx];
  const currentEasy = getEasyPrompt(videoIdx, level);
  const currentMode = videoIdx === 0 ? 'extended' : videoAnswerMode(videoIdx, level);
  return SISPromptEngine.buildUserMessage({
    level,
    video,
    // David, 2026-11-06, restored 2026-11-14: Video 1 declares from the onboarding answers.
    // Part 1 of the story is background the planner may draw on, never the brief for this
    // video. Do not send it as Video 1's journey direction.
    onboardingLines: videoIdx === 0 && journeyDirectionFor(0, level)
      ? onboardingLines.concat('- Background from my outside story research (context only, not the subject of this video): ' + journeyDirectionFor(0, level))
      : onboardingLines,
    previousVideos,
    currentMode,
    currentEasyAnswer: state.videos['videoExtra_v' + videoIdx] || (currentEasy ? state.videos[currentEasy.key] || '' : ''),
    currentAnswers: videoIdx === 0 ? videoOnePromptAnswers(level) : extendedPromptAnswers(currentDefinition),
    currentJourneyDirection: videoIdx === 0 ? '' : journeyDirectionFor(videoIdx, level),
    nextPartEvent: videoIdx < 6 ? journeyDirectionFor(videoIdx + 1, level) : '',
    correctedMoment: state.videos['momentEdited_v' + videoIdx] ? (state.videos['moment_v' + videoIdx] || '') : ''
  });
}

// The detailed answers are sent whenever a video has any. Nothing ever switched a video
// to the mode that sent them, so answers typed under "more specific" were being dropped.
function videoAnswerMode(videoIdx, level) {
  const definition = (Number(level) === 2 ? level2Videos : level1Videos)[videoIdx];
  const answered = (definition && definition.prompts || []).some(prompt => String(state.videos[prompt.key] || '').trim());
  return answered ? 'extended' : getSavedVideoPromptMode(videoIdx, level);
}

// ── VIDEO DATA ────────────────────────────────────────
const level1Videos = [
  {
    title:"I'm Doing This",
    note:"These are pre-filled from your earlier answers. Edit anything that doesn't sound exactly like you, then generate your script.",
    beats:()=>compileMvoBeats(),
    compile:()=>compileMvoBeats().map(b=>b.text).join('\n\n'),
    prompts:[]
  },
  {
    title:"Here's Who I Am",
    note:"Let people meet the person behind the videos: where you came from, something they might not expect, and what naturally holds your attention. You do not need to explain what it all means yet.",
    prompts:[
      {label:"What part of your background or everyday life would help someone understand you better?",hint:"Choose one part of where you came from, what your life looked like, or an experience that left a mark. You do not need to tell your entire life story.",key:"v1p0",ph:"Share the part of your background that helps someone understand you."},
      {label:"What is something about you that people usually do not expect?",hint:"It could be an interest, habit, skill, obsession, contradiction, past chapter, or part of your personality that does not fit the obvious version of you.",key:"v1p1",ph:"Share something real about you that people may not expect."},
      {label:"What do you find yourself caring about, noticing, or returning to, even when nobody asks you to?",hint:"What gets your attention, bothers you, fascinates you, or makes you want to say something? Why does it matter to you personally?",key:"v1p2",ph:"Describe what naturally keeps drawing your attention and why you care."},
      // Phase 2, 2026-11-21: the chapter is Ordinary World and Refusal, and nothing asked for the refusal.
      {label:"What made staying the same feel safer than letting that part of you count for more?",hint:"Think about the moment you could have done more with it and did not. What did you tell yourself, and what did staying the same protect you from?",key:"v1p3",ph:"Describe the moment you kept it small and what that protected you from."}
    ],
    compile:v=>`The background that helps someone understand me: ${v.v1p0||'___'}. Something people do not expect about me: ${v.v1p1||'___'}. What I keep caring about or returning to: ${v.v1p2||'___'}. What made staying the same feel safer: ${v.v1p3||'___'}.`
  },
  {
    title:"What I Used To Think Was True",
    note:"Share one thing you used to think was true, the experience that made you question it, and why that old way of thinking matters. The script will shape the larger realization from your answers.",
    prompts:[
      {label:"What is one thing you used to think was true (that isn't true), and how did it shape the way you acted, waited, chose, or saw yourself?",hint:"Choose something that affected real decisions, not a minor opinion you happened to change.",key:"v2p0",ph:"Describe what you used to think was true and how it affected your life."},
      {label:"What experience, moment, or repeated pattern first made you question whether it was actually true?",hint:"If there was one clear moment, describe it. If the change happened gradually, describe the evidence that kept piling up.",key:"v2p1",ph:"Describe what made the old idea stop making sense."},
      {label:"What does continuing to think the old way quietly cost someone, and why do you care enough to say that aloud?",hint:"Name the honest consequence and why another person recognizing it matters to you.",key:"v2p2",ph:"Describe the cost of the old way of thinking and why you want to name it."}
    ],
    compile:v=>`What I used to think was true and how it shaped me: ${v.v2p0||'___'}. What made me question it: ${v.v2p1||'___'}. What the old way costs and why I care: ${v.v2p2||'___'}.`
  },
  {
    title:"When The Insight Met Reality",
    note:"Show what happened when you began living by the first realization. Stay with the real tests, partial wins, growing confidence, and the limit you could not see clearly yet.",
    prompts:[
      {label:"After the first realization you described, what did you actually do differently?",hint:"Choose a real action inside the main part of your life you are discussing. What choice, conversation, boundary, risk, habit, or response changed because you could no longer see things the old way?",key:"v3p0",ph:"Describe the first real action you changed after the realization."},
      {label:"What situations kept testing that new understanding, especially when returning to the old way would have been easier?",hint:"Describe the resistance, repeated problem, difficult choice, or imperfect attempt. Give us one or two moments we can picture rather than a general report of growth.",key:"v3p1",ph:"Describe the real situations that tested the new understanding."},
      {label:"What began working, and what did that success lead you to believe you now understood or could handle?",hint:"Name the partial win honestly. What changed enough to give you confidence, and what conclusion did you begin drawing from that success at the time?",key:"v3p2",ph:"Describe the partial win and the confidence it created."},
      {label:"What pressure, warning sign, or unresolved limit was still present even while things seemed to be working?",hint:"Stay with what you could see or feel then. Do not explain the later failure or the larger realization that eventually came from it.",key:"v3p3",ph:"Describe the unresolved limit beneath the progress."}
    ],
    compile:v=>`What I did differently after the first realization: ${v.v3p0||'___'}. The situations that tested it: ${v.v3p1||'___'}. What began working and what that success made me believe: ${v.v3p2||'___'}. The pressure, warning sign, or limit that still remained: ${v.v3p3||'___'}.`
  },
  {
    title:"The Hardest Part",
    note:"Now we are returning to the larger story you have been telling, not the experience of making these videos. This is the chapter where things went as badly as they could have gone. Choose the failure, loss, or period when you genuinely wondered whether you would recover. Do not tell us what you eventually learned or how everything worked out. Answer from who you were while it was happening, before you could see a way forward.",
    prompts:[
      {label:"Thinking about the main part of your life you have been discussing, what failure, loss, or period brought you closest to believing you might never recover?",hint:"Choose something that actually happened, rather than something you feared might happen. It could involve your work, money, family, health, identity, reputation, relationships, or the future you thought you were building. If there was not one dramatic event, describe the period when everything gradually fell apart.",key:"v4p0",ph:"Describe the failure, loss, or period when you thought you might not recover."},
      {label:"Take us to the moment you realized this was more than an ordinary setback. What had happened, and what made you think your life might not return to normal?",hint:"Give us something we can picture. Where were you? Who else was affected? What had just happened? What did you see, hear, lose, or finally understand that made the seriousness impossible to ignore?",key:"v4p4",ph:"Describe the moment the full seriousness became real."},
      {label:"Why was it your fault? What did you do, avoid, ignore, refuse to admit, or get completely wrong that caused the failure or made it worse?",hint:"You do not have to make yourself the villain. Look for the decision that was yours: the warning you ignored, the conversation you avoided, the risk you underestimated, the pattern you kept repeating, or the moment you knew better and continued anyway. Tell us what you should have done differently and why you did not do it.",key:"v4p1",ph:"Describe the decision, avoidance, or blind spot that was yours."},
      {label:"What did this failure take from you, and what did you believe might be permanently over because of it?",hint:"Go beyond saying it was difficult. What future disappeared? What relationship, livelihood, trust, identity, opportunity, belonging, confidence, or sense of purpose seemed impossible to restore? Why did that particular loss feel capable of ruining you?",key:"v4p2",ph:"Describe what seemed permanently lost and why it mattered so much."},
      {label:"What did you try afterward that still did not fix it, and what did you believe about yourself or your future when you could no longer see a way back?",hint:"Tell us about the attempted recovery that failed. What did you try to repair, replace, escape, prove, or force? What remained broken afterward? End before the realization or comeback. The next part of your story will deal with what eventually changed.",key:"v4p3",ph:"Describe the failed recovery and the lowest point before you could see a way forward."}
    ],
    compile:v=>`The failure, loss, or period when I thought I might not recover: ${v.v4p0||'___'}. The moment I realized this was more than a setback: ${v.v4p4||'___'}. Why it was my fault: ${v.v4p1||'___'}. What I believed might be permanently over: ${v.v4p2||'___'}. What I tried that failed and what I believed at the lowest point: ${v.v4p3||'___'}.`
  },
  {
    title:"What I See Differently Now",
    note:"Share the hard-won realization you discovered because you lived through the hardest part of your story. It may connect to the first realization, but it does not have to. It must grow from the ordeal rather than repeat an earlier lesson or introduce a separate opinion.",
    prompts:[
      {label:"After the hardest part was over, what did you eventually understand that you could not have understood before living through it?",hint:"Say it in your own words. It does not need to sound polished. Keep it rooted in what happened rather than a separate idea you already believed.",key:"v5p0",ph:"Describe what only became clear after you lived through the difficult experience."},
      {label:"What happened during the aftermath or rebuilding that made this understanding harder and harder to ignore?",hint:"Walk us through the evidence. What did you try, notice, lose, rebuild, stop doing, or finally do differently before the realization became clear?",key:"v5p1",ph:"Describe the aftermath evidence that brought the understanding into focus."},
      {label:"What did you actually change afterward that another person could see in your choices or life?",hint:"Choose a real action, boundary, standard, conversation, habit, or way of responding. The change can be imperfect or ongoing.",key:"v5p3",ph:"Describe one observable change you made afterward."},
      {label:"Who do you recognize in the place you were, and what do you wish they could see before repeating what happened to you?",hint:"Picture one specific person. What are they misreading, repeating, or blaming themselves for? Stay with the perspective you earned rather than turning it into advice.",key:"v5p4",ph:"Describe who needs this hard-won perspective and what it could help them recognize."}
    ],
    legacyPrompts:[
      {label:"Previously saved optional connection to the first realization",key:"v5p2"}
    ],
    compile:v=>`What only became clear after the difficult experience: ${v.v5p0||'___'}. The aftermath evidence that brought it into focus: ${v.v5p1||'___'}. The observable change I made afterward: ${v.v5p3||'___'}. Who needs this hard-won perspective and what it could help them recognize: ${v.v5p4||'___'}.${v.v5p2 ? ` Previously saved optional connection to the first realization, use only if it naturally fits: ${v.v5p2}.` : ''}`
  },
  {
    title:"What I Learned",
    note:"Give us the present-day evidence and the honest unfinished part. The app will connect the journey you already told, extract what you carry back, and bring the full story home without asking you to summarize it.",
    prompts:[
      {label:"What do you actually do differently now than the person at the beginning of this story?",hint:"Name one observable choice, behavior, boundary, conversation, habit, or way of showing up. You do not need to recap what taught you.",key:"v6p1",ph:"Describe one current action that shows what has genuinely changed."},
      {label:"What still feels unfinished, and what do you want to keep doing next?",hint:"Be honest about what has not been solved, then name a direction you want to keep exploring, practicing, building, or speaking about. It does not need to be a plan or pitch.",key:"v6p2",ph:"Describe the unfinished part and the direction you want to continue."}
    ],
    compile:v=>`What I visibly do differently now: ${v.v6p1||'___'}. What remains unfinished and the direction I want to continue: ${v.v6p2||'___'}.`
  }
];

const level2Videos = [
  {
    title:"I'm Doing This",
    note:"These are pre-filled from your earlier answers. Edit anything that doesn't sound exactly like you, then generate your script.",
    beats:()=>compileMvoBeats(),
    compile:()=>compileMvoBeats().map(b=>b.text).join('\n\n'),
    prompts:[]
  },
  {
    title:"Before I Knew What It Was",
    note:"Let people see what your everyday life felt like and why staying there made sense. You do not need to understand the deeper meaning yet. Just answer from what life felt like at the time.",
    prompts:[
      {label:"How did you get into this? Skip the polished professional answer. What is the real story of how you ended up knowing what you know?",hint:"Maybe it started accidentally. Maybe you were solving your own problem. Maybe someone else needed help and you became the person they kept coming back to. What was actually happening in your life when this began?",key:"v1p0",ph:"Tell the real story of how you first got into this."},
      {label:"What detour, wound, obsession, or unlikely chapter shaped the way you understand this work?",hint:"What happened during that part of your life? Give us one concrete detail that someone would never learn from your résumé or professional bio. You do not need to explain what it taught you.",key:"v1p1",ph:"Describe the unlikely chapter and one concrete detail."},
      {label:"What made you dismiss this, resist taking it seriously, or assume it could never become real work for you?",hint:"Answer from what you believed at the time. Why did it seem irrelevant, impractical, unprofessional, or too ordinary to count? What felt more sensible or responsible instead?",key:"v1p2",ph:"Describe why you dismissed it and what felt more sensible instead."}
    ],
    compile:v=>`The work or life I was in before I treated this as a path: ${v.v1p0||'___'}. The ability or thread that kept showing up: ${v.v1p1||'___'}. What I refused to claim and why staying where I was felt safer: ${v.v1p2||'___'}.`
  },
  {
    title:"What I See Differently",
    note:"Think of one idea you used to accept and the moment it stopped matching what you could see. You do not need a polished lesson. Just give us the real pieces.",
    prompts:[
      {label:"What is one idea people in your field tend to accept as true that you now strongly disagree with? Why did you used to think it was true?",hint:"Keep it to one assumption. Describe why it made sense at the time and how it shaped a decision, standard, habit, or way you judged your work.",key:"v2p0",ph:"Describe the idea you accepted, why it made sense then, and how it affected what you did."},
      {label:"Tell us about one moment when the old idea stopped matching what you were seeing.",hint:"Where were you? What happened? What concrete detail made the usual explanation feel incomplete? If it happened gradually, choose one moment that represents the pattern instead of summarizing the whole pattern.",key:"v2p1",ph:"Describe one moment when the old idea stopped fitting the evidence."},
      {label:"Who do you picture still living by the old idea, what does it cost them in real life, and what do you wish they could recognize sooner?",hint:"Think of one recognizable person. Show what they lose, postpone, waste, or blame themselves for, then say what you understand about their situation. Do not describe your current service, offer, or method.",key:"v2p3",ph:"Describe who still carries the old idea, what it costs them, and what you wish they could recognize sooner."}
    ],
    compile:v=>`The idea I accepted, why it made sense at the time, and how it shaped my actions: ${v.v2p0||'___'}. The moment the old idea stopped matching the evidence: ${v.v2p1||'___'}. Who still carries the old idea, what it costs them, and what I wish they could recognize sooner: ${v.v2p3||'___'}.`
  },
  {
    title:"What I Chose Before I Knew",
    note:"Think about the first time you tried to live by what you had started seeing differently. Tell us what you did, why returning to the old way was tempting, what you chose before you knew the result, and the first sign that made continuing feel possible.",
    prompts:[
      {label:"After you started seeing this differently, what did you actually try or do differently?",hint:"Take us to one real situation. What did you choose, say, make, stop, start, or handle differently before you knew whether it would help?",key:"v3p0",ph:"Describe what you tried and the situation where you tried it."},
      {label:"Tell us about a moment when the old way appeared to be working better than what you were trying.",hint:"What happened around you? What made stopping, hiding, copying someone else, or returning to the familiar choice feel tempting? Give us ordinary details we can picture.",key:"v3p1",ph:"Describe the moment the old way looked more rewarding and why it tempted you."},
      {label:"What did you choose to do while you still did not know whether it would work?",hint:"Stay inside that moment. What did you do next, and what made you continue without having proof that it was the right choice?",key:"v3p4",ph:"Describe what you chose while the result was still uncertain."},
      {label:"What small but meaningful result made you believe continuing might be worth it, and what did it make seem possible?",hint:"Give us something you could actually see, hear, finish, decide, or point to. Keep it honest and proportionate. This is the first reason for hope, not the worst moment or the final lesson.",key:"v3p2",ph:"Describe the first meaningful result and what it made seem possible."}
    ],
    compile:v=>`What I tried after I started seeing this differently: ${v.v3p0||'___'}. The moment the old way appeared to be working better and why it tempted me: ${v.v3p1||'___'}. What I chose while the result was still uncertain: ${v.v3p4||'___'}. The first meaningful result and what it made seem possible: ${v.v3p2||'___'}.`
  },
  {
    title:"The Hardest Part",
    note:"Return to the larger part of your work or life you have been discussing, not the experience of making these videos. Answer from who you were while things were falling apart. You do not need to understand the story or explain what it eventually taught you.",
    prompts:[
      {label:"Thinking about the part of your work or life you have been discussing, what is the worst thing that happened, the thing that made you wonder whether you or what you were building would ever recover?",hint:"It may have happened in one terrible moment or gradually. Tell us what happened, when you could no longer dismiss it as a rough patch, and what you believed had been lost for good.",key:"v4p0",ph:"Describe what happened and what you believed might never recover."},
      {label:"Looking back, what part of it was your fault?",hint:"What did you ignore, avoid, overestimate, refuse to admit, or continue doing after something felt wrong? Why did that choice make sense to you at the time?",key:"v4p1",ph:"Describe the choice, avoidance, or blind spot that was yours."},
      {label:"What did you try afterward, and what did you start believing when that failed too?",hint:"Describe what you tried to repair or replace, what remained broken, and the darkest thing you believed about yourself or your future. Stop before explaining the comeback or lesson.",key:"v4p3",ph:"Describe the failed recovery and what you believed at the lowest point."}
    ],
    legacyPrompts:[
      {label:"Previously saved detail about when the seriousness became undeniable",key:"v4p4"},
      {label:"Previously saved detail about what seemed permanently lost",key:"v4p2"}
    ],
    compile:v=>`What happened and what I believed might never recover: ${v.v4p0||'___'}. Why it was my fault: ${v.v4p1||'___'}. What I tried afterward and what I believed when it failed: ${v.v4p3||'___'}.${v.v4p4 ? ` Previously saved detail about when the seriousness became undeniable: ${v.v4p4}.` : ''}${v.v4p2 ? ` Previously saved detail about what seemed permanently lost: ${v.v4p2}.` : ''}`
  },
  {
    title:"What I Do That Defies Common Sense",
    note:"Share the more significant way of living or working that you follow even though most people consider it counterintuitive. Ground it in the experience or repeated evidence that made it real for you. It may connect to the hardest part or your first realization, but neither connection is required.",
    prompts:[
      {label:"What significant way of living or working do you follow that nearly everyone else considers counterintuitive or contrary to common sense?",hint:"Say the belief, standard, choice, or practice plainly. It should matter more to your life or work than a clever opinion and should be specific enough that another person could disagree with it.",key:"v5p0",ph:"Describe the counterintuitive truth or practice you genuinely live by."},
      {label:"What experience, repeated pattern, or evidence made you trust this even when other people did not?",hint:"Tell us what happened before explaining the meaning. This may come from the hardest part you just described, another experience, or a pattern you witnessed over time.",key:"v5p1",ph:"Describe the lived evidence that made this impossible for you to dismiss."},
      {label:"What do you actually do differently because you believe this?",hint:"Choose a visible action, boundary, standard, conversation, habit, or decision. Show that this is something you live by rather than an opinion you only say.",key:"v5p3",ph:"Describe one observable way this changes how you live or work."},
      {label:"Who do you recognize as still following the common-sense approach, and what do you wish they could see?",hint:"Picture one specific person. What are they misreading, repeating, or blaming themselves for? Stay with the perspective you earned rather than turning it into an offer.",key:"v5p4",ph:"Describe who needs this perspective and what it could help them recognize."}
    ],
    legacyPrompts:[
      {label:"Previously saved optional connection to the first realization",key:"v5p2"}
    ],
    compile:v=>`The counterintuitive truth or practice I genuinely live by: ${v.v5p0||'___'}. The lived evidence that made it impossible to dismiss: ${v.v5p1||'___'}. What I visibly do differently because of it: ${v.v5p3||'___'}. Who needs this perspective and what it could help them recognize: ${v.v5p4||'___'}.${v.v5p2 ? ` Previously saved optional connection to the first realization, use only if it naturally fits: ${v.v5p2}.` : ''}`
  },
  {
    title:"What I Carry Forward",
    note:"Give us the present-day evidence and the honest unfinished part. The app will connect the expert journey you already told, reveal what distinguishes your perspective, and bring the full story home without asking you to summarize it or explain why people should follow.",
    prompts:[
      {label:"What do you actually do differently now than the person at the beginning of this story?",hint:"Name one observable change in how you decide, communicate, practice, teach, create, lead, or allow yourself to be seen. You do not need to recap what taught you.",key:"v6p1",ph:"Describe one current action that shows what has genuinely changed in your work or public voice."},
      {label:"What still feels unfinished, and what do you want to keep doing next?",hint:"Be honest about the skill, support, courage, structure, experience, or tension that remains, then name a direction you want to keep exploring, practicing, building, or speaking about. It does not need to be a plan or pitch.",key:"v6p2",ph:"Describe the unfinished part and the direction you want to continue."}
    ],
    compile:v=>`What I visibly do differently now in my work or public voice: ${v.v6p1||'___'}. What remains unfinished and the direction I want to continue: ${v.v6p2||'___'}.`
  }
];

function getVideos(){ return Number(state.level) === 2 ? level2Videos : level1Videos; }

// ── VIDEO JOURNAL — TWO PHASE ─────────────────────────
// Phase A: prompts screen (screen-7)
// Phase B: generated editable script (screen-script)

function startVideos() {
  currentVideoIndex = 0;
  buildVideoDots('video-dots');
  buildVideoDots('script-dots');
  buildVideoDots('vi-dots');
  renderVideoPrompts(0);
  showScreen('screen-7');
  // sync currentIndex to screen-7 position
  currentIndex = screenOrder.indexOf('screen-7');
}

function buildVideoDots(containerId) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  wrap.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const d = document.createElement('div');
    const st = state.videoStatus[i];
    if (st === 'filmed') {
      d.className = 'vdot filmed';
      d.textContent = '✓';
    } else if (st === 'skipped') {
      d.className = 'vdot skipped';
      d.textContent = '✕';
    } else {
      d.className = 'vdot' + (i === 0 ? ' active' : '');
    }
    d.id = containerId + '-dot-' + i;
    wrap.appendChild(d);
  }
}

function updateDots(idx) {
  ['video-dots','script-dots','vi-dots'].forEach(cid => {
    for (let i = 0; i < 7; i++) {
      const d = document.getElementById(cid + '-dot-' + i);
      if (!d) continue;
      const st = state.videoStatus[i];
      if (st === 'filmed') {
        d.className = 'vdot filmed';
        d.textContent = '✓';
      } else if (st === 'skipped') {
        d.className = 'vdot skipped';
        d.textContent = '✕';
      } else if (i < idx) {
        d.className = 'vdot done';
        d.textContent = '';
      } else if (i === idx) {
        d.className = 'vdot active';
        d.textContent = '';
      } else {
        d.className = 'vdot';
        d.textContent = '';
      }
    }
  });
  document.getElementById('video-eyebrow').textContent = `Video ${idx+1} of 7: Journal Prompts`;
  document.getElementById('script-eyebrow').textContent = `Video ${idx+1} of 7: Your Script`;
}

// ── EASY PROMPT — single journal question per video (Easy mode) ──

// Per-video prompt mode: 'easy' or 'extended'

function getSavedVideoPromptMode(idx, level) {
  const levelKey = String(level || state.level || 1);
  const memoryKey = levelKey + ':' + String(idx);
  if (videoPromptMode[memoryKey] === 'easy' || videoPromptMode[memoryKey] === 'extended') return videoPromptMode[memoryKey];
  const p2 = ensurePhase2();
  const levelModes = p2.videoPromptModesByLevel && p2.videoPromptModesByLevel[levelKey];
  const saved = levelModes && levelModes[String(idx)];
  if (saved === 'easy' || saved === 'extended') return saved;
  return 'easy';
}

function setVideoPromptMode(idx, mode) {
  const p2 = ensurePhase2();
  if (!p2.videoPromptModesByLevel || typeof p2.videoPromptModesByLevel !== 'object') p2.videoPromptModesByLevel = {};
  const levelKey = String(state.level || 1);
  videoPromptMode[levelKey + ':' + String(idx)] = mode;
  if (!p2.videoPromptModesByLevel[levelKey]) p2.videoPromptModesByLevel[levelKey] = {};
  p2.videoPromptModesByLevel[levelKey][String(idx)] = mode;
  saveProgress();
  const easyBtn = document.getElementById('prompt-easy-btn-' + idx);
  const extBtn = document.getElementById('prompt-ext-btn-' + idx);
  const easySection = document.getElementById('prompt-easy-section-' + idx);
  const extSection = document.getElementById('prompt-ext-section-' + idx);
  if (easyBtn) easyBtn.classList.toggle('active', mode === 'easy');
  if (extBtn) extBtn.classList.toggle('active', mode === 'extended');
  if (easySection) easySection.style.display = mode === 'easy' ? '' : 'none';
  if (extSection) extSection.style.display = mode === 'extended' ? '' : 'none';
}

// ── PHASE A: PROMPTS ──────────────────────────────────
function renderVideoPrompts(idx) {
  currentVideoIndex = idx;
  if (typeof logEvent === 'function') {
    logEvent('prompt_screen_viewed', {
      video_number: idx + 1,
      level: state.level || 1
    });
  }
  updateDots(idx);
  renderVideoTracker('prompts');
  const videos = getVideos();
  const v = videos[idx];
  const container = document.getElementById('video-journal-content');

  container.classList.add('slide-out');
  setTimeout(() => {
    container.classList.remove('slide-out');
    container.innerHTML = '';
    _buildPromptsContent(container, v, idx);
    container.classList.add('slide-in');
    setTimeout(() => container.classList.remove('slide-in'), 300);
  }, 220);
}

function _buildPromptsContent(container, v, idx) {
  const card = document.createElement('div');
  card.className = 'journal-card';

  let promptsHTML = '';
  if (v.beats) {
    // V1 — show editable prompts pre-filled from MVO answers
    const sv = state.videos;
    const level = state.level || 1;
    const q2 = state.mvoQ2 || {};
    const q3 = state.mvoQ3 || {};
    const q4 = state.mvoQ4 || {};
    // Build the intro declaration (read-only for V1)
    const introDeclaration = `Hi, my name is ${state.name || '(your name)'}. I never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me... some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of.`;

    // Level 2 declaration (for The Heroic Leader)
    const l2Declaration = `For those of you who don't know me yet, my name is ${state.name || '(your name)'}. I kinda never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me, some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of. I'm specifically doing this 7 Video Challenge because I have to share my knowledge, my experience, and my lived reality for the specific people I want to help before the world changes forever and I won't have the chance. I'm scared, I'm frustrated, I don't know how it's going to go, but I'm committed to finishing.`;

    // Phase 2, 2026-11-21: this screen shows and edits the answers Video 1 is actually
    // written from (videoOnePromptAnswers). It used to show three questions from a retired
    // onboarding, and edits made here never reached the script.
    const videoOneSources = videoOnePromptAnswers(level);
    const v0Prompts = [
      {key:'v0p1', field:'commitmentPainText', label:"What has been making this hard",
       hint:'Edit it until it sounds like the way you would actually say it.',
       def: videoOneSources[1] ? videoOneSources[1].value : ''},
      {key:'v0p2', field:'commitmentDesireText', label:"What you are moving toward",
       hint:'What you want this to lead to. Adjust it to sound like you.',
       def: videoOneSources[2] ? videoOneSources[2].value : ''},
      {key:'v0p4', field:'firstVideoNote', label:"Anything else you'd like to add?",
       hint:'Optional: a detail, a trait, or anything that would help the first video sound like you.',
       def: videoOneSources[3] ? videoOneSources[3].value : ''}
    ];

    if (level === 1) {
      // Read-only declaration at top + editable fields below
      promptsHTML = `
        <div class="input-group">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <label class="input-label" style="margin-bottom:0;">Your opening declaration</label>
            <span style="font-size:10px;color:var(--muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:4px;letter-spacing:.06em;">READ ONLY</span>
          </div>
          <span class="input-hint" style="font-size:10px;opacity:0.65;">Pre-filled from your onboarding. You can edit on the next page.</span>
          <div style="background:rgba(45,212,191,0.06);border:1px solid rgba(45,212,191,0.18);border-radius:10px;padding:12px 14px;font-size:14px;color:var(--soft);line-height:1.7;margin-top:6px;font-style:italic;">"${introDeclaration}"</div>
        </div>` +
        v0Prompts.map(p => `
          <div class="input-group">
            <label class="input-label">${p.label}</label>
            <span class="input-hint" style="font-size:10px;opacity:0.65;">${p.hint}</span>
            <textarea class="text-input" rows="2" placeholder="e.g. I have a background in healthcare but I've never talked about it on camera. Mention that I'm nervous but committed"
              oninput="setVideoOneSource('${p.field}', this.value)">${escapeHTML(p.def || '')}</textarea>
          </div>`).join('');
      // Also store the declaration in state so API can use it
      if (!sv.v0p0) sv.v0p0 = introDeclaration;
    } else {
      // Level 2: Read-only declaration + editable fields
      promptsHTML = `
        <div class="input-group">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <label class="input-label" style="margin-bottom:0;">Your Heroic Leader declaration</label>
            <span style="font-size:10px;color:var(--muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:4px;letter-spacing:.06em;">READ ONLY</span>
          </div>
          <span class="input-hint" style="font-size:10px;opacity:0.65;">Pre-filled from your onboarding. You can edit on the next page.</span>
          <div style="background:rgba(45,212,191,0.06);border:1px solid rgba(45,212,191,0.18);border-radius:10px;padding:12px 14px;font-size:14px;color:var(--soft);line-height:1.7;margin-top:6px;font-style:italic;">"${l2Declaration}"</div>
        </div>` +
        v0Prompts.map(p => {
          const val = p.def || '';
          if (p.key === 'v0p4') {
            // "Anything else" stays editable — feeds the API but user can add freely
            return `
          <div class="input-group">
            <label class="input-label">${p.label}</label>
            <span class="input-hint" style="font-size:10px;opacity:0.65;">${p.hint}</span>
            <textarea class="text-input" rows="2" placeholder="Add any extra context, a story, or anything else for the AI..."
              oninput="setVideoOneSource('${p.field}', this.value)">${escapeHTML(p.def || '')}</textarea>
          </div>`;
          } else {
            // Pre-filled answers — read-only display, editable on next page
            return `
          <div class="input-group">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <label class="input-label" style="margin-bottom:0;">${p.label}</label>
              <span style="font-size:10px;color:var(--muted);background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:4px;letter-spacing:.06em;">PRE-FILLED</span>
            </div>
            <span class="input-hint" style="font-size:10px;opacity:0.65;">${p.hint}</span>
            <div style="background:rgba(45,212,191,0.04);border:1px solid rgba(45,212,191,0.15);border-radius:10px;padding:12px 14px;font-size:14px;color:var(--soft);line-height:1.7;margin-top:6px;">${val || '<em style="color:var(--muted);font-style:italic;">Not provided. You can add on the next page.</em>'}</div>
          </div>`;
          }
        }).join('');
      // Store declaration in a dedicated key — NOT v0p0 (which feeds the beats/village logic)
      if (!sv.v0decl || sv.v0decl.includes("These 7 videos are how I'm establishing myself as a credible voice in my field")) {
        sv.v0decl = l2Declaration;
      }
    }
  } else if (v.prebuilt) {
    // show the pre-written script right on the prompts screen
    const prebuiltScript = v.script();
    promptsHTML = `
      <div class="info-box" style="margin-bottom:16px;">
        ✅ This one is already written for you — no prompts needed.
      </div>
      <div class="script-box">
        <div class="script-label">Your Script, Ready to Go</div>
        <div class="script-text">"${prebuiltScript}"</div>
      </div>`;
  } else {
    const hasNotes = v.prompts.some(p => String(state.videos[p.key] || '').trim());
    const extHTML = `
      <details class="simple-details"${hasNotes ? ' open' : ''}>
        <summary>${hasNotes ? 'Your Story Notes For This Video' : 'Help Me Make This More Specific'}</summary>
        <p class="input-hint">${hasNotes ? 'Your script is written from these. Change anything that is not right, or make it more yours.' : 'These questions are optional. Use them only when you want to give the script more detail.'}</p>
        <div class="answer-help-row">
          <button class="answer-help-trigger" type="button" onclick="openAnswerHelp(${idx},'extended')">Use My AI To Help</button>
        </div>` + v.prompts.map(p => `
      <div class="input-group">
        <label class="input-label">${p.label}</label>
        <span class="input-hint">${p.hint}</span>
        <textarea class="text-input" rows="${hasNotes ? journeyAnswerRows(state.videos[p.key]) : 2}" placeholder="${p.ph}"
          oninput="setVideoAnswer('${p.key}', this.value)">${escapeHTML(state.videos[p.key] || '')}</textarea>
      </div>`).join('') + '</details>';
    promptsHTML = `
      <div class="input-group">
        <label class="input-label">Anything else you want this video to include? <span style="opacity:.7;">Optional</span></label>
        <span class="input-hint">Add a detail, example, feeling, or exact phrase. Leave this blank if your story answer already says enough.</span>
        <textarea class="text-input" rows="4" placeholder="Add anything else here."
          oninput="setVideoAnswer('videoExtra_v${idx}', this.value)">${escapeHTML(state.videos['videoExtra_v' + idx] || '')}</textarea>
      </div>${extHTML}`;
  }

  const journeyDirection = journeyDirectionFor(idx);
  const journeyDirectionHTML = `
    <section class="journey-direction-card">
      <div class="journey-direction-top">
        <div>
          <div class="journey-direction-label">The story part we are using</div>
          <div class="journey-direction-copy">${journeyDirection ? escapeHTML(journeyDirection) : '<em>You skipped this part earlier. Add it now, use AI to help, or continue and we will use what you already shared.</em>'}</div>
        </div>
        <button type="button" onclick="editJourneyDirection(${idx})">${journeyDirection ? 'Edit' : 'Answer Now'}</button>
      </div>
    </section>`;

  card.innerHTML = `
    <div class="journal-header">
      <div class="video-badge">VIDEO ${idx+1}</div>
      <div class="video-title-text">${v.title}</div>
    </div>
    <div class="video-note">${v.note}</div>
    ${journeyDirectionHTML}
    ${promptsHTML}
  `;
  container.appendChild(card);

  // Generate Script button
  const btnWrap = document.createElement('div');
  btnWrap.className = 'btn-row';
  btnWrap.style.cssText = 'flex-direction:column;align-items:flex-start;';

  const genBtn = document.createElement('button');
  genBtn.className = 'btn-primary';
  genBtn.style.fontSize = '20px';
  genBtn.textContent = v.prebuilt ? '✨ Edit & Personalize This Script' : '✨ Generate My Script';
  genBtn.onclick = () => {
    window._SIS_log && _SIS_log('genBtn:click', {idx});
    showScriptView(idx);
  };
  btnWrap.appendChild(genBtn);

  const skipGenBtn = document.createElement('button');
  skipGenBtn.className = 'btn-skip';
  skipGenBtn.style.cssText = 'font-size:16px;margin-top:4px;';
  skipGenBtn.textContent = idx < 6 ? 'Skip for now, next video →' : 'Skip, see my full plan →';
  skipGenBtn.onclick = () => afterFilmed(idx, 'skipped');
  btnWrap.appendChild(skipGenBtn);

  if (idx > 0) {
    const backBtn = document.createElement('button');
    backBtn.className = 'btn-back';
    backBtn.style.marginTop = '10px';
    backBtn.textContent = '← Previous Video';
    backBtn.onclick = () => {
      const prevIdx = idx - 1;
      currentVideoIndex = prevIdx;
      if (state.videos['script_v' + prevIdx]) {
        // Previous video has a script — go to the script view
        editingFromPlan = false;
        showScriptView(prevIdx, true);
      } else {
        // No script yet — go to that video's prompts
        showScreen('screen-7');
        currentIndex = screenOrder.indexOf('screen-7');
        renderVideoPrompts(prevIdx);
        window.scrollTo(0, 0);
      }
    };
    btnWrap.appendChild(backBtn);
  }

  // Skip to end — always shown
  const skipEnd = document.createElement('button');
  skipEnd.className = 'btn-to-dashboard';
  skipEnd.style.cssText = 'margin-top:14px;';
  skipEnd.textContent = '→ Dashboard';
  skipEnd.onclick = () => skipToEnd();
  btnWrap.appendChild(skipEnd);

  container.appendChild(btnWrap);
}

// ── PHASE B: GENERATED SCRIPT ─────────────────────────

// ── LOADING MESSAGE BANK ──────────────────────────────
const SCRIPT_LOADING_PROCESS_LABELS = [
  { at: 0, text: 'Reading your answers...' },
  { at: 7000, text: 'Finding the story beneath them...' },
  { at: 16000, text: 'Mapping the emotional turn...' },
  { at: 28000, text: 'Writing the heart of the script...' },
  { at: 43000, text: 'Building the curiosity gap...' },
  { at: 59000, text: 'Auditioning scroll-stopping hooks...' },
  { at: 77000, text: 'Checking voice and continuity...' },
  { at: 100000, text: 'Giving the final lines one more pass...' }
];

const LOADING_MESSAGES_BANK = [
  "I used to think the people who posted every day were just more confident than me.",
  "Turns out they weren't. They just had something to say before they hit record.",
  "The embarrassment you feel before pressing record? That's not weakness. That's evidence you care.",
  "The hardest video to make is always the first one. After that, it just feels normal.",
  "Nobody starts with an audience. They start with a decision to show up anyway.",
  "You don't need to be an expert. You need to be honest. Those are not the same thing.",
  "The person watching your video isn't judging you. They're quietly hoping you'll say something real.",
  "Perfectionism isn't about quality. It's about fear wearing a very convincing costume.",
  "The version of you that films this is already more than the version that was waiting.",
  "Content that sounds polished gets scrolled past. Content that sounds real gets saved.",
  "Your story doesn't need an audience to be worth telling. But an audience needs your story.",
  "You've been having this conversation in your head for a while. It's time to have it on camera.",
  "The gap between 'I'm not ready' and 'I'm doing it anyway' is exactly one video.",
  "Most people are waiting for permission. You're already past that part.",
  "Something you say in the next 7 videos is going to change how someone sees themselves.",
  "The people who need to hear this don't need it to be perfect. They need it to be true.",
  "Every person you admire started with a video nobody watched. That's not a problem. That's the process.",
  "The thing stopping you from hitting record isn't ability. It's the lie that you're not ready yet.",
  "One authentic video does more work than a hundred polished posts.",
  "You've been workshopping this in your head long enough. Say it out loud.",
  "The person who needs to hear your story the most is exactly one scroll away.",
  "Vulnerability isn't weakness on camera. It's the thing that makes people stay.",
  "Real doesn't mean raw and messy. Real means you mean it.",
  "You're not making content. You're starting a conversation that might change someone's week.",
  "The biggest mistake isn't posting the wrong thing. It's never posting at all.",
  "Confidence on camera isn't something you build before you film. It's something you build by filming.",
  "The algorithm doesn't pick you. Your honesty does.",
  "A small audience paying close attention is worth more than a big audience half-listening.",
  "Your hesitation has a name. It's called caring. And it means you're doing this right.",
  "The people who follow you eventually are looking for someone exactly like you. Right now.",
  "Not every video has to be your best. Every video has to be yours.",
  "There is a version of this story only you can tell. That's not a cliché. It's literally true.",
  "The camera captures what you say. The edit captures what you mean. Your audience hears what they need.",
  "You've talked yourself out of posting a hundred times. This time, let the script do the talking.",
  "Showing up without an audience takes more courage than showing up to one. That's the rep you're building.",
  "The feeling before filming isn't something you overcome. It's something you do it anyway through.",
  "Your first video is not a performance. It's a handshake with the person watching.",
  "The gap between who you are and who you think you need to be to post? That gap is imaginary.",
  "No one is watching and critiquing you the way you're watching and critiquing yourself.",
  "The people who feel most seen by your content are the ones quietly thinking 'finally, someone said it.'",
  "You know something that took you years to learn. There's someone who needs to learn it in 90 seconds.",
  "The content that changes people isn't the most produced. It's the most honest.",
  "Every creator you respect has a video they're embarrassed by. They posted it anyway. That's why you know them.",
  "You don't have to be brave to hit record. You just have to be slightly more tired of waiting than you are afraid.",
  "The camera doesn't make you look different. It just makes you stop hiding.",
  "Seven videos from now, you'll look back at this moment and know exactly what it cost you to start.",
  "There's a version of you six videos from now who is deeply grateful you did this one.",
  "Some people have been waiting to hear from someone exactly like you for a very long time.",
  "The first video is the one that proves to yourself that you're someone who does this.",
  "You've already done the hard part: deciding. This part is just saying what you've already thought.",
  "Real connection doesn't come from a perfect take. It comes from a real one.",
  "The story you've been carrying around in your head is lighter after you say it out loud.",
  "You're not building an audience. You're finding the people who already needed you.",
  "The critics in your head are louder before filming than they ever are after.",
  "Ready is a myth. The people posting every day know that. You're about to know it too.",
  "There's no version of this that requires you to be someone you're not.",
  "The world has enough polished voices. It's almost out of honest ones.",
  "The reason you keep putting this off isn't lack of time. It's excess of fear. The script helps.",
  "Something you say offhand in one of these videos will be the exact thing someone screenshots and saves.",
  "You're not trying to go viral. You're trying to be found. Those are completely different goals.",
  "The hesitation you feel is proportional to how much this matters to you. Let that be fuel, not a stop sign.",
  "People don't remember perfect delivery. They remember when someone looked them in the eye through a screen.",
  "Your story is not too small. It's exactly the right size for the person who needs it.",
  "The best camera is the one you have. The best script is the one you're about to get.",
  "There's a reason you came this far in this app. Trust that reason. It knows something.",
  "Posting is not the scary part. Keeping your story to yourself forever is the scary part.",
  "You're going to film this, and it's going to feel awkward, and then it's going to be done, and that's the win.",
  "The only wrong version of this is the one you never made.",
  "The first take doesn't have to be good. It just has to prove that you can start.",
  "Something shifts the first time you see yourself saying something real on camera. Prepare for that.",
  "You have more than enough to say. The script is just the permission slip.",
  "The person scrolling right now who could use exactly what you're about to say — they're out there.",
  "You're building a record of who you were at this exact moment. That's worth something, with or without views.",
  "The difference between the people posting and the people watching is one decision. You're in the middle of making it.",
  "Your voice sounds different on camera than in your head. That's okay. That's actually the point.",
  "Nervousness and excitement feel identical in the body. You get to choose which story you tell yourself.",
  "Some of the best things ever put on camera looked terrible in the first second after filming.",
  "The idea that everyone is watching and judging you assumes you're way more interesting to strangers than you are. (You will be. But not yet.)",
  "The 7-video structure exists because starting is hard and finishing is hard. Everything in between is just momentum.",
  "You are exactly who you need to be to make this video. Future-you doesn't have to show up. Present-you does.",
  "The best thing about hitting record is that you can't un-do having done it.",
  "One year from now, the question isn't 'was the first video good?' It's 'did you make it?' Make it.",
  "The days you almost didn't do it are the ones that define the result. This is one of those days.",
  "There's a whole version of your story that only happens if you start right now.",
  "Nothing you've read, watched, or planned so far has moved things forward. This will.",
  "The people in your life who see your content will see you differently. Start with that.",
  "You're not posting for the algorithm. You're posting for the person who searches for exactly what you know.",
  "Every day you wait is a day someone else fills the space you were supposed to fill.",
  "Being afraid of how you look and pressing record anyway is one of the most human things you can do.",
  "Your message will land differently for everyone who hears it. That's a feature, not a bug.",
  "The version of you that films this is not the version that was waiting. That's a character arc. Lean in.",
  "Seven videos is not a lot. Seven videos is everything.",
];

let loadingAnimationTimers = [];

function stopLoadingAnimation() {
  loadingAnimationTimers.forEach(timer => clearTimeout(timer));
  loadingAnimationTimers = [];
}

function startLoadingAnimation() {
  stopLoadingAnimation();
  const ids = ['sl-ep1','sl-ep2','sl-ep3','sl-ep4','sl-ep5'];
  const epiphanyWrap = document.getElementById('script-loading-epiphany');
  const loadingLabel = document.getElementById('script-loading-label');
  if (epiphanyWrap) epiphanyWrap.style.display = '';

  SCRIPT_LOADING_PROCESS_LABELS.forEach(stage => {
    loadingAnimationTimers.push(setTimeout(() => {
      if (loadingLabel) loadingLabel.textContent = stage.text;
    }, stage.at));
  });

  function showCycle() {
    const bank = [...LOADING_MESSAGES_BANK];
    const picks = [];
    for (let i = 0; i < 4; i++) picks.push(bank.splice(Math.floor(Math.random() * bank.length), 1)[0]);

    ids.forEach((id, i) => {
      const line = document.getElementById(id);
      if (!line) return;
      line.textContent = i < 4 ? picks[i] : 'Still shaping your story...';
      line.classList.remove('visible');
    });

    const delays = [250, 1700, 3150, 4600, 6050];
    ids.forEach((id, i) => {
      loadingAnimationTimers.push(setTimeout(() => {
        const line = document.getElementById(id);
        if (line) line.classList.add('visible');
      }, delays[i]));
    });
    loadingAnimationTimers.push(setTimeout(showCycle, 8300));
  }

  showCycle();
}

let guestAccessVerified = false;
let guestGatePromise = null;

async function guestAccessConfig() {
  const response = await fetch('/api/guest-config', {
    headers: await apiAuthorizationHeaders()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The human check could not be prepared.');
  return data;
}

function waitForTurnstile() {
  return new Promise((resolve, reject) => {
    let checks = 0;
    const timer = setInterval(() => {
      checks += 1;
      if (window.turnstile) {
        clearInterval(timer);
        resolve(window.turnstile);
      } else if (checks > 50) {
        clearInterval(timer);
        reject(new Error('The human check did not load. Please refresh and try again.'));
      }
    }, 100);
  });
}

async function showGuestHumanCheck(siteKey) {
  if (guestGatePromise) return guestGatePromise;
  guestGatePromise = new Promise(async resolve => {
    const overlay = document.getElementById('guest-human-check');
    const widget = document.getElementById('guest-turnstile-widget');
    const errorEl = document.getElementById('guest-human-error');
    const cancel = document.getElementById('guest-human-cancel');
    let widgetId = null;

    function finish(result) {
      overlay.hidden = true;
      cancel.onclick = null;
      if (widgetId != null && window.turnstile) window.turnstile.remove(widgetId);
      widget.innerHTML = '';
      guestGatePromise = null;
      resolve(result);
    }

    try {
      overlay.hidden = false;
      errorEl.hidden = true;
      errorEl.textContent = '';
      cancel.onclick = () => finish(false);
      const turnstile = await waitForTurnstile();
      widgetId = turnstile.render(widget, {
        sitekey: siteKey,
        action: 'sis_guest_unlock',
        theme: document.body.classList.contains('light-mode') ? 'light' : 'dark',
        callback: async token => {
          try {
            const response = await fetch('/api/guest-verify', {
              method: 'POST',
              headers: await apiAuthorizationHeaders(),
              body: JSON.stringify({ token })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.verified) throw new Error(data.error || 'The human check did not complete.');
            guestAccessVerified = true;
            finish(true);
          } catch (error) {
            errorEl.textContent = error.message || 'Please try the check again.';
            errorEl.hidden = false;
            turnstile.reset(widgetId);
          }
        },
        'error-callback': () => {
          errorEl.textContent = 'The human check had trouble loading. Please try again.';
          errorEl.hidden = false;
        }
      });
    } catch (error) {
      errorEl.textContent = error.message || 'The human check could not load.';
      errorEl.hidden = false;
    }
  });
  return guestGatePromise;
}

async function ensureGuestCanGenerate(videoIdx) {
  if (videoIdx < 1 || guestAccessVerified || (typeof getCurrentUser === 'function' && getCurrentUser())) return true;
  const config = await guestAccessConfig();
  if (config.authenticated || config.verified) {
    guestAccessVerified = true;
    return true;
  }
  if (!config.siteKey) throw new Error('The human check is not configured yet.');
  return showGuestHumanCheck(config.siteKey);
}

async function showScriptView(idx, skipLoading) {
  const editKey = 'script_v' + idx;
  // If already has script — just show it (skip loading screen)
  if (skipLoading || (editingFromPlan && state.videos[editKey])) {
    _doShowScriptView(idx);
    return;
  }
  // Generate the script if it doesn't exist yet
  if (!state.videos[editKey]) {
    try {
      if (!(await ensureGuestCanGenerate(idx))) return;
    } catch (error) {
      alert(error.message || 'The human check could not be completed.');
      return;
    }
    const msgEl = document.getElementById('script-loading-msg');
    const loadingWrap = document.querySelector('#screen-script-loading .v1-loading-wrap');
    const loadingLabel = document.getElementById('script-loading-label');
    const errorSection = document.getElementById('script-error-section');
    const epiphanyWrap = document.getElementById('script-loading-epiphany');

    // Hide static msg, show epiphany animation
    if (msgEl) { msgEl.textContent = ''; msgEl.style.display = 'none'; }
    if (loadingLabel) loadingLabel.textContent = 'Writing your script...';
    if (loadingWrap) loadingWrap.style.display = '';
    if (errorSection) errorSection.style.display = 'none';
    showScreen('screen-script-loading');
    // Start rotating epiphany phrases from the bank
    startLoadingAnimation();

    try {
      window._SIS_log && _SIS_log('gen:start', {idx, level:state.level, mvoQ2:!!state.mvoQ2, topicFreewrite:!!state.topicFreewrite});
      if (typeof logEvent === 'function') {
        logEvent('script_generation_started', {
          video_number: idx + 1,
          level: state.level || 1
        });
      }
      const userMessage = buildAPIUserMessage(idx);
      window._SIS_log && _SIS_log('gen:built-message', {len: userMessage ? userMessage.length : 0});
      const level = state.level || 1;
      const video = idx + 1;
      const script = await generateValidatedScript(userMessage, level, video);
      stopLoadingAnimation();
      const promptVersion = window._SIS_lastPromptVersion || '';
      const finalContent = finalScriptText(idx, script, level);
      window._SIS_log && _SIS_log('gen:got-response', {len: script ? script.length : 0});
      state.videos[editKey] = script;
      state.videos['prompt_version_v' + idx] = promptVersion;
      if (window._SIS_lastMoment) {
        state.videos['moment_v' + idx] = window._SIS_lastMoment;
        delete state.videos['momentEdited_v' + idx];
      }
      saveProgress();
      trackSession();
      queueScriptSave(video, level, script, finalContent, promptVersion);
      if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(idx);
      if (typeof logEvent === 'function') logEvent('script_generated', {video_number: video, level, prompt_version: promptVersion || null});
      clearFullRegenerationStatus(idx);
      _doShowScriptView(idx);
      // Show the legacy verification gate only if the newer save-progress overlay never appeared.
      if (typeof getCurrentUser === 'function' && !getCurrentUser()) {
        if (idx === 0) {
          if (!hasSeenSaveProgressOverlay()) setTimeout(() => showVerifyGate(), 1200);
        } else {
          const toast = document.getElementById('verify-email-toast');
          if (toast) toast.style.display = 'flex';
        }
      }
    } catch(err) {
      stopLoadingAnimation();
      if (loadingWrap) loadingWrap.style.display = 'none';
      if (epiphanyWrap) epiphanyWrap.style.display = 'none';
      if (msgEl) { msgEl.textContent = ''; msgEl.style.display = ''; }
      if (errorSection) errorSection.style.display = '';
      const errorMsg = document.getElementById('script-error-msg');
      const retryBtn = document.getElementById('script-error-retry');
      const fallbackBtn = document.getElementById('script-error-fallback');
      const errText = err && err.message ? err.message : String(err);
      console.error('[SeenInSeven] Script generation error:', errText);
      if (typeof logEvent === 'function') {
        logEvent('script_failed', {
          video_number: idx + 1,
          level: state.level || 1,
          error: errText
        });
      }
      if (errorMsg) {
        errorMsg.textContent = friendlyScriptRecoveryMessage(err);
        errorMsg.style.whiteSpace = '';
        errorMsg.style.fontSize = '';
        errorMsg.style.textAlign = '';
      }
      if (retryBtn) retryBtn.onclick = () => showScriptView(idx);
      if (fallbackBtn) fallbackBtn.onclick = () => {
        const videos = getVideos();
        const v = videos[idx];
        if (v.compile) state.videos[editKey] = v.compile(state.videos);
        else if (v.beats) state.videos[editKey] = v.beats().map(b=>b.text).join('\n\n');
        if (typeof logEvent === 'function') {
          logEvent('template_fallback_used', {
            video_number: idx + 1,
            level: state.level || 1
          });
        }
        _doShowScriptView(idx);
      };
    }
    return;
  }

  // Script already exists — use motivational loading message
  const msgs = SCRIPT_LOADING_MSGS;
  const msg = msgs[Math.floor(Math.random() * msgs.length)];
  const msgEl = document.getElementById('script-loading-msg');
  const loadingWrap = document.querySelector('#screen-script-loading .v1-loading-wrap');
  const loadingLabel = document.getElementById('script-loading-label');
  const errorSection = document.getElementById('script-error-section');
  const epiphanyWrap = document.getElementById('script-loading-epiphany');
  if (msgEl) { msgEl.textContent = msg; msgEl.style.display = ''; }
  if (loadingWrap) loadingWrap.style.display = '';
  if (loadingLabel) loadingLabel.textContent = 'Building your script...';
  if (errorSection) errorSection.style.display = 'none';
  if (epiphanyWrap) epiphanyWrap.style.display = 'none';
  showScreen('screen-script-loading');
  setTimeout(() => _doShowScriptView(idx), 1000);
}

// Psychological rationale text per video (shown above guided view)
// Per-video label for the story section (replaces generic "MEAT")

// Per-video psychological sub-elements for the story section

const VIDEO_RATIONALE = {
  1: [
    'WHERE WE ARE: You are making the declaration and letting people see the real reason you have waited. The audience does not need confidence from you yet. They need honesty and a reason to believe you will finish the challenge.',
    'WHERE WE ARE: Let people meet you before asking them to care about a lesson. Your background, an unexpected detail, and what naturally matters to you give the audience a human reason to recognize themselves and stay curious.',
    'WHERE WE ARE: One thing you used to think was true meets evidence it cannot explain. The audience should arrive at the new way of seeing it through your story, not because you lecture them.',
    'WHERE WE ARE: Your first realization is meeting real life now. Show the choices you changed, the situations that tested them, the partial wins that built confidence, and the limit you could not see clearly yet.',
    'WHERE WE ARE: This is the lowest point in the larger story you have been telling: the failure or loss that felt capable of ruining your life, identity, future, or reason to continue. Your own choice or blind spot helped cause it, and recovery did not feel guaranteed. Stay inside what you believed then. The next video deals with the way back and what you eventually understood.',
    'WHERE WE ARE: The difficult chapter has finally produced a hard-won realization. Show how the aftermath made it clear and what genuinely changed because of it. It may connect to the first realization, but that relationship is optional.',
    'WHERE WE ARE: Bring the complete journey home. Let people understand who you were, what challenged you, what the fall cost, what you carried back, and who you are now. The unfinished human part keeps the return honest while the larger truth becomes a gift to someone who recognizes the earlier struggle.'
  ],
  2: [
    'WHERE WE ARE: You are making the declaration and letting people see the gap between what you know privately and what you have been willing to own publicly. The audience needs quiet confidence, honest hesitation, and a reason to believe you will finish.',
    'WHERE WE ARE: Let people see the ordinary life, unclaimed ability, and refusal that came before you treated this as expertise. The viewer can recognize its value before you do, but this chapter cannot explain what it eventually became.',
    'WHERE WE ARE: A familiar professional belief meets lived evidence it cannot explain. Let the audience feel that cognitive dissonance through one story, then reveal the first useful lens only in the conclusion.',
    'WHERE WE ARE: You are trying to live by the first realization before you know whether it will work. Show why the old way still looked tempting, what you chose while the result was uncertain, and the first meaningful sign that made continuing feel possible. This is a recoverable trial, not the devastating fall.',
    'WHERE WE ARE: This is the one-way door in the larger work, craft, calling, or expertise story. Something real was lost, broken, ended, or seemed impossible to restore. Your own decision or blind spot helped cause it, attempted recovery failed, and you could not see a way back. This is different in kind from the recoverable pressure in the previous video.',
    'WHERE WE ARE: The difficult experience has produced a hard-won professional truth. Show how the aftermath earned it, what changed in your work, and what useful lens another person can carry away. It may connect to the first realization, but that relationship is optional.',
    'WHERE WE ARE: Bring the complete expert journey home. Let people understand the ordinary person and private knowledge, the realizations and trial, the fall, the larger truth, and the guide who returned. Show what this path uniquely lets you carry while keeping the unfinished human part visible.'
  ]
};

function setVideoMoment(idx, value) {
  if (!state.videos) state.videos = {};
  state.videos['moment_v' + idx] = String(value || '').slice(0, 2000);
  state.videos['momentEdited_v' + idx] = true;
  saveProgress();
}

function _doShowScriptView(idx) {
  window._SIS_log && _SIS_log('_doShowScriptView', {idx, hasScript: !!(state.videos && state.videos['script_v'+idx])});
  try {
    _doShowScriptViewInner(idx);
  } catch(e) {
    console.error('[SeenInSeven] _doShowScriptView threw at video ' + idx + ': ' + e.message + ' | ' + (e.stack||'').split('\n')[1]);
    showScreen('screen-script');
    currentIndex = screenOrder.indexOf('screen-script');
  }
}

function _doShowScriptViewInner(idx) {
  const regenerationStatus = document.getElementById('sv-regeneration-status');
  if (regenerationStatus && regenerationStatus.dataset.video !== String(idx)) {
    regenerationStatus.hidden = true;
  }
  const videos = getVideos();
  const v = videos[idx];
  if (!v) { console.error('[SeenInSeven] _doShowScriptView: no video at idx ' + idx + ' (videos.length=' + videos.length + ')'); return; }

  // compile fallback script from beats/compile
  let compiled = '';
  if (v.beats) {
    compiled = v.beats().map(b=>b.text).join('\n\n');
  } else if (v.compile) {
    compiled = v.compile(state.videos);
  }

  // For V1: get declaration text to inject between OPEN LOOP and MEAT in the output
  const isV1 = idx === 0;
  const declText = isV1 ? videoOneDeclaration(state.level || 1) : '';

  // store the edited script (keyed so edits persist per video)
  const editKey = 'script_v' + idx;
  const sectionsKey = 'sections_v' + idx;
  const scriptIsLocked = isScriptLocked(idx);

  // If we have an AI script, try to parse it into sections
  if (state.videos[editKey]) {
    const existingSections = state.videos[sectionsKey];
    if (!existingSections) {
      // Try to parse for the first time
      const parsed = parseScriptSections(state.videos[editKey]);
      if (parsed) state.videos[sectionsKey] = parsed;
    }
  } else if (compiled) {
    state.videos[editKey] = compiled;
  }

  // populate the script screen
  window._SIS_log && _SIS_log('dsv:populate', {hasBadge: !!document.getElementById('sv-badge'), hasTitle: !!document.getElementById('sv-title')});
  document.getElementById('sv-badge').textContent = 'VIDEO ' + (idx + 1);
  document.getElementById('sv-title').textContent = v.title;

  // Set psychological rationale text
  const rationaleEl = document.getElementById('sv-rationale-text');
  const levelRationale = VIDEO_RATIONALE[state.level || 1] || VIDEO_RATIONALE[1];
  if (rationaleEl) rationaleEl.textContent = levelRationale[idx] || '';

  // Populate guided view (HOOK / OPEN LOOP / story section / CONCLUSION / CTA)
  const levelStoryLabels = VIDEO_STORY_LABELS[state.level || 1] || VIDEO_STORY_LABELS[1];
  const levelStoryBeats = VIDEO_STORY_BEATS[state.level || 1] || VIDEO_STORY_BEATS[1];
  const storyLabel = levelStoryLabels[idx] || 'YOUR STORY';
  const storyBeats = levelStoryBeats[idx] || [];
  const beatsEl = document.getElementById('sv-beats');
  if (beatsEl) {
    const sections = state.videos[sectionsKey];
    if (sections && (sections.HOOK || sections['OPEN LOOP'] || sections.MEAT || sections.CONCLUSION || sections.CTA)) {
      // AI-generated script with parsed sections — show sections with psychological labels
      const sectionDefs = [
        { key: 'HOOK',       label: 'HOOK',       desc: 'Stops the scroll in the first 7 words. Grabs attention before anything else.' },
        { key: 'OPEN LOOP',  label: 'OPEN LOOP',  desc: 'Creates tension or curiosity. Signals something important is coming.' },
        ...(isV1 && declText ? [{ key: 'DECLARATION', label: 'DECLARATION', desc: 'Your commitment, out loud. Say this close to verbatim. It signals trust and sets up everything that follows.', fixed: true, fixedText: declText }] : []),
        { key: 'MEAT',       label: storyLabel,    desc: null, beats: storyBeats },
        { key: 'CONCLUSION', label: 'CONCLUSION',  desc: 'Closes the thought with a turn, sharper meaning, or emotional landing.' },
        { key: 'CTA',        label: 'CTA',         desc: 'The direct next action. Gives the viewer a clear, story-specific reason to follow.' },
      ];
      const momentText = String(state.videos['moment_v' + idx] || '').trim();
      const momentHtml = momentText
        ? `<details class="sv-moment-box" style="margin-top:16px;padding:12px 14px;border:1px solid var(--border);border-radius:10px;">` +
          `<summary style="cursor:pointer;color:var(--teal);font-size:13px;font-weight:600;">Scene we built from your notes (click to check or fix)</summary>` +
          `<p style="font-size:12px;color:var(--muted);margin:8px 0;">If any place, person, or detail is inaccurate, fix it here before regenerating your script.</p>` +
          `<textarea id="sv-moment-input" class="journey-answer-input" rows="4" maxlength="2000" ${scriptIsLocked ? 'disabled' : ''} oninput="setVideoMoment(${idx}, this.value)">${escapeHTML(momentText)}</textarea>` +
          `</details>`
        : '';
      beatsEl.innerHTML = sectionDefs.map(s => {
        const safeKey = s.key.replace(' ', '-');
        if (s.fixed) {
          // Fixed (verbatim) section — no regenerate button, show declaration text directly
          const fixedHtml = (s.fixedText || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
          return `<div class="sv-beat">` +
            `<div class="sv-beat-label" style="display:flex;justify-content:space-between;align-items:center;">` +
            `<span>${s.label}</span>` +
            `<span style="font-size:11px;color:var(--muted);font-family:sans-serif;font-weight:400;letter-spacing:0.03em;">VERBATIM</span>` +
            `</div>` +
            (s.desc ? `<div class="sv-beat-desc">${s.desc}</div>` : '') +
            `<p class="sv-beat-text" id="sv-section-text-${safeKey}" style="white-space:pre-wrap;">${fixedHtml}</p>` +
            `</div>`;
        }
        const text = (sections[s.key] || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        const beatsHtml = (s.beats && s.beats.length)
          ? `<ul class="sv-psych-beats">${s.beats.map(b => `<li>${b}</li>`).join('')}</ul>`
          : (s.desc ? `<div class="sv-beat-desc">${s.desc}</div>` : '');
        return `<div class="sv-beat" id="sv-section-${safeKey}">` +
          `<div class="sv-beat-label" style="display:flex;justify-content:space-between;align-items:center;">` +
          `<span>${s.label}</span>` +
          `<button class="sv-regen-link" id="sv-regen-${safeKey}" onclick="regenerateSection(${idx},'${s.key}',this)" ${scriptIsLocked ? 'disabled aria-disabled="true" title="Unlock this script to regenerate a section"' : ''} style="background:none;border:none;cursor:${scriptIsLocked ? 'not-allowed' : 'pointer'};color:var(--teal);font-size:13px;padding:2px 6px;">↺ regenerate</button>` +
          `</div>` +
          beatsHtml +
          `<p class="sv-beat-text" id="sv-section-text-${safeKey}">${text || '<em style="color:var(--muted);font-style:italic;">Section not yet generated</em>'}</p>` +
          `</div>`;
      }).join('') + momentHtml;
    } else if (v.beats) {
      // V1 template fallback (compileMvoBeats)
      const beatsData = v.beats();
      beatsEl.innerHTML = beatsData.map(b => {
        const safeLabel = b.label.replace(/\s+/g,'-').toLowerCase();
        return `<div class="sv-beat">` +
          `<div class="sv-beat-label" style="display:flex;justify-content:space-between;align-items:center;">` +
          `<span>${b.label}</span>` +
          `</div>` +
          (b.desc ? `<div class="sv-beat-desc">${b.desc}</div>` : '') +
          `<p class="sv-beat-text">${b.text}</p>` +
          `</div>`;
      }).join('');
    } else {
      // Plain text fallback — split by paragraphs
      const txt = state.videos[editKey] || compiled;
      beatsEl.innerHTML = txt.split('\n\n').map(p =>
        `<p class="sv-beat-text" style="margin-bottom:20px;">${p.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>`
      ).join('');
    }
  }

  // Populate clean (editable) view — strip section labels, inject DECLARATION for V1
  const editor = document.getElementById('script-editor');
  if (editor) {
    const rawScript = state.videos[editKey] || '';
    const cleanScript = finalScriptText(idx, rawScript, state.level || 1);
    editor.value = cleanScript;
    editor.readOnly = scriptIsLocked;
    editor.setAttribute('aria-readonly', scriptIsLocked ? 'true' : 'false');
    editor.oninput = () => {
      if (!requireUnlockedScript(idx)) {
        editor.value = finalScriptText(idx, state.videos[editKey], state.level || 1);
        return;
      }
      state.videos[editKey] = editor.value;
      const reParsed = parseScriptSections(editor.value);
      if (reParsed) state.videos[sectionsKey] = reParsed;
      clearTimeout(scriptEditSaveTimer);
      scriptEditSaveTimer = setTimeout(() => {
        scriptEditSaveTimer = null;
        saveScriptEditToDb(idx + 1, state.level || 1, editor.value, editor.value);
        if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(idx);
        if (typeof flashSavedIndicator === 'function') flashSavedIndicator();
      }, 2000);
    };
  }

  // Default to guided view; scroll to top first
  window._SIS_log && _SIS_log('dsv:beats-rendered', {beatsLen: (document.getElementById('sv-beats')||{}).innerHTML ? document.getElementById('sv-beats').innerHTML.length : 0});
  window.scrollTo(0, 0);
  setScriptView('clean');
  // Update lock state UI and undo/redo buttons
  if (typeof _updateLockUI === 'function') _updateLockUI(idx);
  if (typeof _refreshUndoButtons === 'function') _refreshUndoButtons(idx);

  // wire up I Filmed It / Done Editing
  const filmedBtn = document.getElementById('btn-filmed-main');
  const skipBtn = document.getElementById('btn-filmed-skip');

  const alreadyFilmed = state.videoStatus[idx] === 'filmed';

  function _backToDashboard() {
    editingFromPlan = false;
    updateProgress('screen-script');
    buildPlan();
    showScreen('plan-screen');
    currentIndex = screenOrder.indexOf('plan-screen');
    window.scrollTo(0, 0);
  }

  if (editingFromPlan) {
    if (alreadyFilmed) {
      // Already filmed — just offer to go back, no status changes
      filmedBtn.textContent = '✅ Done, Back to Dashboard';
      filmedBtn.onclick = _backToDashboard;
      skipBtn.textContent = '← Back to Dashboard';
      skipBtn.onclick = _backToDashboard;
    } else {
      // Not yet filmed — offer to mark filmed or just return
      filmedBtn.textContent = '✅ Mark Filmed → Back to Dashboard';
      filmedBtn.onclick = () => {
        state.videoStatus[idx] = 'filmed';
        saveProgress();
        queueProgressSave(idx, state.level || 1, 'filmed');
        launchConfetti();
        _backToDashboard();
      };
      skipBtn.textContent = '← Back to Dashboard without filming';
      skipBtn.onclick = _backToDashboard;
    }
  } else {
    // Normal flow — filmed is handled by the checkbox, skip needs to be wired
    if (skipBtn) {
      skipBtn.style.display = 'block';
      skipBtn.textContent = idx < 6 ? 'Skip for now → Next Video' : 'Skip → See My Full Plan';
      skipBtn.onclick = () => afterFilmed(idx, 'skipped');
    }
  }

  // Video 1 first-time reveal: show Epiphany Bridge loading animation
  const isFirstV1 = idx === 0 && !state.videos['_v1_seen'];
  const loadingEl = document.getElementById('v1-loading');
  const mainContent = document.getElementById('script-main-content');

  if (isFirstV1) {
    state.videos['_v1_seen'] = true;
    if (loadingEl) loadingEl.style.display = 'block';
    if (mainContent) mainContent.style.display = 'none';

    showScreen('screen-script');
    currentIndex = screenOrder.indexOf('screen-script');
    updateDots(0);
    window.scrollTo(0, 0);

    // Stagger epiphany lines
    const ep1 = document.getElementById('ep1');
    const ep2 = document.getElementById('ep2');
    const ep3 = document.getElementById('ep3');
    [ep1, ep2, ep3].forEach(e => { if (e) e.classList.remove('visible'); });
    setTimeout(() => { if (ep1) ep1.classList.add('visible'); }, 350);
    setTimeout(() => { if (ep2) ep2.classList.add('visible'); }, 1000);
    setTimeout(() => { if (ep3) ep3.classList.add('visible'); }, 1700);

    setTimeout(() => {
      if (loadingEl) loadingEl.style.display = 'none';
      if (mainContent) mainContent.style.display = '';
      _addV1Tracker();
    }, 2500);
  } else {
    // Ensure loading is hidden and content visible for all other visits
    if (loadingEl) loadingEl.style.display = 'none';
    if (mainContent) mainContent.style.display = '';
    renderVideoTracker('script');
    showScreen('screen-script');
    currentIndex = screenOrder.indexOf('screen-script');
    updateDots(idx);
    window.scrollTo(0, 0);
  }

  // Reset feedback buttons for this video
  const upBtn   = document.getElementById('sv-fb-up');
  const downBtn = document.getElementById('sv-fb-down');
  const thanks  = document.getElementById('sv-fb-thanks');
  if (upBtn)   upBtn.className = 'fb-btn';
  if (downBtn) downBtn.className = 'fb-btn';
  if (thanks)  thanks.classList.remove('show');

  // Load previous versions (async — non-blocking)
  loadScriptVersions(idx);
}

function afterFilmed(idx, status) {
  // Record status ('filmed' or 'skipped')
  // Never downgrade a filmed video to skipped
  let shouldPersistStatus = false;
  if (status) {
    if (status === 'skipped' && state.videoStatus[idx] === 'filmed') {
      // Already filmed — don't overwrite, just navigate forward
    } else {
      state.videoStatus[idx] = status;
      shouldPersistStatus = true;
    }
    updateDots(idx + 1 < 7 ? idx + 1 : idx);
    saveProgress(); // persist after every video completion
    if (shouldPersistStatus && status === 'skipped' && typeof logEvent === 'function') {
      logEvent('video_skipped', {
        video_number: idx + 1,
        level: state.level || 1
      });
    }
    // Queue DB save — fires immediately if authenticated, deferred if not
    if (shouldPersistStatus) queueProgressSave(idx, state.level || 1, status);
  }

  if (idx < 6) {
    renderVideoIntro(idx + 2); // video numbers are 1-based, idx is 0-based; next video = idx+2
    showScreen('screen-video-intro');
    // screen-video-intro is used out-of-band for V2-7; park currentIndex at screen-7
    currentIndex = screenOrder.indexOf('screen-7');
    window.scrollTo(0, 0);
  } else {
    // Last video done — trigger level complete
    triggerLevelComplete();
    buildPlan();
    showScreen('plan-screen');
    currentIndex = screenOrder.indexOf('plan-screen');
    window.scrollTo(0, 0);
  }
}

function backFromVideoIntro() {
  if (currentPreviewVideoNum <= 1) {
    goToMvoScreen();
  } else {
    // Go back to the script screen for the previous video
    const prevIdx = currentPreviewVideoNum - 2;
    currentVideoIndex = prevIdx;
    showScriptView(prevIdx, true); // skip loading on back-navigation
  }
  window.scrollTo(0, 0);
}

// Skip a video directly from its preface screen
function skipFromPreface(idx) {
  afterFilmed(idx, 'skipped');
}

// ── VIDEO TRACKER ──────────────────────────────────────
function openTrackerScript(idx) {
  if (!state.videos['script_v' + idx]) return;
  saveProgress();
  currentVideoIndex = idx;
  _doShowScriptView(idx);
  window.scrollTo(0, 0);
}

function renderVideoTracker(context) {
  context = context || 'prompts';
  const videos = getVideos();
  const slots = ['tracker-slot-vi','tracker-slot-journal','tracker-slot-script'];
  const html = _buildTrackerHTML(videos, context);
  slots.forEach(sid => {
    const el = document.getElementById(sid);
    if (el) el.innerHTML = html;
  });
}

function _buildTrackerHTML(videos, context) {
  context = context || 'prompts';
  const labels = videos ? videos.map((v,i) => 'V'+(i+1)) : ['V1','V2','V3','V4','V5','V6','V7'];

  // Current level row (L2 gets glowing purple)
  const currentRow = labels.map((label, i) => {
    const st = state.videoStatus[i];
    const hasScript = !!state.videos['script_v' + i];
    const isLocked = hasScript && !!state.videos['locked_v' + i];
    let cls, status;

    if (st === 'filmed') {
      cls = 'vt-done'; status = '✓';
    } else if (isLocked) {
      cls = 'vt-locked-in'; status = '🔒';
    } else if (i === currentVideoIndex) {
      // Current video being worked on
      cls = 'vt-next';
      status = (context === 'preface') ? '→' : '↑';
    } else if (st === 'skipped' && hasScript) {
      cls = 'vt-ready'; status = '✎';
    } else if (st === 'skipped') {
      cls = 'vt-skipped'; status = '✕';
    } else if (hasScript) {
      cls = 'vt-ready'; status = '✎';
    } else if (context === 'script' && i === currentVideoIndex + 1) {
      cls = 'vt-locked'; status = '–';
    } else if (i < currentVideoIndex) {
      cls = 'vt-locked'; status = '–';
    } else {
      cls = 'vt-locked'; status = '–';
    }
    const l2Class = Number(state.level) === 2 ? ' vt-l2-item' : '';
    // A finished script opens from here. Future videos and the script on screen stay plain.
    if (hasScript && !(context === 'script' && i === currentVideoIndex)) {
      return `<button type="button" class="vt-item vt-link${l2Class} ${cls}" onclick="openTrackerScript(${i})" aria-label="Open the Video ${i + 1} script"><div class="vt-label">${label}</div><div class="vt-status">${status}</div></button>`;
    }
    return `<div class="vt-item${l2Class} ${cls}"><div class="vt-label">${label}</div><div class="vt-status">${status}</div></div>`;
  }).join('');

  // If Level 2 and we have L1 status, show L1 row above (grayed out)
  if (Number(state.level) === 2 && (
    journeyHasScripts(state.l1Videos) || Object.keys(state.l1VideoStatus || {}).length > 0
  )) {
    const l1Status = state.l1VideoStatus;
    const l1Row = labels.map((label, i) => {
      const st = l1Status[i];
      let cls, status;
      if (st === 'filmed') { cls = 'vt-done'; status = '✓'; }
      else if (st === 'skipped') { cls = 'vt-skipped'; status = '✕'; }
      else { cls = 'vt-locked'; status = '–'; }
      return `<div class="vt-item vt-l1-ghost ${cls}"><div class="vt-label">${label}</div><div class="vt-status">${status}</div></div>`;
    }).join('');
    return `<div class="vt-dual-wrap">` +
      `<div class="vt-row-label">L1</div><div class="vt-row">${l1Row}</div>` +
      `<div class="vt-row-label vt-l2-label">L2</div><div class="vt-row">${currentRow}</div>` +
      `</div>`;
  }

  return currentRow;
}

function triggerLevelComplete() {
  const wrap   = document.getElementById('progress-bar-wrap');
  const fill   = document.getElementById('progress-fill');
  const fillL2 = document.getElementById('progress-fill-l2');
  if (Number(state.level) === 2) {
    fill.style.width   = '100%';
    fillL2.style.width = '100%';
    fillL2.style.opacity = '1';
    maxProgressL2Pct = 100;
    wrap.classList.add('progress-l2-complete');
    wrap.classList.remove('progress-l1-complete');
    document.getElementById('progress-label').innerHTML =
      '<span class="progress-level-label l2">LEVEL 2 COMPLETE 🎉</span>';
    // Both levels complete — show dual-complete celebration overlay
    if (journeyFilmingComplete(state.l1VideoStatus)) {
      setTimeout(() => {
        const overlay = document.getElementById('dual-complete-overlay');
        if (overlay) overlay.classList.add('show');
      }, 600);
    } else {
      launchConfetti();
    }
  } else {
    fill.style.width = '100%';
    maxProgressPct = 100;
    wrap.classList.add('progress-l1-complete');
    document.getElementById('progress-label').innerHTML =
      '<span class="progress-level-label l1">LEVEL 1 COMPLETE ✓</span>';
  }
}

function skipToEnd() {
  buildPlan();
  showScreen('plan-screen');
  currentIndex = screenOrder.indexOf('plan-screen');
  window.scrollTo(0, 0);
}

function confirmStartVideoOver() {
  if (!requireUnlockedScript(currentVideoIndex)) return;
  // Show a warning before wiping answers and going back to questions
  let overlay = document.getElementById('start-video-over-confirm');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'start-video-over-confirm';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9200;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;padding:24px;';
    overlay.innerHTML = `
      <div style="background:#0a1f1f;border:1px solid var(--border);border-radius:16px;padding:32px 28px;max-width:400px;width:100%;text-align:center;">
        <div style="font-family:'Oswald',sans-serif;font-size:22px;color:var(--cream);margin-bottom:12px;">Redo this script?</div>
        <div style="font-size:15px;color:var(--muted);line-height:1.7;margin-bottom:28px;">This clears your current script and answers for this video and takes you back to the questions. Your other videos are unaffected.</div>
        <div style="display:flex;gap:12px;justify-content:center;">
          <button onclick="document.getElementById('start-video-over-confirm').remove()" style="background:var(--card);border:1.5px solid var(--border);border-radius:8px;padding:10px 24px;color:var(--soft);font-size:15px;cursor:pointer;font-family:'Nunito',sans-serif;">Cancel</button>
          <button onclick="document.getElementById('start-video-over-confirm').remove();startVideoOver();" style="background:#ef4444;border:none;border-radius:8px;padding:10px 24px;color:white;font-size:15px;font-weight:700;cursor:pointer;font-family:'Nunito',sans-serif;">Yes, Start Over</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
  }
}

function clearVideoPromptAnswers(idx) {
  const videos = getVideos();
  const v = videos[idx];
  const keys = new Set();
  const easyPrompt = getEasyPrompt(idx, state.level || 1);
  if (easyPrompt && easyPrompt.key) keys.add(easyPrompt.key);
  if (v && v.prompts) v.prompts.forEach(p => { if (p.key) keys.add(p.key); });
  if (idx === 0) ['_v1_seen', 'v0p0', 'v0p1', 'v0p2', 'v0p3', 'v0p4', 'v0decl'].forEach(key => keys.add(key));
  keys.forEach(key => { delete state.videos[key]; });
  const levelKey = String(state.level || 1);
  if (state.videoAnswersByLevel && state.videoAnswersByLevel[levelKey]) {
    keys.forEach(key => { delete state.videoAnswersByLevel[levelKey][key]; });
  }
}

async function clearVideoDraftForRegeneration(idx) {
  const level = state.level || 1;
  const videoNumber = idx + 1;
  clearFullRegenerationStatus(idx);
  delete state.videos['script_v' + idx];
  delete state.videos['sections_v' + idx];
  delete state.videos['_undo_v' + idx];
  delete state.videos['locked_v' + idx];
  delete state.videos['prompt_version_v' + idx];
  clearVideoPromptAnswers(idx);
  if (typeof clearCurrentScriptForRegeneration === 'function') {
    await clearCurrentScriptForRegeneration(videoNumber, level);
  } else if (typeof queueLockStateSave === 'function') {
    queueLockStateSave(idx, level, false);
  }
}

async function startVideoOver() {
  const idx = currentVideoIndex;
  if (!requireUnlockedScript(idx)) return;
  // Push snapshot before wiping so undo can recover
  if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(idx);
  const videos = getVideos();
  const v = videos[idx];
  await clearVideoDraftForRegeneration(idx);
  if (v.beats) {
    state.mvoQ2 = null; state.mvoQ3 = null; state.mvoQ4 = null;
    mvoQ2Skipped = false;
    goToMvoScreen();
  } else {
    renderVideoPrompts(idx);
    showScreen('screen-7');
    currentIndex = screenOrder.indexOf('screen-7');
  }
  saveProgress();
  window.scrollTo(0, 0);
}

// Backward-compat alias (old onclick handlers may still call redoScript)
function redoScript() { confirmStartVideoOver(); }

// ── SCRIPT VIEW FEEDBACK (inline thumbs) ─────────────
async function handleScriptViewFeedback(thumbsUp) {
  const upBtn   = document.getElementById('sv-fb-up');
  const downBtn = document.getElementById('sv-fb-down');
  const thanks  = document.getElementById('sv-fb-thanks');

  if (upBtn)   { upBtn.classList.toggle('active-up', thumbsUp); upBtn.classList.toggle('active-down', false); }
  if (downBtn) { downBtn.classList.toggle('active-down', !thumbsUp); downBtn.classList.toggle('active-up', false); }
  if (thanks)  { thanks.classList.add('show'); setTimeout(() => thanks.classList.remove('show'), 2500); }

  await saveScriptFeedback(currentVideoIndex + 1, state.level || 1, thumbsUp);
  if (typeof logEvent === 'function') {
    logEvent('script_feedback', {
      video_number: currentVideoIndex + 1,
      level: state.level || 1,
      thumbs_up: !!thumbsUp
    });
  }
}

// Store for version content (avoids escaping issues with inline onclick)
const _versionStore = {};
const _versionFinalStore = {};

async function loadScriptVersions(idx) {
  const versionsEl  = document.getElementById('sv-versions');
  const versionsList = document.getElementById('sv-versions-list');
  if (!versionsEl || !versionsList) return;

  const user = getCurrentUser();
  if (!user) { versionsEl.style.display = 'none'; return; }

  const versions = await fetchScriptVersions(idx + 1, state.level || 1);
  const previous = versions.filter(v => !v.is_current);
  if (previous.length === 0) { versionsEl.style.display = 'none'; return; }

  versionsEl.style.display = '';

  // Store content by id to avoid escaping issues
  previous.forEach(v => {
    _versionStore[v.id] = v.content;
    _versionFinalStore[v.id] = v.final_content || finalScriptText(idx, v.content, state.level || 1);
  });

  versionsList.innerHTML = previous.map(v => {
    const clean = v.final_content || finalScriptText(idx, v.content, state.level || 1);
    const preview = clean.substring(0, 120) + (clean.length > 120 ? '...' : '');
    const date = new Date(v.generated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `
      <div class="version-item">
        <div class="version-header">
          <span class="version-label">Version ${v.version} &middot; ${date}</span>
          <button class="version-restore" onclick="handleRestoreVersion('${v.id}', ${idx})" ${isScriptLocked(idx) ? 'disabled title="Unlock this script to restore an earlier draft"' : ''}>Restore →</button>
        </div>
        <div class="version-preview">${preview}</div>
      </div>`;
  }).join('');
}

async function handleRestoreVersion(scriptId, idx) {
  if (!requireUnlockedScript(idx)) return;
  const content = _versionStore[scriptId];
  if (!content) return;
  const level = state.level || 1;
  await restoreScriptVersion(scriptId, idx + 1, level, content);
  _doShowScriptView(idx);
  loadScriptVersions(idx);
}

function editScript(idx) {
  editingFromPlan = true;
  currentVideoIndex = idx;
  updateDots(idx);
  // Go directly to the script view — user sees their script immediately
  // They can regenerate from within the script view if they want
  showScriptView(idx, true); // skipLoading=true since script already exists
}

function markFilmedFromPlan(idx) {
  state.videoStatus[idx] = 'filmed';
  saveProgress();
  queueProgressSave(idx, state.level || 1, 'filmed');
  if (typeof logEvent === 'function') logEvent('video_filmed', {video_number: idx + 1, level: state.level || 1, source: 'dashboard'});
  launchConfetti();
  // Update card immediately so it feels instant
  const card = document.getElementById('dbcard-' + idx);
  if (card) {
    card.classList.remove('card-ready', 'card-pending');
    card.classList.add('card-filmed');
    const statusIcon = card.querySelector('.dbc-status-icon');
    const statusLabel = card.querySelector('.dbc-status-label');
    if (statusIcon) statusIcon.textContent = '✓';
    if (statusLabel) statusLabel.textContent = 'Filmed';
    const actionsDiv = card.querySelector('.dbc-links');
    if (actionsDiv) {
      const markBtn = actionsDiv.querySelector('button[onclick*="markFilmedFromPlan"]');
      if (markBtn) markBtn.replaceWith(Object.assign(document.createElement('span'), {
        className: 'dbc-filmed-badge', textContent: '✓ filmed'
      }));
    }
  }
  // Update ring in hero
  buildPlan();
}

function runItAgain() {
  captureVideoAnswersByLevel();
  // Level 1 completers graduate to Level 2
  if (Number(state.level) === 1) {
    archiveActiveJourneyLevel(1);
    state.level = 2;
    activateJourneyLevel(2);
    // update the badge while we're at it
    const badge = document.getElementById('plan-level-badge');
    if (badge) badge.textContent = '🔥 LEVEL 2 - THE HEROIC LEADER';
  }
  // Keep each level's scripts isolated while retaining shared onboarding context.
  state.mvoQ2 = null;
  state.mvoQ3 = null;
  state.mvoQ4 = null;
  state.topicFreewrite = '';
  mvoQ2Skipped = false;
  currentVideoIndex = 0;
  currentPreviewVideoNum = 1;
  // Reset progress bar for L2 run
  maxProgressL2Pct = 0;
  maxProgressPct = 100; // L1 was 100% done
  const pbWrap2 = document.getElementById('progress-bar-wrap');
  if (pbWrap2) {
    pbWrap2.classList.remove('progress-l1-complete','progress-l2-complete');
  }
  const pfill2  = document.getElementById('progress-fill');
  const pfillL2b = document.getElementById('progress-fill-l2');
  if (pfill2)   pfill2.style.width   = '100%'; // L1 stays complete
  if (pfillL2b) { pfillL2b.style.width = '0%'; pfillL2b.style.opacity = '0'; }
  document.getElementById('progress-label').textContent = 'YOUR JOURNEY';
  buildVideoDots('video-dots');
  buildVideoDots('script-dots');
  buildVideoDots('vi-dots');
  saveProgress();
  buildPlan();
  openJourneyMapFromDashboard();
  window.scrollTo(0, 0);
}

function _addV1Tracker() {
  renderVideoTracker('script');
}

function goBackToPrompts() {
  const idx = currentVideoIndex;
  if (idx > 0) {
    // Go to the previous video's script view (normal back-navigation, not dashboard editing)
    const prevIdx = idx - 1;
    currentVideoIndex = prevIdx;
    editingFromPlan = false; // normal flow — keep Next Video footer, not dashboard footer
    showScriptView(prevIdx, true);
  } else {
    // Video 1 now uses the combined script prep screen.
    goToMvoScreen();
    window.scrollTo(0, 0);
  }
}

// ── CHECKLIST ─────────────────────────────────────────
function toggleCheck(el){
  el.classList.toggle('checked');
  el.querySelector('.check-box').textContent=el.classList.contains('checked')?'✓':'';
}

// ── EMAIL VERIFICATION GATE ───────────────────────────
function showVerifyGate() {
  const gate = document.getElementById('verify-gate-overlay');
  if (gate) gate.style.display = 'flex';
}

function dismissVerifyGate() {
  const gate = document.getElementById('verify-gate-overlay');
  if (gate) gate.style.display = 'none';
  // Show persistent toast instead so they still see the warning
  const toast = document.getElementById('verify-email-toast');
  if (toast) toast.style.display = 'flex';
}

async function handleGateEmailSubmit() {
  const input = document.getElementById('gate-email-input');
  const errEl = document.getElementById('gate-email-error');
  const email = input ? input.value.trim() : '';

  if (!email || !email.includes('@') || !email.includes('.')) {
    if (errEl) { errEl.textContent = 'Please enter a valid email address.'; errEl.style.display = 'block'; }
    return;
  }
  if (errEl) errEl.style.display = 'none';

  try {
    await sendMagicLink(email, 'video_one_gate');
    const gate = document.getElementById('verify-gate-overlay');
    if (gate) {
      gate.querySelector('button[onclick*="handleGateEmailSubmit"]').textContent = '✓ Link sent! Check your inbox.';
      gate.querySelector('button[onclick*="handleGateEmailSubmit"]').disabled = true;
      setTimeout(() => { gate.style.display = 'none'; }, 2500);
    }
  } catch(e) {
    if (errEl) { errEl.textContent = 'Something went wrong. Try again.'; errEl.style.display = 'block'; }
  }
}

// ── UNDO/REDO SYSTEM ──────────────────────────────────
// Per-video undo stacks. Each video has its own history.
// state.videos['_undo_v' + idx] = { stack: [], pointer: 0 }
// The stack contains script text snapshots, pointer is the current index.

function _undoKey(idx) { return '_undo_v' + idx; }

function _getUndoState(idx) {
  const k = _undoKey(idx);
  if (!state.videos[k]) state.videos[k] = { stack: [], pointer: -1 };
  return state.videos[k];
}

function pushUndoSnapshot(idx) {
  const script = state.videos['script_v' + idx];
  if (!script) return;
  const u = _getUndoState(idx);
  // Don't push duplicate consecutive snapshots
  if (u.pointer >= 0 && u.stack[u.pointer] === script) return;
  // Truncate forward history if we're not at the top
  if (u.pointer < u.stack.length - 1) u.stack = u.stack.slice(0, u.pointer + 1);
  u.stack.push(script);
  // Cap stack at 50 entries to avoid memory bloat
  if (u.stack.length > 50) { u.stack.shift(); u.pointer = u.stack.length - 1; }
  else u.pointer = u.stack.length - 1;
  saveProgress();
  _refreshUndoButtons(idx);
}

function undoScript() {
  const idx = currentVideoIndex;
  if (!requireUnlockedScript(idx)) return;
  const u = _getUndoState(idx);
  if (u.pointer <= 0) return;
  u.pointer--;
  _applyUndoSnapshot(idx, u.stack[u.pointer]);
  _refreshUndoButtons(idx);
}

function redoScriptStep() {
  const idx = currentVideoIndex;
  if (!requireUnlockedScript(idx)) return;
  const u = _getUndoState(idx);
  if (u.pointer >= u.stack.length - 1) return;
  u.pointer++;
  _applyUndoSnapshot(idx, u.stack[u.pointer]);
  _refreshUndoButtons(idx);
}

function _applyUndoSnapshot(idx, text) {
  state.videos['script_v' + idx] = text;
  saveProgress();

  const clean = finalScriptText(idx, text, state.level || 1);

  // Always switch to Edit tab — undo/redo is most visible and reliable there
  if (typeof setScriptView === 'function') setScriptView('clean');

  const editor = document.getElementById('script-editor');
  if (editor) {
    editor.value = clean;
    // Briefly highlight the textarea to show something changed
    editor.style.transition = 'background 0.2s ease';
    editor.style.background = 'rgba(50,184,184,0.10)';
    setTimeout(() => { editor.style.background = ''; }, 600);
    editor.focus();
  }

  // Also update structured view in background
  const sectionsKey = 'sections_v' + idx;
  const parsed = typeof parseScriptSections === 'function' ? parseScriptSections(text) : null;
  if (parsed) {
    state.videos[sectionsKey] = parsed;
    Object.entries(parsed).forEach(([key, val]) => {
      const el = document.getElementById('sv-section-text-' + key.replace(' ', '-'));
      if (el) el.textContent = val.trim();
    });
  }
}

function _refreshUndoButtons(idx) {
  const u = _getUndoState(idx);
  const locked = isScriptLocked(idx);
  const undoBtn = document.getElementById('sv-undo');
  const redoBtn = document.getElementById('sv-redo');
  if (undoBtn) {
    const canUndo = !locked && u.pointer > 0;
    undoBtn.disabled = !canUndo;
    undoBtn.style.opacity = canUndo ? '1' : '0.4';
    undoBtn.style.cursor = canUndo ? 'pointer' : 'not-allowed';
  }
  if (redoBtn) {
    const canRedo = !locked && u.pointer < u.stack.length - 1;
    redoBtn.disabled = !canRedo;
    redoBtn.style.opacity = canRedo ? '1' : '0.4';
    redoBtn.style.cursor = canRedo ? 'pointer' : 'not-allowed';
  }
}

// Global keyboard shortcuts for undo/redo on script view
document.addEventListener('keydown', (e) => {
  const scriptScreen = document.getElementById('screen-script');
  if (!scriptScreen || !scriptScreen.classList.contains('active')) return;
  // Don't intercept when typing in textarea/input (browser handles native undo there)
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'textarea' || tag === 'input') return;
  const cmd = e.ctrlKey || e.metaKey;
  if (cmd && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undoScript(); }
  else if ((cmd && e.key === 'z' && e.shiftKey) || (cmd && e.key === 'y')) { e.preventDefault(); redoScriptStep(); }
});

function handleFilmedCheckbox(checkbox) {
  const idx = currentVideoIndex;
  const boxEl   = document.getElementById('filmed-checkbox-box');
  const labelEl = document.getElementById('btn-filmed-main');

  if (checkbox.checked) {
    state.videoStatus[idx] = 'filmed';
    saveProgress();
    queueProgressSave(idx, state.level || 1, 'filmed');
    if (typeof logEvent === 'function') logEvent('video_filmed', {video_number: idx + 1, level: state.level || 1});
    if (boxEl) boxEl.textContent = '☑';
    if (labelEl) { labelEl.textContent = 'Filmed ✓'; labelEl.style.color = 'var(--green)'; }
    launchConfetti();
    // Auto-lock if not already locked — filming implies commitment
    if (!state.videos['locked_v' + idx]) {
      lockInScript();
    } else {
      _updateLockUI(idx);
    }
    const card = document.getElementById('dbcard-' + idx);
    if (card) {
      card.classList.remove('card-ready', 'card-pending');
      card.classList.add('card-filmed');
    }
  } else {
    delete state.videoStatus[idx];
    saveProgress();
    if (boxEl) boxEl.textContent = '☐';
    if (labelEl) { labelEl.textContent = 'I Filmed It'; labelEl.style.color = ''; }
    _updateLockUI(idx);
  }
}

function skipFilmedBtn() {
  const skipBtn = document.getElementById('btn-filmed-skip');
  if (skipBtn && typeof skipBtn.onclick === 'function') skipBtn.onclick();
}

function isScriptLocked(idx) {
  const scriptIdx = Number.isInteger(idx) ? idx : currentVideoIndex;
  return !!(
    state.videos &&
    state.videos['script_v' + scriptIdx] &&
    state.videos['locked_v' + scriptIdx]
  );
}

function requireUnlockedScript(idx) {
  if (!isScriptLocked(idx)) return true;
  _updateScriptEditControls(idx);
  const notice = document.getElementById('sv-locked-notice');
  if (notice && typeof notice.animate === 'function') {
    notice.animate(
      [
        { transform: 'scale(1)', borderColor: 'rgba(45,212,191,0.28)' },
        { transform: 'scale(1.01)', borderColor: 'rgba(45,212,191,0.8)' },
        { transform: 'scale(1)', borderColor: 'rgba(45,212,191,0.28)' }
      ],
      { duration: 420, easing: 'ease-out' }
    );
  }
  return false;
}

function _updateScriptEditControls(idx) {
  const locked = isScriptLocked(idx);
  const cleanBtn = document.getElementById('sv-clean-btn');
  const regenFullBtn = document.getElementById('sv-regen-full');
  const retryBtn = document.getElementById('sv-regeneration-retry');
  const deleteLink = document.getElementById('sv-delete-reanswer');
  const editor = document.getElementById('script-editor');
  const notice = document.getElementById('sv-locked-notice');

  if (cleanBtn) {
    cleanBtn.disabled = locked;
    cleanBtn.setAttribute('aria-disabled', locked ? 'true' : 'false');
    cleanBtn.title = locked ? 'Unlock this script to edit it' : 'Edit this script';
  }
  if (regenFullBtn) {
    regenFullBtn.disabled = locked;
    regenFullBtn.setAttribute('aria-disabled', locked ? 'true' : 'false');
    regenFullBtn.title = locked
      ? 'Unlock this script to regenerate it'
      : 'Regenerate the entire script';
  }
  if (retryBtn) {
    retryBtn.disabled = locked;
    retryBtn.setAttribute('aria-disabled', locked ? 'true' : 'false');
  }
  if (deleteLink) {
    deleteLink.setAttribute('aria-disabled', locked ? 'true' : 'false');
    deleteLink.title = locked
      ? 'Unlock this script before deleting and re-answering its questions'
      : '';
  }
  if (editor) {
    editor.readOnly = locked;
    editor.setAttribute('aria-readonly', locked ? 'true' : 'false');
  }
  if (notice) notice.hidden = !locked;

  document.querySelectorAll('.sv-regen-link').forEach(button => {
    button.disabled = locked;
    button.setAttribute('aria-disabled', locked ? 'true' : 'false');
    button.title = locked ? 'Unlock this script to regenerate a section' : '';
    button.style.cursor = locked ? 'not-allowed' : 'pointer';
  });

  if (locked) {
    const beats = document.getElementById('sv-beats');
    const clean = document.getElementById('sv-clean');
    const guidedBtn = document.getElementById('sv-guided-btn');
    if (beats) beats.style.display = 'block';
    if (clean) clean.style.display = 'none';
    if (guidedBtn) guidedBtn.classList.add('active');
    if (cleanBtn) cleanBtn.classList.remove('active');
  }

  _refreshUndoButtons(idx);
}

// ── LOCK IN SCRIPT ────────────────────────────────────
function lockInScript() {
  const idx = currentVideoIndex;
  if (typeof setScriptView === 'function') setScriptView('guided');
  state.videos['locked_v' + idx] = true;
  state.videos['ever_locked_v' + idx] = true;
  saveProgress();
  // Persist lock server-side (points: first lock per video). Queued if
  // anonymous, flushed after auth.
  if (typeof queueLockSave === 'function') queueLockSave(idx, state.level || 1);
  if (typeof logEvent === 'function') {
    logEvent('script_locked', {
      video_number: idx + 1,
      level: state.level || 1
    });
  }

  // Animate the lock button
  const btn = document.getElementById('btn-lock-main');
  if (btn) {
    btn.textContent = '🔒 Locked In ✓';
    btn.style.background = 'rgba(74,222,128,0.18)';
    btn.style.color = 'var(--green)';
  }
  setTimeout(() => _updateLockUI(idx), 400);
}

function _updateLockUI(idx) {
  const locked = !!state.videos['locked_v' + idx];
  const filmed = state.videoStatus[idx] === 'filmed';
  const lockBtn = document.getElementById('btn-lock-main');
  const titleEl = document.getElementById('lock-card-title');
  const subEl   = document.getElementById('lock-card-sub');
  const iconEl  = document.querySelector('.filmed-card .filmed-icon');
  _updateScriptEditControls(idx);

  // Restore filmed checkbox state + resize based on lock state
  const checkbox = document.getElementById('filmed-checkbox');
  const boxEl = document.getElementById('filmed-checkbox-box');
  const labelEl = document.getElementById('btn-filmed-main');
  const checkRow = document.getElementById('filmed-checkbox-row');
  if (filmed) {
    if (checkbox) checkbox.checked = true;
    if (boxEl) boxEl.textContent = '☑';
    if (labelEl) labelEl.textContent = 'Filmed ✓';
  } else {
    if (checkbox) checkbox.checked = false;
    if (boxEl) boxEl.textContent = '☐';
    if (labelEl) labelEl.textContent = 'I Filmed It';
  }

  // When locked: filmed row becomes a big prominent button-like element
  // When unlocked: it shrinks back to the subtle checkbox row
  if (checkRow) {
    checkRow.classList.toggle('locked', locked);
    checkRow.classList.toggle('is-filmed', filmed);
  }

  // Remove any previously injected next-video button
  const existing = document.getElementById('btn-next-video');
  if (existing) existing.remove();

  if (locked) {
    if (lockBtn) {
      lockBtn.className = 'btn-skip';
      lockBtn.style.cssText = 'font-size:13px;color:var(--muted);';
      lockBtn.textContent = '🔓 Unlock to Edit';
      lockBtn.onclick = () => unlockScript();
    }
    if (titleEl) titleEl.textContent = filmed ? 'This one\'s done.' : 'Script locked. Time to film.';
    if (subEl) subEl.textContent = filmed
      ? 'Move on to the next one.'
      : 'Film it, then tap the toggle below when you\'re back.';
    if (iconEl) iconEl.textContent = filmed ? '✅' : '🎬';

    // Add "Next Video" button below the filmed toggle (only if not last video and not editingFromPlan)
    const videos = getVideos();
    const isLastVideo = idx >= videos.length - 1;
    const filmedRow = document.getElementById('filmed-checkbox-row');
    if (filmedRow && filmedRow.parentNode) {
      const nextBtn = document.createElement('button');
      nextBtn.id = 'btn-next-video';
      nextBtn.className = 'btn-filmed btn-next-video';
      nextBtn.style.marginTop = '12px';
      if (editingFromPlan) {
        nextBtn.textContent = '← Back to Dashboard';
        nextBtn.onclick = () => {
          editingFromPlan = false;
          updateProgress('screen-script');
          buildPlan();
          showScreen('plan-screen');
          currentIndex = screenOrder.indexOf('plan-screen');
          window.scrollTo(0, 0);
        };
      } else if (isLastVideo) {
        nextBtn.textContent = '🎉 See Your Full Dashboard →';
        nextBtn.onclick = () => { showDashboard(); };
      } else {
        nextBtn.textContent = 'Next Video →';
        nextBtn.onclick = () => {
          currentPreviewVideoNum = idx + 2;
          currentVideoIndex = idx + 1;
          const videos2 = getVideos();
          const nextVid = videos2[idx + 1];
          if (state.videos['script_v' + (idx + 1)]) {
            editingFromPlan = false;
            showScriptView(idx + 1, true);
          } else if (idx + 1 === 0 || (nextVid && nextVid.beats)) {
            goToMvoScreen();
          } else {
            // Standard video intro
            renderVideoIntro(idx + 2); // 1-based: next video number = idx + 2
            showScreen('screen-video-intro');
            currentIndex = screenOrder.indexOf('screen-7');
          }
          window.scrollTo(0, 0);
        };
      }
      filmedRow.parentNode.insertBefore(nextBtn, filmedRow.nextSibling);
    }
  } else {
    if (lockBtn) {
      lockBtn.className = 'btn-filmed';
      lockBtn.style.cssText = '';
      lockBtn.textContent = '🔒 Lock In This Script';
      lockBtn.onclick = () => lockInScript();
    }
    if (titleEl) titleEl.textContent = 'Happy with this script?';
    if (subEl) subEl.textContent = 'Lock it in when you\'re ready to film. Unlock it later if you need to make changes.';
    if (iconEl) iconEl.textContent = '🔒';
  }
}

function unlockScript() {
  const idx = currentVideoIndex;
  delete state.videos['locked_v' + idx];
  saveProgress();
  if (typeof queueLockStateSave === 'function') {
    queueLockStateSave(idx, state.level || 1, false);
  }
  _updateLockUI(idx);
}

// ── DELETE & START OVER ───────────────────────────────
function confirmDeleteAndStartOver() {
  if (!requireUnlockedScript(currentVideoIndex)) return;
  const el = document.getElementById('delete-start-over-confirm');
  if (el) el.style.display = 'flex';
}

async function deleteAndStartOver() {
  const idx = currentVideoIndex;
  if (!requireUnlockedScript(idx)) return;
  const el = document.getElementById('delete-start-over-confirm');
  if (el) el.style.display = 'none';
  if (typeof logEvent === 'function') {
    logEvent('start_over_confirmed', {
      source: 'video_restart',
      video_number: idx + 1,
      level: state.level || 1
    });
  }
  // The current script is already saved as a version in the DB via queueScriptSave on initial generation.
  // We just need to wipe local state and go back to prompts. The DB row stays as a historical version.
  // First, ensure the current script is persisted in DB before wiping (in case of unsaved edits)
  const currentScript = state.videos['script_v' + idx];
  if (currentScript && typeof saveScriptEditToDb === 'function') {
    await saveScriptEditToDb(idx + 1, state.level || 1, currentScript, finalScriptText(idx, currentScript, state.level || 1));
  }
  await clearVideoDraftForRegeneration(idx);
  // For V1 (idx 0), also reset the MVO answers and topic freewrite
  if (idx === 0) {
    state.mvoQ2 = null; state.mvoQ3 = null; state.mvoQ4 = null;
    state.topicFreewrite = '';
    mvoQ2Skipped = false;
  }
  saveProgress();
  // Send back to prompts
  if (idx === 0) {
    goToMvoScreen();
  } else {
    renderVideoPrompts(idx);
    showScreen('screen-7');
    currentIndex = screenOrder.indexOf('screen-7');
  }
  window.scrollTo(0, 0);
}

// ── FULLSCREEN PREVIEW ────────────────────────────────
function openFullscreenPreview() {
  const idx = currentVideoIndex;
  const videos = getVideos();
  const v = videos[idx];
  if (!v) return;
  const clean = finalScriptText(idx);
  const titleEl = document.getElementById('fullscreen-preview-title');
  const contentEl = document.getElementById('fullscreen-preview-content');
  if (titleEl) titleEl.textContent = 'Video ' + (idx + 1) + ' · ' + v.title;
  if (contentEl) contentEl.textContent = clean;
  const overlay = document.getElementById('fullscreen-preview');
  if (overlay) overlay.style.display = 'block';
}

function closeFullscreenPreview() {
  const overlay = document.getElementById('fullscreen-preview');
  if (overlay) overlay.style.display = 'none';
}

// Esc key closes fullscreen
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const overlay = document.getElementById('fullscreen-preview');
    if (overlay && overlay.style.display === 'block') closeFullscreenPreview();
  }
});

// ── DASHBOARD VERSION MODAL ───────────────────────────
async function openVersionModal(idx) {
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (!user) {
    alert('Sign in to view version history.');
    return;
  }
  const videos = getVideos();
  const v = videos[idx];
  if (!v) return;
  const versions = await fetchScriptVersions(idx + 1, state.level || 1);
  if (!versions || versions.length === 0) return;

  // Build the modal
  let modal = document.getElementById('version-modal-overlay');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'version-modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9400;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;padding:24px;';
    document.body.appendChild(modal);
  }
  modal.innerHTML = '';
  const inner = document.createElement('div');
  inner.style.cssText = 'background:#0a1f1f;border:1px solid var(--border);border-radius:16px;max-width:680px;width:100%;max-height:88vh;overflow-y:auto;padding:28px;';
  inner.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <div style="font-family:'Oswald',sans-serif;font-size:22px;color:var(--cream);letter-spacing:0.04em;">Video ${idx + 1}: Version History</div>
      <button onclick="closeVersionModal()" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:22px;padding:4px 8px;">✕</button>
    </div>
    <div style="font-size:14px;color:var(--muted);margin-bottom:24px;font-style:italic;">${v.title}</div>
    <div id="version-modal-list"></div>`;
  modal.appendChild(inner);

  const listEl = document.getElementById('version-modal-list');
  versions.forEach(ver => {
    _versionStore[ver.id] = ver.content;
    _versionFinalStore[ver.id] = ver.final_content || finalScriptText(idx, ver.content, state.level || 1);
    const clean = _versionFinalStore[ver.id];
    const date = new Date(ver.generated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const isCurrent = ver.is_current;
    const item = document.createElement('div');
    item.style.cssText = `border:1px solid ${isCurrent ? 'rgba(50,184,184,0.4)' : 'var(--border)'};border-radius:10px;padding:16px;margin-bottom:14px;background:${isCurrent ? 'rgba(50,184,184,0.05)' : 'transparent'};`;
    item.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div style="font-family:'Space Mono',monospace;font-size:11px;letter-spacing:0.12em;color:${isCurrent ? 'var(--teal)' : 'var(--muted)'};text-transform:uppercase;">
          Version ${ver.version} · ${date} ${isCurrent ? '· CURRENT' : ''}
        </div>
        <div style="display:flex;gap:14px;align-items:center;">
          <button class="dbc-link" onclick="copyVersion('${ver.id}', this)">Copy</button>
          <button class="dbc-link" onclick="printVersion('${ver.id}', ${idx})">Print</button>
          ${!isCurrent && !isScriptLocked(idx) ? `<button class="dbc-link primary" onclick="restoreVersion('${ver.id}', ${idx})">Restore</button>` : ''}
          ${!isCurrent ? `<button class="dbc-link" style="color:rgba(239,68,68,0.6);" onclick="deleteVersion('${ver.id}', ${idx}, this)">Delete</button>` : ''}
        </div>
      </div>
      <div style="font-family:'Lora',serif;font-style:italic;font-size:14px;line-height:1.7;color:var(--cream);white-space:pre-wrap;max-height:200px;overflow-y:auto;padding:8px 0;border-top:1px solid var(--border);">${clean}</div>`;
    listEl.appendChild(item);
  });

  modal.style.display = 'flex';
}

function closeVersionModal() {
  const modal = document.getElementById('version-modal-overlay');
  if (modal) modal.style.display = 'none';
}

function copyVersion(scriptId, btn) {
  const content = _versionFinalStore[scriptId] || _versionStore[scriptId];
  if (!content) return;
  const clean = content.trim();
  navigator.clipboard && navigator.clipboard.writeText(clean).then(() => {
    if (btn) { const orig = btn.textContent; btn.textContent = '✓ Copied'; setTimeout(() => btn.textContent = orig, 1500); }
  });
}

function printVersion(scriptId, idx) {
  const content = _versionFinalStore[scriptId] || _versionStore[scriptId];
  if (!content) return;
  const videos = getVideos();
  const v = videos[idx];
  const clean = content.trim();
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Video ${idx + 1} — ${v.title}</title>
    <style>body{font-family:Georgia,serif;max-width:680px;margin:40px auto;padding:0 24px;color:#111;line-height:1.8;}
    h1{font-size:22px;margin-bottom:4px;}h2{font-size:14px;color:#555;font-weight:normal;margin-bottom:32px;}
    p{white-space:pre-wrap;font-size:16px;}</style></head>
    <body><h1>Video ${idx + 1} — ${v.title}</h1>
    <h2>SeenInSeven · ${state.name || ''}</h2>
    <p>${clean}</p></body></html>`);
  win.document.close();
  setTimeout(() => win.print(), 300);
}

async function restoreVersion(scriptId, idx) {
  if (!requireUnlockedScript(idx)) return;
  await handleRestoreVersion(scriptId, idx);
  closeVersionModal();
  buildPlan();
}

async function deleteVersion(scriptId, idx, btn) {
  if (!confirm('Delete this version permanently? This cannot be undone.')) return;
  const ok = await deleteScriptVersion(scriptId);
  if (ok) {
    delete _versionStore[scriptId];
    delete _versionFinalStore[scriptId];
    const item = btn.closest('[style*="border:1px"]') || btn.closest('div');
    if (item) item.remove();
    // Re-open modal to refresh the list
    closeVersionModal();
    await openVersionModal(idx);
  } else {
    if (btn) { btn.textContent = '⚠ Can\'t delete'; setTimeout(() => btn.textContent = 'Delete', 2000); }
  }
}

// ── TRUST INDICATOR: "Saved" flash ─────────────────────
function flashSavedIndicator() {
  // Use the in-card saved indicator (bottom right of script card)
  const el = document.getElementById('saved-indicator');
  if (!el) return;
  el.style.opacity = '1';
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => { el.style.opacity = '0'; }, 1800);
}

// ── LOGOUT ────────────────────────────────────────────
async function logOut() {
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem('sis_returned');
    _dashboardShown = false;
    if (typeof _sb !== 'undefined') await _sb.auth.signOut();
  } catch(e) {}
  Object.keys(state).forEach(k => state[k] = k === 'videos' || k === 'videoStatus' ? {} : null);
  state.name = ''; state.minigoalText = ''; state.topicFreewrite = '';
  screenOrder = ['screen-0','screen-1'];
  currentIndex = 0; currentVideoIndex = 0;
  showScreen('screen-0');
}

// ── CONFIRM START OVER ────────────────────────────────
function confirmStartOver() {
  const el = document.getElementById('start-over-confirm');
  if (el) el.style.display = 'flex';
}

// ── TOAST MANAGEMENT ─────────────────────────────────
let _toastDismissCount = 0;
let _toastReshowTimer = null;

function dismissVerifyToast() {
  const toast = document.getElementById('verify-email-toast');
  if (toast) toast.style.display = 'none';
  _toastDismissCount++;
  if (_toastDismissCount < 3) {
    clearTimeout(_toastReshowTimer);
    _toastReshowTimer = setTimeout(() => {
      if (typeof getCurrentUser === 'function' && !getCurrentUser()) {
        const t = document.getElementById('verify-email-toast');
        if (t) t.style.display = 'flex';
      }
    }, 5 * 60 * 1000);
  }
}

function showEmailScreenFromToast() {
  const toast = document.getElementById('verify-email-toast');
  if (toast) toast.style.display = 'none';
  const input = document.getElementById('auth-email-input');
  if (input) input.value = '';
  showSaveEmailScreen();
}

// ── COPY SINGLE SCRIPT ────────────────────────────────
function copyScriptFromDashboard(idx, btn) {
  const clean = finalScriptText(idx);
  if (!clean) return;
  if (typeof logEvent === 'function') {
    logEvent('script_copied', {
      video_number: idx + 1,
      level: state.level || 1,
      source: 'dashboard'
    });
  }
  navigator.clipboard && navigator.clipboard.writeText(clean).then(() => {
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = '✓ Copied';
      setTimeout(() => { btn.textContent = orig; }, 1500);
    }
  });
}

// ── EXPORT SINGLE SCRIPT PDF ──────────────────────────
function exportSinglePDF(idx) {
  const videos = getVideos();
  const v = videos[idx];
  const script = state.videos['script_v' + idx] || '';
  if (!script || !v) return;
  const clean = finalScriptText(idx, script, state.level || 1);
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Video ${idx + 1} — ${v.title}</title>
    <style>body{font-family:Georgia,serif;max-width:680px;margin:40px auto;padding:0 24px;color:#111;line-height:1.8;}
    h1{font-size:22px;margin-bottom:4px;}h2{font-size:14px;color:#555;font-weight:normal;margin-bottom:32px;}
    p{white-space:pre-wrap;font-size:16px;}</style></head>
    <body><h1>Video ${idx + 1} — ${v.title}</h1>
    <h2>SeenInSeven · ${state.name || ''}</h2>
    <p>${clean}</p></body></html>`);
  win.document.close();
  setTimeout(() => win.print(), 300);
}

// ── PAGE PROTECTION ───────────────────────────────────
// Warn if user tries to close/refresh while a script is generating
window.addEventListener('beforeunload', (e) => {
  const loadingScreen = document.getElementById('screen-script-loading');
  if (loadingScreen && loadingScreen.classList.contains('active')) {
    e.preventDefault();
    e.returnValue = 'Your script is still generating. Are you sure you want to leave?';
  }
});

// Prevent visibility changes (switching apps/windows) from interrupting the script flow
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    // User came back — check if we're on a script screen and do nothing
    const scriptScreen = document.getElementById('screen-script');
    const loadingScreen = document.getElementById('screen-script-loading');
    const promptsScreen = document.getElementById('screen-7');
    const onScriptFlow = (scriptScreen && scriptScreen.classList.contains('active'))
      || (loadingScreen && loadingScreen.classList.contains('active'))
      || (promptsScreen && promptsScreen.classList.contains('active'));
    if (onScriptFlow) {
      // Don't let auth state changes interrupt — the supabase handler already guards this
      window._SIS_log && _SIS_log('visibility:returned-to-script', 'staying put');
    }
  }
});
setInterval(async () => {
  if (typeof getCurrentUser !== 'function' || !getCurrentUser()) return;
  try {
    const { data } = await _sb.auth.getSession();
    if (!data || !data.session) {
      const plan = document.getElementById('plan-screen');
      if (plan && plan.classList.contains('active')) {
        const toast = document.getElementById('verify-email-toast');
        if (toast) toast.style.display = 'flex';
      }
    }
  } catch(e) {}
}, 5 * 60 * 1000);

// ── SETTINGS PANEL ────────────────────────────────────
function openSettings() {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;
  if (typeof logEvent === 'function') {
    logEvent('settings_opened', {level: state.level || null});
  }

  // Populate with current state
  const nameInput = document.getElementById('settings-name');
  const emailDisplay = document.getElementById('settings-email-display');
  const emailSaved = document.getElementById('settings-email-saved');
  const emailAdd = document.getElementById('settings-email-add');
  const emailInput = document.getElementById('settings-email-input');
  const levelDisplay = document.getElementById('settings-level-display');
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;

  if (nameInput) nameInput.value = state.name || '';
  if (emailDisplay) {
    emailDisplay.textContent = (user && user.email) ? user.email : 'Not saved yet';
  }
  if (emailSaved) emailSaved.style.display = user && user.email ? 'flex' : 'none';
  if (emailAdd) emailAdd.style.display = user && user.email ? 'none' : 'block';
  if (emailInput) emailInput.value = '';
  if (levelDisplay) {
    levelDisplay.textContent = state.level === 1
      ? 'Level 1: The Relatable Hero'
      : state.level === 2
        ? 'Level 2: The Heroic Leader'
        : 'Not set';
  }

  // Clear messages
  const emailMsg = document.getElementById('settings-email-msg');
  const levelMsg = document.getElementById('settings-level-msg');
  if (emailMsg) emailMsg.textContent = '';
  if (levelMsg) levelMsg.textContent = '';

  // Sync theme toggle label
  const settingsThemeLabel = document.getElementById('settings-theme-label');
  if (settingsThemeLabel) {
    const isLight = document.body.classList.contains('light-mode');
    settingsThemeLabel.textContent = isLight ? 'Dark mode' : 'Light mode';
  }

  // Reset password form to idle state
  cancelSetPassword();

  // Only show password section when authenticated
  const pwSection = document.getElementById('settings-password-section');
  if (pwSection) pwSection.style.display = user ? '' : 'none';

  panel.classList.add('open');
}

function closeSettings() {
  const panel = document.getElementById('settings-panel');
  if (panel) panel.classList.remove('open');
}

async function saveSettings() {
  const nameInput = document.getElementById('settings-name');
  const newName = nameInput ? nameInput.value.trim() : '';

  if (newName && newName !== state.name) {
    state.name = newName;
    saveProgress();
    // Update DB immediately if authenticated
    const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    if (user && typeof _sb !== 'undefined') {
      await _sb.from('users').update({ name: newName }).eq('id', user.id);
    }
    // Update dashboard header
    const dbName = document.getElementById('db-name');
    if (dbName) dbName.textContent = newName;
    buildPlan();
  }

  closeSettings();

  // Brief success indicator on the settings gear button
  const settingsBtn = document.querySelector('.header-nav-btn.icon');
  if (settingsBtn) {
    const orig = settingsBtn.textContent;
    settingsBtn.textContent = '✓';
    setTimeout(() => { settingsBtn.textContent = orig; }, 1500);
  }
}

async function sendSettingsEmailChange() {
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  const emailMsg = document.getElementById('settings-email-msg');
  if (!user || !user.email) {
    const emailInput = document.getElementById('settings-email-input');
    if (emailInput) emailInput.focus();
    return;
  }
  try {
    await sendMagicLink(user.email);
    if (emailMsg) {
      emailMsg.textContent = 'Link sent to ' + user.email + ' — click it to re-verify.';
      emailMsg.style.color = 'var(--teal)';
    }
  } catch(e) {
    if (emailMsg) {
      emailMsg.textContent = 'Could not send — try again in a moment.';
      emailMsg.style.color = '#ef4444';
    }
  }
}

async function saveSettingsEmail() {
  const input = document.getElementById('settings-email-input');
  const emailMsg = document.getElementById('settings-email-msg');
  const btn = document.getElementById('settings-email-add-btn');
  const email = input ? input.value.trim() : '';

  if (!email || !email.includes('@') || !email.includes('.')) {
    if (emailMsg) {
      emailMsg.textContent = 'Please enter a valid email address.';
      emailMsg.style.color = '#ef4444';
    }
    return;
  }

  saveProgress();
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending secure link...';
  }
  if (emailMsg) emailMsg.textContent = '';

  try {
    await sendMagicLink(email, 'settings');
    if (emailMsg) {
      emailMsg.textContent = 'Link sent to ' + email + '. Open it in this browser to attach your saved scripts.';
      emailMsg.style.color = 'var(--teal)';
    }
    if (btn) btn.textContent = 'Check Your Inbox';
    if (typeof logEvent === 'function') {
      logEvent('magic_link_requested', {source: 'settings_add_email', email: email});
    }
  } catch(e) {
    if (emailMsg) {
      emailMsg.textContent = e.message || 'Could not send the link. Try again in a moment.';
      emailMsg.style.color = '#ef4444';
    }
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Add Email & Save My Work';
    }
  }
}

function showSetPasswordForm() {
  const form = document.getElementById('settings-password-form');
  const idle = document.getElementById('settings-password-idle');
  if (form) form.style.display = 'block';
  if (idle) idle.style.display = 'none';
  const pwInput = document.getElementById('settings-password-input');
  if (pwInput) pwInput.focus();
}

function cancelSetPassword() {
  const form = document.getElementById('settings-password-form');
  const idle = document.getElementById('settings-password-idle');
  const msg = document.getElementById('settings-password-msg');
  const pwInput = document.getElementById('settings-password-input');
  const pwConfirm = document.getElementById('settings-password-confirm');
  if (form) form.style.display = 'none';
  if (idle) idle.style.display = '';
  if (msg) { msg.textContent = ''; }
  if (pwInput) pwInput.value = '';
  if (pwConfirm) pwConfirm.value = '';
}

async function saveSettingsPassword() {
  const pwInput = document.getElementById('settings-password-input');
  const pwConfirm = document.getElementById('settings-password-confirm');
  const msg = document.getElementById('settings-password-msg');
  const btn = document.querySelector('#settings-password-form .settings-btn-primary');
  const pw = pwInput ? pwInput.value.trim() : '';
  const confirm = pwConfirm ? pwConfirm.value.trim() : '';
  if (pw.length < 6) {
    if (msg) { msg.textContent = 'Password must be at least 6 characters.'; msg.style.color = '#ef4444'; }
    return;
  }
  if (pw !== confirm) {
    if (msg) { msg.textContent = 'Passwords do not match.'; msg.style.color = '#ef4444'; }
    return;
  }
  if (btn) { btn.textContent = 'Setting...'; btn.disabled = true; }
  if (msg) msg.textContent = '';
  try {
    await setUserPassword(pw);
    if (msg) { msg.textContent = 'Password set. You can now sign in with email and password.'; msg.style.color = 'var(--teal)'; }
    if (pwInput) pwInput.value = '';
    if (pwConfirm) pwConfirm.value = '';
  } catch(e) {
    if (msg) { msg.textContent = e.message || 'Could not set password. Try again.'; msg.style.color = '#ef4444'; }
  }
  if (btn) { btn.textContent = 'Set Password'; btn.disabled = false; }
}

function showLevelChangeConfirm() {
  const levelMsg = document.getElementById('settings-level-msg');
  const currentLevel = state.level;
  const otherLevel = currentLevel === 1 ? 2 : 1;
  const otherLabel = otherLevel === 1 ? 'Level 1 (Relatable Hero)' : 'Level 2 (The Heroic Leader)';

  if (levelMsg) {
    levelMsg.innerHTML = 'Switch to ' + otherLabel + '? Your current scripts will be kept. '
      + '<button onclick="confirmLevelChange(' + otherLevel + ')" style="background:none;border:none;color:var(--teal);cursor:pointer;font-weight:700;font-size:12px;padding:0;">Yes, switch →</button>';
    levelMsg.style.color = 'var(--cream)';
  }
}

async function confirmLevelChange(newLevel) {
  const oldLevel = state.level;
  if (oldLevel === newLevel) return;
  captureVideoAnswersByLevel();
  archiveActiveJourneyLevel(oldLevel);
  state.level = newLevel;
  activateJourneyLevel(newLevel);
  if (typeof logEvent === 'function') {
    logEvent('level_switched', {
      from_level: oldLevel || null,
      to_level: newLevel
    });
  }
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (user && typeof _sb !== 'undefined') {
    try {
      const { error } = await _sb.from('users').update({ level: newLevel }).eq('id', user.id);
      if (error) throw error;
      if (typeof restoreJourneyLevelFromDatabase === 'function') {
        await restoreJourneyLevelFromDatabase(newLevel);
      }
    } catch (error) {
      console.warn('[SeenInSeven] Level switch database refresh failed; preserving local journey state.', error);
    }
  }
  archiveActiveJourneyLevel(newLevel);
  saveProgress();
  const levelDisplay = document.getElementById('settings-level-display');
  if (levelDisplay) {
    levelDisplay.textContent = newLevel === 1
      ? 'Level 1: The Relatable Hero'
      : 'Level 2: The Heroic Leader';
  }
  const levelMsg = document.getElementById('settings-level-msg');
  if (levelMsg) {
    levelMsg.textContent = 'Switched. Your dashboard will update.';
    levelMsg.style.color = 'var(--teal)';
  }
  buildPlan();
  openJourneyMapSettings();
}

function confirmDeleteLevelScripts(level) {
  const number = Number(level) === 2 ? 2 : 1;
  const label = number === 1 ? 'Level 1' : 'Level 2';
  const approved = window.confirm(
    'Delete every ' + label + ' script, edit, lock, and filming update?\n\nYour Overview, onboarding answers, detailed question answers, and Journey Map will be kept.'
  );
  if (approved) deleteLevelScripts(number);
}

async function deleteLevelScripts(level) {
  const number = Number(level) === 2 ? 2 : 1;
  captureVideoAnswersByLevel();
  const preservedAnswers = Object.assign({}, state.videoAnswersByLevel[String(number)] || {});

  ensureVideoPostedByLevel()[number] = {};
  if (number === 1) {
    state.l1Videos = preservedAnswers;
    state.l1VideoStatus = {};
  } else {
    state.l2Videos = preservedAnswers;
    state.l2VideoStatus = {};
  }
  if (Number(state.level) === number) {
    activateJourneyLevel(number);
  }

  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (user && typeof _sb !== 'undefined') {
    const results = await Promise.all([
      _sb.from('scripts').delete().eq('user_id', user.id).eq('level', number),
      _sb.from('video_progress').delete().eq('user_id', user.id).eq('level', number)
    ]);
    const failed = results.find(result => result && result.error);
    if (failed) {
      console.error('[SeenInSeven] Level reset failed:', failed.error);
      window.alert('The reset did not finish. Please try again.');
      return;
    }
  }

  saveProgress();
  if (typeof logEvent === 'function') logEvent('level_scripts_deleted', { level: number });
  closeSettings();
  buildPlan();
}

function rerunOnboarding() {
  closeSettings();
  // Use a styled inline confirmation rather than the browser dialog
  let overlay = document.getElementById('rerun-onboarding-confirm');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'rerun-onboarding-confirm';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;padding:24px;';
    overlay.innerHTML = `
      <div style="background:#0a1f1f;border:1px solid var(--border);border-radius:16px;padding:32px 28px;max-width:420px;width:100%;text-align:center;">
        <div style="font-family:'Oswald',sans-serif;font-size:22px;color:var(--cream);margin-bottom:12px;">Re-run onboarding?</div>
        <div style="font-size:15px;color:var(--muted);line-height:1.7;margin-bottom:28px;">This clears your answers and takes you back to the questions. Your scripts will be kept exactly as they are.</div>
        <div style="display:flex;gap:12px;justify-content:center;">
          <button onclick="document.getElementById('rerun-onboarding-confirm').remove()" style="background:var(--card);border:1.5px solid var(--border);border-radius:8px;padding:10px 24px;color:var(--soft);font-size:15px;cursor:pointer;font-family:'Nunito',sans-serif;">Cancel</button>
          <button onclick="_doRerunOnboarding()" style="background:var(--teal);border:none;border-radius:8px;padding:10px 24px;color:#0D2828;font-size:15px;font-weight:700;cursor:pointer;font-family:'Nunito',sans-serif;">Yes, Re-run</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
  }
}

function _doRerunOnboarding() {
  const overlay = document.getElementById('rerun-onboarding-confirm');
  if (overlay) overlay.remove();
  state.blocker = null; state.history = null; state.goal = null;
  state.minigoal = null; state.minigoalText = ''; state.business = null;
  state.mvoQ2 = null; state.mvoQ3 = null; state.mvoQ4 = null;
  state.topicFreewrite = ''; state.posted = null;
  resetPhase2();
  renderStoryDirectionCards();
  renderPostedCards();
  saveProgress();
  ensureFullOnboardingOrder();
  currentIndex = screenOrder.indexOf('screen-1');
  showScreen('screen-1');
}

// Close settings when clicking outside the panel
document.addEventListener('click', function(e) {
  const panel = document.getElementById('settings-panel');
  if (panel && panel.classList.contains('open')) {
    // Don't close if click was on the settings toggle button itself (any variant)
    const isToggleBtn = e.target.closest('.db-settings-btn') ||
                        e.target.closest('.header-nav-btn');
    if (!panel.contains(e.target) && !isToggleBtn) {
      closeSettings();
    }
  }
});

function buildMissionManifesto(name, miniText) {
  const p2 = ensurePhase2();
  return escapeHTML(cleanMissionText(p2.missionStatement || buildMissionFallback()));
}

function hasScriptAt(idx) {
  return !!state.videos['script_v' + idx];
}

function getNextScriptIndex(videos) {
  // Skip videos the user explicitly skipped — the dashboard CTA should never
  // route someone back into a video they chose to pass on. They can still
  // return to a skipped video from its own card.
  return videos.findIndex((_, i) => !hasScriptAt(i) && state.videoStatus[i] !== 'skipped');
}

function getNextUnfilmedIndex(videos) {
  return videos.findIndex((_, i) => state.videoStatus[i] !== 'filmed');
}

function hasFirstScriptPrep() {
  const level = state.level || 1;
  const p2 = ensurePhase2();
  if (level === 1) {
    return !!(state.mvoQ2 || state.mvoQ3 || state.mvoQ4 || state.topicFreewrite || p2.knowledgeContext);
  }
  return !!(state.mvoQ2 || state.mvoQ3 || state.mvoQ4 || p2.firstScriptNotes);
}

// ── POINTS PANEL + WEALTH VAULT ───────────────────────
// Dashboard strip (milestone + progress, tap to open) and the full vault:
// eight faceted gems earned at milestones, a money pile that grows with
// total points, and the numbered breakdown for people who love numbers.
// Data comes from computePoints(state) in js/points.js.

const POINTS_LABELS = {
  onboarding_complete: 'Completed your onboarding',
  starter_context: 'Shared your story and context',
  audience_context: 'Described your audience',
  message_context: 'Named your core message',
  mvo_q4_answered: 'Answered the deep question',
  first_script_notes: 'Added extra script notes',
  scripts_generated: 'Scripts created',
  all_seven_scripts: 'All 7 scripts complete',
  scripts_locked: 'Scripts locked in',
  videos_filmed: 'Videos filmed',
  videos_posted: 'Videos posted',
  post_url_bonus: 'Shared your video links',
  sponsor_clicks: 'Explored the creator tools',
  graduation_watched: 'Watched the Graduation Event',
  call_scheduled: 'Scheduled your 1-1 with David Bee'
};

const GEM_COLORS = {
  amethyst: ['#c4b5fd', '#7c3aed'],
  topaz:    ['#fde68a', '#d97706'],
  emerald:  ['#6ee7b7', '#059669'],
  sapphire: ['#93c5fd', '#2563eb'],
  ruby:     ['#fca5a5', '#dc2626'],
  opal:     ['#c4b5fd', '#22d3ee'],
  diamond:  ['#f0f9ff', '#60a5fa'],
  gold:     ['#fde047', '#f59e0b']
};

function _gemSVG(gem, earned, size) {
  const c = GEM_COLORS[gem] || GEM_COLORS.diamond;
  const gid = 'gg-' + gem + (earned ? '-on' : '-off');
  const light = earned ? c[0] : '#5a6b6b';
  const dark = earned ? c[1] : '#2c3a3a';
  const glow = earned ? `filter="url(#glow-${gem})"` : '';
  return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" class="vault-gem-svg${earned ? ' gem-earned' : ''}" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${light}"/>
        <stop offset="100%" stop-color="${dark}"/>
      </linearGradient>
      ${earned ? `<filter id="glow-${gem}" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="2.4" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>` : ''}
    </defs>
    <g ${glow} opacity="${earned ? 1 : 0.45}">
      <polygon points="22,12 42,12 52,26 32,54 12,26" fill="url(#${gid})"/>
      <polygon points="22,12 42,12 38,26 26,26" fill="#ffffff" opacity="0.32"/>
      <polygon points="22,12 26,26 12,26" fill="#ffffff" opacity="0.14"/>
      <polygon points="42,12 52,26 38,26" fill="#000000" opacity="0.12"/>
      <polygon points="12,26 26,26 32,54" fill="#000000" opacity="0.18"/>
      <polygon points="38,26 52,26 32,54" fill="#000000" opacity="0.3"/>
      <polygon points="26,26 38,26 32,54" fill="#ffffff" opacity="0.1"/>
    </g>
  </svg>`;
}

function _moneyPileSVG(ratio) {
  // Wealth grows with points: bill stacks rise, coins pile up, one layer at
  // a time. Pure visual metaphor; the numbers live in the breakdown below.
  const steps = 6;
  const visible = Math.max(ratio > 0 ? 1 : 0, Math.round(ratio * steps));
  let bills = '';
  for (let i = 0; i < 3; i++) {
    const on = visible >= (i + 1) * 2;
    const y = 46 - i * 9;
    bills += `<g opacity="${on ? 1 : 0.12}">
      <rect x="${14 + i * 3}" y="${y}" width="52" height="8" rx="2" fill="#2f9e63"/>
      <rect x="${14 + i * 3}" y="${y}" width="52" height="8" rx="2" fill="none" stroke="#1c7a48" stroke-width="1"/>
      <circle cx="${40 + i * 3}" cy="${y + 4}" r="2.6" fill="#c9f2dc" opacity="0.9"/>
    </g>`;
  }
  let coins = '';
  for (let i = 0; i < 3; i++) {
    const on = visible >= i * 2 + 1;
    const cx = 86 + (i % 2) * 14;
    const cy = 50 - Math.floor(i / 2) * 9 - (i % 2) * 4;
    coins += `<g opacity="${on ? 1 : 0.12}">
      <ellipse cx="${cx}" cy="${cy}" rx="9" ry="7" fill="#f5c94c"/>
      <ellipse cx="${cx}" cy="${cy - 1.5}" rx="9" ry="7" fill="#fde68a"/>
      <text x="${cx}" y="${cy + 1.6}" text-anchor="middle" font-size="8" font-weight="800" fill="#b07d1a">$</text>
    </g>`;
  }
  return `<svg viewBox="0 0 112 60" class="vault-money-svg" aria-hidden="true">${bills}${coins}</svg>`;
}

const MILESTONES_SEEN_KEY = 'sis_milestones_seen_v1';

function buildPointsPanel() {
  const pts = computePoints(state);
  const wrap = document.createElement('div');
  wrap.className = 'db-points-panel';
  wrap.id = 'db-points-panel';

  const current = pts.earnedCount > 0 ? pts.milestones[pts.earnedCount - 1] : null;
  const stripTitle = current ? current.name : 'Just Getting Started';
  const nextLine = pts.nextMilestone
    ? (pts.nextMilestone.at - pts.total) + ' points to ' + pts.nextMilestone.name
    : 'Every milestone earned. Incredible.';

  const miniGems = pts.milestones.map(m => _gemSVG(m.gem, m.earned, 16)).join('');

  const gemGrid = pts.milestones.map(m => `
    <div class="vault-gem-slot${m.earned ? ' earned' : ''}" title="${escapeHTML(m.name)} at ${m.at} points">
      ${_gemSVG(m.gem, m.earned, 44)}
      <div class="vault-gem-name">${escapeHTML(m.name)}</div>
      <div class="vault-gem-at">${m.earned ? 'Earned' : m.at + ' pts'}</div>
    </div>`).join('');

  const rows = Object.keys(pts.breakdown).map(k => {
    const v = pts.breakdown[k];
    const p = (typeof v === 'object') ? v.points : v;
    const count = (typeof v === 'object' && v.count) ? ' ×' + v.count : '';
    return `<div class="vault-row"><span>${escapeHTML(POINTS_LABELS[k] || k)}${count}</span><strong>+${p}</strong></div>`;
  }).join('') || '<div class="vault-row muted-row"><span>Your first points are one step away</span></div>';

  wrap.innerHTML = `
    <button class="db-points-strip" onclick="toggleVaultPanel()" aria-expanded="false">
      <div class="dbp-left">
        <span class="dbp-eyebrow">Your Progress</span>
        <span class="dbp-milestone">${escapeHTML(stripTitle)}</span>
      </div>
      <div class="dbp-mid">
        <div class="dbp-bar"><div class="dbp-bar-fill" style="width:${pts.progressToNext}%"></div></div>
        <span class="dbp-next">${pts.total} points · ${escapeHTML(nextLine)}</span>
      </div>
      <div class="dbp-right">
        <span class="dbp-gems-mini">${miniGems}</span>
        <span class="dbp-arrow" id="vault-arrow">▼</span>
      </div>
    </button>
    <div class="vault-body" id="vault-body" style="display:none;">
      <div class="vault-gems">${gemGrid}</div>
      <div class="vault-money">
        ${_moneyPileSVG(pts.maxTotal ? pts.total / pts.maxTotal : 0)}
        <div class="vault-money-caption">Your wealth is building. ${pts.total} of ${pts.maxTotal} points.</div>
      </div>
      <div class="vault-breakdown">
        <div class="vault-breakdown-title">How you earned it</div>
        ${rows}
      </div>
    </div>`;

  _checkMilestoneCelebration(pts, wrap);
  return wrap;
}

function toggleVaultPanel() {
  const body = document.getElementById('vault-body');
  const arrow = document.getElementById('vault-arrow');
  const strip = document.querySelector('.db-points-strip');
  if (!body) return;
  const open = body.style.display !== 'none';
  body.style.display = open ? 'none' : 'block';
  if (arrow) arrow.style.transform = open ? '' : 'rotate(180deg)';
  if (strip) strip.setAttribute('aria-expanded', String(!open));
}

// Confetti + gem flash when a new milestone was crossed since last visit.
// First-ever render just records the baseline so returning users are not
// greeted with retroactive confetti spam.
function _checkMilestoneCelebration(pts, wrap) {
  let seen = null;
  try { seen = localStorage.getItem(MILESTONES_SEEN_KEY); } catch(e) {}
  if (seen === null) {
    try { localStorage.setItem(MILESTONES_SEEN_KEY, String(pts.earnedCount)); } catch(e) {}
    return;
  }
  const seenCount = parseInt(seen, 10) || 0;
  if (pts.earnedCount > seenCount) {
    try { localStorage.setItem(MILESTONES_SEEN_KEY, String(pts.earnedCount)); } catch(e) {}
    setTimeout(() => {
      launchConfetti();
      const slots = wrap.querySelectorAll('.vault-gem-slot.earned');
      const newest = slots[slots.length - 1];
      if (newest) newest.classList.add('gem-just-earned');
      // Auto-open the vault so they see what they just earned
      const body = document.getElementById('vault-body');
      if (body && body.style.display === 'none') toggleVaultPanel();
    }, 600);
  } else if (pts.earnedCount < seenCount) {
    // Start-over path — resync quietly
    try { localStorage.setItem(MILESTONES_SEEN_KEY, String(pts.earnedCount)); } catch(e) {}
  }
}

function buildPlan(){
  const name = state.name || 'You';
  const p2 = ensurePhase2();
  const commitmentText = p2.commitmentDeclaration || buildCommitmentDeclaration();
  const videos = getVideos();
  const videoStatus = state.videoStatus || {};
  const filmedCount = Object.values(videoStatus).filter(s => s === 'filmed').length;
  const totalVideos = videos.length;
  const nextScriptIdx = getNextScriptIndex(videos);
  const nextUnfilmedIdx = getNextUnfilmedIndex(videos);

  // ── Dashboard header ──────────────────────────────────
  const dbName = document.getElementById('db-name');
  const dbPill = document.getElementById('db-level-pill');
  const dbSummary = document.getElementById('db-progress-summary');
  const dbActions = document.getElementById('db-actions');
  const dbGreeting = document.querySelector('.db-greeting');

  if (dbName) dbName.textContent = name !== 'You' ? name : 'Your Dashboard';
  // First visit vs returning — check localStorage flag
  if (dbGreeting) {
    const hasReturned = localStorage.getItem('sis_returned');
    if (!hasReturned) {
      dbGreeting.textContent = filmedCount > 0 ? 'Welcome back' : 'Welcome';
    } else {
      dbGreeting.textContent = 'Welcome back';
    }
    localStorage.setItem('sis_returned', '1');
  }
  const levelLabel = state.level === 1 ? 'Level 1 — Relatable Hero' : 'Level 2: The Heroic Leader';
  if (dbPill) dbPill.textContent = levelLabel;
  if (dbSummary) dbSummary.textContent = '';
  if (dbActions) {
    const activeLevel = Number(state.level || 1);
    const hasMap = journeyAnswersForLevel(activeLevel).some(v => String(v || '').trim());
    const mapBtnLabel = hasMap ? '🗺️ Story Map & Questions →' : '🗺️ Build My 7-Part Story Map →';
    dbActions.innerHTML = `<button type="button" class="btn-secondary db-journey-btn" onclick="openJourneyMapFromDashboard()">${mapBtnLabel}</button>`;
  }

  const output = document.getElementById('plan-output');
  output.innerHTML = '';

  // ── HERO — progress ring + CTA ────────────────────────
  const pct = Math.round((filmedCount / totalVideos) * 100);
  const circumference = 2 * Math.PI * 40;
  const dash = (filmedCount / totalVideos) * circumference;
  const gap = circumference - dash;

  const resumeLabel = filmedCount === totalVideos
    ? 'Review All Scripts'
    : nextScriptIdx >= 0
      ? (nextScriptIdx === 0 ? 'Build Script 1 →' : 'Build Script ' + (nextScriptIdx + 1) + ' →')
      : nextUnfilmedIdx < 0
        ? 'Review Your Scripts'
        : 'Film Video ' + (nextUnfilmedIdx + 1) + ' →';

  const heroStatusLine = filmedCount === totalVideos
    ? '🎉 All ' + totalVideos + ' videos filmed. You did it.'
    : nextScriptIdx >= 0
      ? (nextScriptIdx === 0 ? 'Start by building Script 1.' : 'Next up: build Script ' + (nextScriptIdx + 1) + '.')
    : filmedCount === 0
      ? 'Scripts ready. Time to film.'
      : filmedCount + ' of ' + totalVideos + ' filmed — keep going.';

  const hero = document.createElement('div');
  hero.className = 'db-hero';
  hero.innerHTML = `
    <div class="db-hero-ring">
      <svg viewBox="0 0 100 100" width="120" height="120">
        <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(50,184,184,0.12)" stroke-width="8"/>
        <circle cx="50" cy="50" r="40" fill="none" stroke="var(--teal)" stroke-width="8"
          stroke-dasharray="${dash} ${gap}"
          stroke-dashoffset="${circumference / 4}"
          stroke-linecap="round"
          style="transition:stroke-dasharray 0.6s ease;"/>
        <text x="50" y="46" text-anchor="middle" fill="var(--cream)"
          style="font-family:'Oswald',sans-serif;font-size:20px;font-weight:600;">${filmedCount}</text>
        <text x="50" y="62" text-anchor="middle" fill="var(--muted)"
          style="font-family:'Space Mono',monospace;font-size:9px;letter-spacing:0.1em;">OF ${totalVideos}</text>
      </svg>
    </div>
    <div class="db-hero-content">
      <div class="db-hero-status">${heroStatusLine}</div>
      <button class="db-hero-cta" onclick="resumeFromDashboard()">${resumeLabel}</button>

    </div>`;
  output.appendChild(hero);

  // ── POINTS PANEL + WEALTH VAULT ───────────────────────
  if (typeof buildPointsPanel === 'function') {
    try { output.appendChild(buildPointsPanel()); } catch(e) {
      console.error('[SeenInSeven] buildPointsPanel threw: ' + e.message);
    }
  }

  // ── MISSION — collapsed by default ────────────────────
  const missionLine = buildMissionManifesto(name, commitmentText);

  const missionEl = document.createElement('div');
  missionEl.className = 'db-mission-collapsed';
  missionEl.id = 'db-mission-block';
  missionEl.innerHTML = `
    <button class="db-mission-toggle" onclick="toggleMissionBlock()">
      <span class="db-mission-eyebrow">Your Mission</span>
      <span id="db-mission-arrow" class="db-mission-arrow">▼</span>
    </button>
    <div class="db-mission-body" id="db-mission-body" style="display:none;">
      <div class="db-mission-line">${missionLine}</div>
      <div class="db-mission-commit">
        ${escapeHTML(commitmentText)}
      </div>
    </div>`;
  output.appendChild(missionEl);

  // ── VIDEO GRID — compact cards ────────────────────────
  const gridLabel = document.createElement('div');
  gridLabel.className = 'db-grid-label';
  gridLabel.innerHTML = `<span>Your ${totalVideos} Scripts</span>`;
  output.appendChild(gridLabel);

  const grid = document.createElement('div');
  grid.className = 'db-video-grid';

  videos.forEach((v, i) => {
    const filmed = videoStatus[i] === 'filmed';
    const skipped = videoStatus[i] === 'skipped';
    const hasScript = !!state.videos['script_v' + i];
    const isLocked = hasScript && !!state.videos['locked_v' + i];
    const script = state.videos['script_v' + i] || '';
    const clean = finalScriptText(i, script, state.level || 1);
    const preview = clean ? clean.substring(0, 90) + (clean.length > 90 ? '…' : '') : 'Script not yet generated';

    const statusClass = filmed ? 'card-filmed' : hasScript ? 'card-ready' : 'card-pending';
    const statusIcon = filmed ? '✓' : isLocked ? '🔒' : hasScript ? '✎' : skipped ? '✕' : '–';
    const statusLabel = filmed ? 'Filmed' : isLocked ? 'Locked' : hasScript ? 'Draft' : skipped ? 'Skipped' : 'Pending';

    // Skipped videos are never locked — the user chose to pass and can return anytime.
    const card = document.createElement('div');
    card.className = 'db-video-card ' + statusClass + (!hasScript && !skipped && i !== nextScriptIdx ? ' card-locked' : '');
    card.id = 'dbcard-' + i;
    card.innerHTML = `
      <div class="dbc-header">
        <div class="dbc-num">0${i + 1}</div>
        <div class="dbc-title">${v.title}</div>
        <div class="dbc-status">
          <span class="dbc-status-icon">${statusIcon}</span>
          <span class="dbc-status-label">${statusLabel}</span>
        </div>
      </div>
      <div class="dbc-preview">${preview}</div>
      <div class="dbc-links">
        ${hasScript
          ? `<button class="dbc-link primary" onclick="editScript(${i})">View →</button>`
          : (i === nextScriptIdx || skipped)
            ? `<button class="dbc-link primary" onclick="resumeToVideo(${i})">Generate →</button>`
            : `<span class="dbc-pending-label">Complete earlier scripts first</span>`}
        ${filmed
          ? `<span class="dbc-filmed-badge">✓ filmed</span>`
          : hasScript
            ? `<button class="dbc-link" onclick="markFilmedFromPlan(${i})">Mark Filmed</button>`
            : ''}
        ${hasScript ? `<button class="dbc-link" onclick="copyScriptFromDashboard(${i}, this)">Copy</button> <button class="dbc-link" onclick="exportSinglePDF(${i})">PDF</button> <button class="dbc-link" onclick="openVersionModal(${i})">Versions</button>` : ''}
      </div>
      ${filmed ? (() => {
        const vp = (state.videoPosted && state.videoPosted[i]) || {};
        return `<div class="dbc-posted-row">
          <label class="dbc-posted-check">
            <input type="checkbox" ${vp.posted ? 'checked' : ''} onchange="togglePosted(${i}, this.checked)">
            <span>I posted it</span>
          </label>
          ${vp.posted ? `<input type="url" class="dbc-post-url" placeholder="Paste your video link for bonus points"
            value="${escapeHTML(vp.url || '')}" onchange="setPostUrl(${i}, this.value)">` : ''}
        </div>`;
      })() : ''}`;
    grid.appendChild(card);
  });

  output.appendChild(grid);

  // ── L1 archive (L2 users) ─────────────────────────────
  if (state.level === 2 && journeyHasScripts(state.l1Videos)) {
    const l1label = document.createElement('div');
    l1label.className = 'db-grid-label';
    l1label.innerHTML = '<span class="db-l1-archive-label">✓ Level 1 — Relatable Hero (Archive)</span>';
    output.appendChild(l1label);

    const l1grid = document.createElement('div');
    l1grid.className = 'db-video-grid';
    level1Videos.forEach((v, i) => {
      const script = state.l1Videos['script_v' + i] || '';
      const clean = archivedScriptText(state.l1Videos, i, 1);
      const preview = clean ? clean.substring(0, 90) + '…' : '';
      const card = document.createElement('div');
      card.className = 'db-video-card card-filmed db-l1-card';
      card.innerHTML = `
        <div class="dbc-header">
          <div class="dbc-num db-l1-num">0${i + 1}</div>
          <div class="dbc-title db-l1-title">${v.title}</div>
          <div class="dbc-status"><span class="dbc-status-icon">✓</span></div>
        </div>
        <div class="dbc-preview">${preview}</div>
        <div class="dbc-links">
          ${clean ? `<button class="dbc-link primary" onclick="showL1ScriptModal(${i})">View →</button>` : '<span class="dbc-pending-label">No script saved</span>'}
        </div>`;
      l1grid.appendChild(card);
    });
    output.appendChild(l1grid);
  }

  // ── Tracker, affiliates, mission card ─────────────────
  buildPlanTracker();
  updatePartnerVisibility();

  if (state.level === 1) {
    document.getElementById('mission-label').textContent = filmedCount === totalVideos ? '🎉 Level 1 Complete' : '⭐ In Progress';
    document.getElementById('mission-title').textContent = filmedCount === totalVideos ? 'YOU SHOWED UP. NOW LEVEL UP.' : 'KEEP GOING.';
    document.getElementById('mission-cta').innerHTML = filmedCount === totalVideos ? `
      You just completed <strong style="color:var(--teal)">Level 1: The Relatable Hero</strong>.
      That's the foundation — most people never build it.<br><br>
      <strong>Your next move:</strong> Level 2: The Heroic Leader.<br><br>
      <button onclick="runItAgain()" style="background:var(--teal);color:#0f172a;font-family:'Oswald',sans-serif;font-size:18px;letter-spacing:0.1em;padding:13px 34px;border:none;border-radius:8px;cursor:pointer;margin-top:8px;">
        Start Level 2 — Skip the Setup →
      </button>` : `
      You have ${totalVideos - filmedCount} video${totalVideos - filmedCount !== 1 ? 's' : ''} left to film.
      Your scripts are ready. The camera is the only thing between you and done.<br><br>
      <button onclick="resumeFromDashboard()" style="background:var(--teal);color:#0f172a;font-family:'Oswald',sans-serif;font-size:18px;letter-spacing:0.1em;padding:13px 34px;border:none;border-radius:8px;cursor:pointer;margin-top:8px;">
        Resume Challenge →
      </button>`;
  } else {
    const l2Done = filmedCount === totalVideos;
    document.getElementById('mission-label').textContent = l2Done ? '🔥 Level 2 Complete' : '🔥 The Heroic Leader';
    document.getElementById('mission-title').textContent = l2Done ? 'YOU JUST PROVED YOUR VOICE WORKS.' : 'KEEP BUILDING.';
    document.getElementById('mission-cta').innerHTML = l2Done ? `
      <strong style="color:var(--cream)">Now let's build the business you deserve.</strong><br><br>
      The Momentum Hub gives you unlimited unique scripts, a daily entrepreneurial roadmap, and live support, forever.<br><br>
      <a href="https://content.coloradomastermind.com/yeees" target="_blank"
        style="display:inline-block;background:var(--green);color:#0f172a;font-family:'Oswald',sans-serif;font-size:18px;letter-spacing:0.1em;padding:13px 34px;border-radius:8px;text-decoration:none;margin-top:8px;">
        Continue →
      </a>` : `
      You have ${totalVideos - filmedCount} video${totalVideos - filmedCount !== 1 ? 's' : ''} left to film.<br><br>
      <button onclick="resumeFromDashboard()" style="background:var(--teal);color:#0f172a;font-family:'Oswald',sans-serif;font-size:18px;letter-spacing:0.1em;padding:13px 34px;border:none;border-radius:8px;cursor:pointer;margin-top:8px;">
        Resume →
      </button>`;
  }
}

function toggleMissionBlock() {
  const body = document.getElementById('db-mission-body');
  const arrow = document.getElementById('db-mission-arrow');
  if (!body) return;
  const isOpen = body.style.display !== 'none';
  body.style.display = isOpen ? 'none' : 'block';
  if (arrow) arrow.textContent = isOpen ? '▼' : '▲';
}

function resumeToVideo(idx) {
  currentVideoIndex = idx;
  const videos = getVideos();
  buildVideoDots('vi-dots');
  if (idx === 0 && !state.videos['script_v0']) {
    if (hasFirstScriptPrep()) {
      editingFromPlan = false;
      showScriptView(0);
      return;
    }
    goToMvoScreen();
    window.scrollTo(0, 0);
    return;
  }
  renderVideoPrompts(idx);
  showScreen('screen-7');
  currentIndex = screenOrder.indexOf('screen-7');
  window.scrollTo(0, 0);
}

function togglePlanRow(i){
  const row=document.getElementById('pvrow-'+i);
  row.classList.toggle('open');
  const arrow=document.getElementById('arrow-'+i);
  if(arrow) arrow.style.transform = row.classList.contains('open') ? 'rotate(180deg)' : '';
}

function toggleL1PlanRow(i){
  const row=document.getElementById('l1pvrow-'+i);
  if(row) row.classList.toggle('open');
  const arrow=document.getElementById('l1arrow-'+i);
  if(arrow) arrow.style.transform = row && row.classList.contains('open') ? 'rotate(180deg)' : '';
}

// Build the plan-page tracker (top slot):
// filmed → green ✓   |   script ready → gold ✎   |   not started → dim   |   skipped → red ✕
function buildPlanTracker() {
  const el = document.getElementById('tracker-slot-plan');
  if (!el) return;
  const videos = getVideos();
  const labels = videos.map((_,i) => 'V'+(i+1));

  function makeItem(label, st, hasScript, isL2, idx, isL1Ghost) {
    const isLocked = !!hasScript && idx !== null && !!state.videos['locked_v' + idx];
    let cls, statusIcon;
    if (st === 'filmed') {
      cls = 'vt-done'; statusIcon = '✓';
    } else if (isLocked) {
      // Locked takes priority over skipped — user came back to this video
      cls = 'vt-locked-in'; statusIcon = '🔒';
    } else if (hasScript && st !== 'skipped') {
      cls = 'vt-ready'; statusIcon = '✎';
    } else if (st === 'skipped' && !hasScript) {
      cls = 'vt-skipped'; statusIcon = '✕';
    } else if (st === 'skipped' && hasScript) {
      // Skipped but now has a script — show as ready (user generated after skipping)
      cls = 'vt-ready'; statusIcon = '✎';
    } else {
      cls = 'vt-locked'; statusIcon = '–';
    }
    const l2Class    = isL2      ? ' vt-l2-item vt-plan-l2' : '';
    const ghostClass = isL1Ghost ? ' vt-l1-ghost' : '';
    const clickable  = (idx !== null && hasScript) ? ' vt-clickable' : '';
    const clickAttr  = (idx !== null && hasScript)
      ? ` onclick="editScript(${idx})" title="Jump to Video ${idx+1}"`
      : '';
    return `<div class="vt-item${l2Class}${ghostClass}${clickable} ${cls}"${clickAttr}>`+
      `<div class="vt-label">${label}</div>`+
      `<div class="vt-status">${statusIcon}</div>`+
      `</div>`;
  }

  let html = '';
  if (state.level === 2 && (
    journeyHasScripts(state.l1Videos) || Object.keys(state.l1VideoStatus || {}).length > 0
  )) {
    const l1Row = labels.map((lbl,i) =>
      makeItem(lbl, state.l1VideoStatus[i], !!state.l1Videos?.['script_v'+i], false, null, true)
    ).join('');
    const l2Row = labels.map((lbl,i) =>
      makeItem(lbl, state.videoStatus[i], !!state.videos['script_v'+i], true, i, false)
    ).join('');
    html = `<div class="vt-dual-wrap">`+
      `<div class="vt-row-label">L1 — RELATABLE HERO</div><div class="vt-row">${l1Row}</div>`+
      `<div class="vt-row-label vt-l2-label">L2: THE HEROIC LEADER</div><div class="vt-row">${l2Row}</div>`+
      `</div>`;
  } else {
    html = labels.map((lbl,i) => {
      const isL2 = state.level === 2;
      return makeItem(lbl, state.videoStatus[i], !!state.videos['script_v'+i], isL2, i, false);
    }).join('');
  }
  el.innerHTML = html;
}

// ── L1 ARCHIVE SCRIPT VIEWER ─────────────────────────
function showL1ScriptModal(idx) {
  const script = state.l1Videos && state.l1Videos['script_v' + idx] || '';
  const clean = archivedScriptText(state.l1Videos, idx, 1);
  if (!clean) return;
  const videos = level1Videos || [];
  const title = (videos[idx] && videos[idx].title) ? videos[idx].title : 'Script ' + (idx + 1);
  let modal = document.getElementById('l1-script-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'l1-script-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9800;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,10,10,0.7);backdrop-filter:blur(5px);';
    modal.innerHTML = '<div id="l1-script-modal-inner" style="width:min(680px,100%);max-height:82vh;overflow:auto;background:var(--card);border:1px solid var(--border);border-radius:14px;box-shadow:0 24px 80px rgba(0,0,0,0.4);">' +
      '<div style="position:sticky;top:0;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;background:var(--card);border-bottom:1px solid var(--border);">' +
      '<div id="l1-modal-title" style="font-family:\'Oswald\',sans-serif;font-size:17px;letter-spacing:0.04em;color:var(--teal);"></div>' +
      '<div style="display:flex;gap:8px;">' +
      '<button onclick="copyL1Script()" style="background:none;border:1px solid var(--border);border-radius:6px;padding:4px 10px;color:var(--muted);font-size:12px;cursor:pointer;font-family:\'Nunito\',sans-serif;">Copy</button>' +
      '<button onclick="closeL1ScriptModal()" style="background:none;border:1px solid var(--border);border-radius:6px;padding:4px 10px;color:var(--muted);font-size:12px;cursor:pointer;font-family:\'Nunito\',sans-serif;">Close</button>' +
      '</div></div>' +
      '<div id="l1-modal-body" style="padding:20px 22px;font-family:\'Lora\',serif;font-style:italic;font-size:18px;line-height:1.85;color:var(--cyan);white-space:pre-wrap;"></div>' +
      '</div>';
    modal.addEventListener('click', e => { if (e.target === modal) closeL1ScriptModal(); });
    document.body.appendChild(modal);
  }
  document.getElementById('l1-modal-title').textContent = 'L1 — Video ' + (idx + 1) + ': ' + title;
  document.getElementById('l1-modal-body').textContent = clean;
  modal.style.display = 'flex';
  modal._scriptText = clean;
}
function closeL1ScriptModal() {
  const modal = document.getElementById('l1-script-modal');
  if (modal) modal.style.display = 'none';
}
function copyL1Script() {
  const modal = document.getElementById('l1-script-modal');
  if (!modal || !modal._scriptText) return;
  navigator.clipboard && navigator.clipboard.writeText(modal._scriptText).catch(() => {});
}

// ── DASHBOARD HELPERS ─────────────────────────────────

// Resume from dashboard — jump to the next script that still needs to be created.
function resumeFromDashboard() {
  const videos = getVideos();
  let nextIdx = getNextScriptIndex(videos);
  if (nextIdx < 0) {
    nextIdx = getNextUnfilmedIndex(videos);
    if (nextIdx < 0) { showDashboard(); return; }
  }
  currentVideoIndex = nextIdx;
  buildVideoDots('video-dots');
  buildVideoDots('script-dots');
  buildVideoDots('vi-dots');

  if (state.videos['script_v' + nextIdx]) {
    editingFromPlan = false;
    showScriptView(nextIdx, true);
  } else if (nextIdx === 0) {
    if (hasFirstScriptPrep()) {
      editingFromPlan = false;
      showScriptView(0);
      window.scrollTo(0, 0);
      return;
    }
    goToMvoScreen();
  } else {
    renderVideoPrompts(nextIdx);
    showScreen('screen-7');
    currentIndex = screenOrder.indexOf('screen-7');
  }
  window.scrollTo(0, 0);
}

// Thumbs feedback handler
// Conditional affiliate visibility
function updatePartnerVisibility() {
  const filmedCount = Object.values(state.videoStatus || {}).filter(s => s === 'filmed').length;
  const partnerSection = document.getElementById('partner-section');
  const vubli = document.getElementById('partner-vubli');
  const temu  = document.getElementById('partner-temu');

  if (!partnerSection) return;

  const hasAnyScript = Object.keys(state.videos || {}).some(k => k.startsWith('script_v') && state.videos[k]);
  if (filmedCount >= 1 || hasAnyScript) {
    partnerSection.removeAttribute('data-locked');
    if (vubli) vubli.style.display = '';
  }
  if (filmedCount >= 3) {
    if (temu) temu.style.display = '';
  }

  // Engagement cards appear only when David has set their URLs
  const grad = document.getElementById('engage-graduation');
  const gradCta = document.getElementById('engage-graduation-cta');
  if (grad && ENGAGE_LINKS.graduation) {
    partnerSection.removeAttribute('data-locked');
    grad.style.display = '';
    if (gradCta) gradCta.href = ENGAGE_LINKS.graduation;
  }
  const call = document.getElementById('engage-call');
  const callCta = document.getElementById('engage-call-cta');
  if (call && ENGAGE_LINKS.schedule) {
    partnerSection.removeAttribute('data-locked');
    call.style.display = '';
    if (callCta) callCta.href = ENGAGE_LINKS.schedule;
  }
}

// ── ENGAGEMENT POINT HOOKS ────────────────────────────
// Sponsor/graduation/call actions persist two ways: state.engage for the
// instant client-side points display (works anonymous), and a logs event
// for the authoritative server-side computation.

function _refreshPointsPanel() {
  const old = document.getElementById('db-points-panel');
  if (!old || typeof buildPointsPanel !== 'function') return;
  const wasOpen = (() => {
    const body = document.getElementById('vault-body');
    return body && body.style.display !== 'none';
  })();
  const fresh = buildPointsPanel();
  old.replaceWith(fresh);
  if (wasOpen) toggleVaultPanel();
}

function trackSponsorClick(partner) {
  if (!state.engage) state.engage = {};
  const key = 'sponsor_' + partner;
  if (!state.engage[key]) {
    state.engage[key] = true;
    saveProgress();
    if (typeof logEvent === 'function') logEvent('sponsor_clicked', { partner: partner });
    _refreshPointsPanel();
  }
  return true; // let the link navigate
}

function openEngageLink(kind) {
  const url = kind === 'graduation' ? ENGAGE_LINKS.graduation : ENGAGE_LINKS.schedule;
  if (!url) return false;
  if (!state.engage) state.engage = {};
  const key = kind === 'graduation' ? 'graduation' : 'call';
  if (!state.engage[key]) {
    state.engage[key] = true;
    saveProgress();
    if (typeof logEvent === 'function') {
      logEvent(kind === 'graduation' ? 'graduation_watched' : 'call_scheduled', {});
    }
    _refreshPointsPanel();
  }
  return true; // href is set by updatePartnerVisibility; let the link navigate
}

// ── POSTED TRACKING (points: posted + optional URL bonus) ────────────
function togglePosted(idx, checked) {
  if (!state.videoPosted) state.videoPosted = {};
  const prev = state.videoPosted[idx] || {};
  state.videoPosted[idx] = { posted: !!checked, url: prev.url || '' };
  saveProgress();
  if (typeof queuePostedSave === 'function') {
    queuePostedSave(idx, state.level || 1, !!checked, prev.url || '');
  }
  if (checked && typeof logEvent === 'function') {
    logEvent('video_posted', { video_number: idx + 1, has_url: !!(prev.url) });
  }
  buildPlan(); // refresh card UI + points strip together
}

function setPostUrl(idx, value) {
  if (!state.videoPosted) state.videoPosted = {};
  const prev = state.videoPosted[idx] || {};
  const url = String(value || '').trim().slice(0, 500);
  state.videoPosted[idx] = { posted: prev.posted !== false, url: url };
  saveProgress();
  if (typeof queuePostedSave === 'function') {
    queuePostedSave(idx, state.level || 1, state.videoPosted[idx].posted, url);
  }
  if (url && typeof logEvent === 'function') {
    logEvent('video_posted', { video_number: idx + 1, has_url: true });
  }
  buildPlan();
}

// ── PDF EXPORT ────────────────────────────────────────
function showPdfModal() {
  document.getElementById('pdf-modal-overlay').classList.add('show');
}
function hidePdfModal() {
  document.getElementById('pdf-modal-overlay').classList.remove('show');
}

// Brand colors mirrored from css/app.css :root — keep these two in sync with
// --ink and --teal there. exportPDF() prints on a white background, so it
// intentionally does not reuse the rest of the dark-mode palette.
const PDF_BRAND = { ink: '#0D2828', teal: '#32B8B8' };

function exportPDF(mode) {
  hidePdfModal();
  if (typeof logEvent === 'function') {
    logEvent('pdf_exported', {
      mode: mode || 'all',
      level: state.level || null
    });
  }
  const name = state.name || 'Your';
  const videos = getVideos();
  const levelLabel = state.level === 1 ? 'Level 1: The Relatable Hero' : 'Level 2: The Heroic Leader';

  let html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
  <title>${name}'s Scripts — SeenInSeven</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,600;1,400;1,700&family=Oswald:wght@500;600&family=Space+Mono&display=swap');
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family: Georgia, serif; background:#fff; color:#111; padding:48px 56px; max-width:720px; margin:0 auto; }
    .doc-header { border-bottom:2px solid ${PDF_BRAND.ink}; padding-bottom:20px; margin-bottom:36px; }
    .doc-title { font-family:'Oswald',sans-serif; font-size:32px; color:${PDF_BRAND.ink}; letter-spacing:0.04em; margin-bottom:6px; }
    .doc-sub { font-family:'Space Mono',monospace; font-size:11px; color:${PDF_BRAND.teal}; letter-spacing:0.16em; text-transform:uppercase; }
    .section-label { font-family:'Space Mono',monospace; font-size:9px; letter-spacing:0.2em; text-transform:uppercase; color:#999; margin-bottom:6px; }
    .video-block { page-break-inside:avoid; margin-bottom:44px; padding-bottom:36px; border-bottom:1px solid #e5e5e5; }
    .video-block:last-child { border-bottom:none; }
    .video-num { font-family:'Oswald',sans-serif; font-size:13px; letter-spacing:0.1em; color:${PDF_BRAND.teal}; margin-bottom:4px; }
    .video-title { font-family:'Oswald',sans-serif; font-size:24px; color:${PDF_BRAND.ink}; margin-bottom:16px; }
    .script-text { font-family:'Lora',serif; font-style:italic; font-size:17px; line-height:2.0; color:#222; white-space:pre-wrap; }
    .status-badge { display:inline-block; font-family:'Space Mono',monospace; font-size:9px; letter-spacing:0.12em; text-transform:uppercase; padding:3px 10px; border-radius:4px; margin-bottom:12px; }
    .status-filmed { background:#dcfce7; color:#166534; }
    .status-pending { background:#fef9c3; color:#854d0e; }
    .archive-header { font-family:'Oswald',sans-serif; font-size:18px; color:#166534; margin:48px 0 20px; padding-top:32px; border-top:2px solid #dcfce7; }
    @media print { body { padding:32px 40px; } }
  </style>
  </head><body>
  <div class="doc-header">
    <div class="doc-title">${name}'s Video Scripts</div>
    <div class="doc-sub">SeenInSeven · ${levelLabel}</div>
  </div>`;

  // Current level scripts
  videos.forEach((v, i) => {
    let script = state.videos['script_v'+i] || '';
    if (!script) {
      if(v.beats) script = v.beats().map(b=>b.text).join('\n\n');
      else if(v.compile) script = v.compile(state.videos);
    }
    const clean = finalScriptText(i, script, state.level || 1);
    const filmed = state.videoStatus[i] === 'filmed';
    const statusHtml = filmed
      ? `<span class="status-badge status-filmed">✓ Filmed</span>`
      : `<span class="status-badge status-pending">Not filmed yet</span>`;
    html += `
    <div class="video-block">
      <div class="video-num">VIDEO ${i+1} OF ${videos.length}</div>
      <div class="video-title">${v.title}</div>
      ${statusHtml}
      <div class="script-text">${clean}</div>
    </div>`;
  });

  // L1 archive if mode === 'all'
  if (mode === 'all' && journeyHasScripts(state.l1Videos)) {
    html += `<div class="archive-header">Level 1 Scripts — The Relatable Hero</div>`;
    level1Videos.forEach((v, i) => {
      let script = state.l1Videos['script_v'+i] || '';
      if (!script && v.beats) script = v.beats().map(b=>b.text).join('\n\n');
      const clean = archivedScriptText(state.l1Videos, i, 1);
      html += `
      <div class="video-block">
        <div class="video-num">L1 VIDEO ${i+1} OF 7</div>
        <div class="video-title">${v.title}</div>
        <div class="script-text">${clean}</div>
      </div>`;
    });
  }

  html += `</body></html>`;

  // Open in a new tab and trigger print
  const win = window.open('', '_blank');
  win.document.write(html);
  win.document.close();
  win.onload = () => { win.focus(); win.print(); };
}

// ── SHOW DASHBOARD DIRECTLY (authenticated returning users) ───
function showDashboard(options = {}) {
  window._SIS_log && _SIS_log('showDashboard:start', { level: state.level, name: state.name });
  _dashboardShown = true;
  if (typeof logEvent === 'function') {
    logEvent('dashboard_viewed', {level: state.level || null});
  }

  if (screenOrder.length <= 2) {
    ensureFullOnboardingOrder();
  }

  try { buildPlan(); } catch(e) {
    console.error('[SeenInSeven] buildPlan threw: ' + e.message);
  }
  // Bypass showScreen's 200ms animation — activate plan-screen synchronously
  // to eliminate races with the async auth flow (onAuthStateChange + initAuth
  // both calling showDashboard can leave the animation timer in a bad state).
  transitioning = false;
  document.querySelectorAll('.screen.active, .screen.anim-out, .screen.anim-in').forEach(s => {
    s.classList.remove('active', 'anim-out', 'anim-in');
  });
  const _planEl = document.getElementById('plan-screen');
  if (_planEl) _planEl.classList.add('active');

  currentIndex = screenOrder.indexOf('plan-screen');
  updateAppBackButton('plan-screen');
  if (options.remember !== false) rememberResumeState('plan-screen');
  window.scrollTo(0, 0);
  window._SIS_log && _SIS_log('showDashboard:done', 'plan-screen activated synchronously');

  // Update header username and show nav
  const _usernameEl = document.getElementById('header-username');
  if (_usernameEl) _usernameEl.textContent = state.name || '';
  const _navEl = document.getElementById('header-nav');
  if (_navEl) _navEl.style.display = 'flex';
  const _dashBtn = document.getElementById('header-dashboard-btn');
  if (_dashBtn) _dashBtn.style.display = 'none';
  const _signInBtn = document.getElementById('header-signin-btn');
  if (_signInBtn) _signInBtn.style.display = 'none';

  if (typeof getCurrentUser === 'function' && !getCurrentUser()) {
    const toast = document.getElementById('verify-email-toast');
    if (toast) toast.style.display = 'flex';
  }
}

// ── RESTART ───────────────────────────────────────────
async function restartWizard(){
  // Use the styled confirmation overlay
  const overlay = document.getElementById('start-over-confirm');
  if (overlay) { overlay.style.display = 'none'; }
  if (typeof logEvent === 'function') {
    logEvent('start_over_confirmed', {
      source: 'full_restart',
      level: state.level || null
    });
  }

  // Clear scripts and onboarding from state
  state.videos       = {};
  state.videoStatus  = {};
  state.videoAnswersByLevel = {};
  state.journeyMaps  = {1:[],2:[]};
  state.videoPosted  = {};  // server rows are deleted below, keep points in parity
  state.videoPostedByLevel = {1:{},2:{}};
  state.l1Videos     = null;
  state.l1VideoStatus= null;
  state.l2Videos     = null;
  state.l2VideoStatus= null;
  state.posted       = null;
  state.blocker      = null;
  state.history      = null;
  state.goal         = null;
  state.minigoal     = null;
  state.minigoalText = '';
  state.business     = null;
  state.mvoQ2        = null;
  state.mvoQ3        = null;
  state.mvoQ4        = null;
  state.topicFreewrite = '';
  state.name         = '';
  state.level        = null;
  state.engage       = {};
  resetPhase2();
  mvoQ2Skipped = false;
  maxProgressPct = 0;
  maxProgressL2Pct = 0;

  if (typeof clearPendingProgressSaves === 'function') clearPendingProgressSaves();

  // Clear the browser immediately, then wait for the authenticated reset to
  // finish so an old save cannot race back into a newly started journey.
  saveProgress({ skipDbSync: true });
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (user && typeof _sb !== 'undefined') {
    const results = await Promise.all([
      _sb.from('scripts').delete().eq('user_id', user.id),
      _sb.from('video_progress').delete().eq('user_id', user.id),
      _sb.from('onboarding').delete().eq('user_id', user.id),
      _sb.from('users').update({
        name: null, level: null, blocker: null, business_stage: null
      }).eq('id', user.id)
    ]);
    const failed = results.find(result => result && result.error);
    if (failed) console.error('[SeenInSeven] Full restart database reset failed:', failed.error);
  }

  // Reset progress bar
  const pbWrap = document.getElementById('progress-bar-wrap');
  if (pbWrap) pbWrap.classList.remove('progress-l1-complete','progress-l2-complete');
  const pfill = document.getElementById('progress-fill');
  const pfillL2 = document.getElementById('progress-fill-l2');
  if (pfill) pfill.style.width = '0%';
  if (pfillL2) { pfillL2.style.width = '0%'; pfillL2.style.opacity = '0'; }

  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem('sis_returned');
  } catch(e) {}
  _dashboardShown = false;
  ensureFullOnboardingOrder();
  currentIndex = screenOrder.indexOf('screen-1');
  currentVideoIndex = 0;
  closeSettings();
  showScreen('screen-1');
}

// ── MVO MINI-WIZARD ───────────────────────────────────


// ── AUTO-POPULATE MVO Q2 FROM ONBOARDING DATA ────────
function autoPopulateMvoQ2FromOnboarding() {
  if (state.mvoQ2 && state.mvoQ2.before_full) return;
  const customBlocker = ensurePhase2().custom && ensurePhase2().custom.blocker;
  if (customBlocker) {
    state.mvoQ2 = {
      before_short: customBlocker.split(' ').slice(0,5).join(' '),
      before_full: customBlocker
    };
    mvoQ2Skipped = true;
    return;
  }
  const blockerMap = {
    camera: {
      before_short: 'the camera thing',
      before_full: 'I have wanted to do this, but every time I think about filming, something shuts it down. The camera feels like a judgment I am not ready to face.'
    },
    ideas: {
      before_short: 'not knowing what to say',
      before_full: 'I sit down to plan a video and my mind goes completely blank. I know I have something worth sharing. I just cannot seem to get it out.'
    },
    procrastinating: {
      before_short: 'the endless delay',
      before_full: 'I have been meaning to start for longer than I want to admit. Life gets in the way, or I get in the way. It just keeps not happening.'
    },
    care: {
      before_short: 'worrying people will not care',
      before_full: 'I have wanted to post, but part of me keeps wondering if anyone will actually care. I do not want to put something real out there and feel embarrassed by the silence.'
    },
    nothing: {
      before_short: 'not being sure what my thing is',
      before_full: 'I have been holding off because I was not sure I had anything worth saying yet. What to talk about, who would care, whether I was the right person to even do this.'
    }
  };
  const historyMap = {
    few: {
      before_short: 'never finding consistency',
      before_full: 'I have posted before, but it never stuck. A video or two, feel weird about it, quietly stop. The pattern kept repeating and nothing ever changed.'
    },
    stops: {
      before_short: 'always falling off',
      before_full: 'I know the pattern well. Start strong, something happens, disappear for months. I have done it enough times that starting again feels like setting myself up to fail again.'
    },
    was: {
      before_short: 'losing the rhythm I had',
      before_full: 'I used to have a rhythm. Something broke it and I just never came back. It has been sitting in the back of my mind ever since, this thing I know I let slip away.'
    }
  };
  const primaryBlocker = (ensurePhase2().blockers && ensurePhase2().blockers[0]) || String(state.blocker || '').split(',').map(v => v.trim()).filter(Boolean)[0] || '';
  if (primaryBlocker && blockerMap[primaryBlocker]) {
    state.mvoQ2 = blockerMap[primaryBlocker];
    mvoQ2Skipped = true;
  } else if (state.history && historyMap[state.history]) {
    state.mvoQ2 = historyMap[state.history];
    mvoQ2Skipped = true;
  }
}

function renderMvoScreen() {
  const level = state.level || 1;
  const p2 = ensurePhase2();
  const mode = p2.mvoMode || 'simple';
  const title = document.getElementById('mvo2-question');
  const subtitle = document.getElementById('mvo2-subtitle');
  const simpleBtn = document.getElementById('mvo-simple-btn');
  const extendedBtn = document.getElementById('mvo-extended-btn');
  const helpBtn = document.getElementById('mvo-answer-help-btn');
  const container = document.getElementById('mvo2-cards');
  if (!container) return;
  if (title) title.textContent = level === 2 ? "Let's get your expert script ready." : "Let's get your script ready.";
  if (subtitle) subtitle.textContent = level === 2 ? 'Three questions. Your answers become the foundation of your first script.' : 'Answer what feels relevant. The more you add, the more the script sounds like you.';
  if (simpleBtn) simpleBtn.classList.toggle('active', mode === 'simple');
  if (extendedBtn) extendedBtn.classList.toggle('active', mode === 'extended');
  if (helpBtn) {
    const questionCount = level === 1 && mode === 'simple' ? 1 : (level === 2 && mode === 'extended' ? 4 : 3);
    helpBtn.textContent = questionCount === 1 ? 'ⓘ Need Help With This Answer?' : 'ⓘ Need Help With These Answers?';
  }

  if (level === 1) {
    autoPopulateMvoQ2FromOnboarding();
    const questions = mode === 'extended' ? [2,3,4] : [3];
    container.innerHTML = questions.map(qNum => renderMvoQuestion(qNum, level, mode)).join('');
  } else {
    container.innerHTML = [2,3,4].map(qNum => renderMvoQuestion(qNum, level, mode)).join('') +
      (mode === 'extended' ? renderMvoAnythingElse() : '');
  }
}

function setMvoMode(mode) {
  const p2 = ensurePhase2();
  p2.mvoMode = mode === 'extended' ? 'extended' : 'simple';
  saveProgress();
  renderMvoScreen();
}

// Navigate to screen-mvo2, rendering its content and syncing currentIndex.
// Callers that also need window.scrollTo(0,0) still call it themselves right after —
// this helper only replaces the 3-line render/show/index pattern, not scroll behavior.
function goToMvoScreen() {
  renderVideoOneBridge();
  showScreen('screen-mvo2');
  currentIndex = screenOrder.indexOf('screen-mvo2');
}

function renderMvoQuestion(qNum, level, mode) {
  const data = MVO_DATA['q'+qNum][level];
  const selected = state['mvoQ'+qNum] || {};
  const showFreewrite = level === 1 || level === 2;
  const sub = getMvoSubtitle(qNum, level, mode);
  const chips = '<div class="mvo-chip-grid">' + data.cards.map(card => {
    const active = mvoCardMatches(selected, card);
    return '<button type="button" class="mvo-chip' + (active ? ' selected' : '') + '" onclick="selectMvoBriefCard(' + qNum + ',' + level + ',\'' + safeMvoCardKey(card.text) + '\')">' + card.icon + ' ' + escapeHTML(card.text) + '</button>';
  }).join('') + '</div>';
  const currentText = mvoAnswerText(qNum, level);
  const freewrite = showFreewrite
    ? '<div class="mvo-freewrite-wrap"><label class="input-label">' + getMvoFreewriteLabel(qNum, level, mode) + '</label><textarea class="text-input" rows="3" placeholder="' + escapeHTML(getMvoPlaceholder(qNum, level, mode)) + '" oninput="setMvoFreewrite(' + qNum + ',' + level + ', this.value)">' + escapeHTML(currentText) + '</textarea></div>'
    : '';
  return '<div class="mvo-brief-question"><div class="mvo-brief-title">' + escapeHTML(data.question) + '</div><div class="mvo-brief-sub">' + escapeHTML(sub) + '</div>' + chips + freewrite + '</div>';
}

function renderMvoAnythingElse() {
  const p2 = ensurePhase2();
  return '<div class="mvo-brief-question"><div class="mvo-brief-title">Anything else you would like to add?</div><div class="mvo-brief-sub">Add any detail that would help this first script feel more accurate, specific, or useful.</div><div class="mvo-freewrite-wrap"><label class="input-label">Use your words.</label><textarea class="text-input" rows="3" maxlength="1200" placeholder="Anything else we should know before building this first script?" oninput="setMvoFirstScriptNotes(this.value)">' + escapeHTML(p2.firstScriptNotes || '') + '</textarea></div></div>';
}

function safeMvoCardKey(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getMvoCard(qNum, level, text) {
  const data = MVO_DATA['q'+qNum][level];
  return (data.cards || []).find(card => card.text === text);
}

function mvoCardMatches(selected, card) {
  if (!selected || !card) return false;
  const keys = ['text', 'village_full', 'before_full', 'catalyst_full', 'crack_full'];
  return keys.some(key => selected[key] && card[key] && selected[key] === card[key]);
}

function selectMvoBriefCard(qNum, level, text) {
  const card = getMvoCard(qNum, level, text);
  if (!card) return;
  state['mvoQ'+qNum] = card;
  saveProgress();
  renderMvoScreen();
}

function setMvoFreewrite(qNum, level, value) {
  const text = String(value || '').slice(0, 2000);
  const custom = { custom_text: text };
  if (qNum === 2 && level === 1) { custom.text = text; custom.before_short = text.split(' ').slice(0,5).join(' '); custom.before_full = text; }
  else if (qNum === 2 && level === 2) { custom.text = text; custom.village_full = text; custom.village_hook = 'If you are someone who needs ' + text; }
  else if (qNum === 3 && level === 1) { custom.text = text; custom.catalyst_full = text; }
  else if (qNum === 3 && level === 2) { custom.text = text; custom.before_full = text; }
  else if (qNum === 4 && level === 1) { custom.text = text; custom.village_full = text; custom.village_hook = 'If you are someone looking for ' + text; }
  else if (qNum === 4 && level === 2) { custom.text = text; custom.crack_full = text; }
  state['mvoQ'+qNum] = custom;
  saveProgress();
}

function setMvoFirstScriptNotes(value) {
  const p2 = ensurePhase2();
  p2.firstScriptNotes = String(value || '').slice(0, 1200);
  p2.firstVideoNote = p2.firstScriptNotes;
  saveProgress();
}

function renderVideoOneBridge() {
  const note = document.getElementById('video-one-note');
  if (note) note.value = ensurePhase2().firstVideoNote || ensurePhase2().firstScriptNotes || '';
  const storyPart = document.getElementById('video-one-story-part');
  const direction = journeyDirectionFor(0);
  if (storyPart) storyPart.innerHTML = direction
    ? `<section class="journey-direction-card">
        <div class="journey-direction-label">The story part we are using</div>
        <div class="journey-direction-copy">${escapeHTML(direction)}</div>
      </section>`
    : '';
}

function mvoAnswerText(qNum, level) {
  const answer = state['mvoQ'+qNum] || {};
  const mode = ensurePhase2().mvoMode || 'simple';
  if (answer.custom_text) return answer.custom_text;
  if (level === 1 && mode === 'extended') {
    if (qNum === 2) return answer.before_full || '';
    if (qNum === 3) return answer.catalyst_full || '';
    if (qNum === 4) return answer.village_full || '';
  }
  if (level === 1) return '';
  if (qNum === 2 && level === 2) return answer.village_full || '';
  if (qNum === 3 && level === 2) return answer.before_full || '';
  if (qNum === 4 && level === 2) return answer.crack_full || '';
  return '';
}

function getMvoSubtitle(qNum, level, mode) {
  if (level === 1 && mode === 'simple') return "Pick the one that's closest, then add anything the buttons don't quite capture.";
  if (level === 1 && qNum === 2) return 'Pick the closest one.';
  if (level === 1 && qNum === 3) return 'Pick the closest one.';
  if (level === 1 && qNum === 4) return 'Pick the closest one, or describe it below in your own words.';
  if (level === 2 && mode === 'simple') return "Pick the closest one, then add anything the choices don't capture.";
  return 'Use your own words if you want to give the script builder more context.';
}

function getMvoFreewriteLabel(qNum, level, mode) {
  if (level === 1 && mode === 'simple') return 'Add anything else that brought you here.';
  if (level === 2 && mode === 'simple') return "Add what the choices don't capture.";
  if (level === 2 && mode === 'extended') return 'Use your words.';
  return 'Say it your way.';
}

function getMvoPlaceholder(qNum, level, mode) {
  if (qNum === 2 && level === 1) return "What's actually been making this hard?";
  if (qNum === 3 && level === 1) return 'What finally made this feel like the right time?';
  if (qNum === 4 && level === 1) return "Describe what you want to talk about, who it's for, and why it matters to you.";
  return 'Describe this in your own words.';
}

function completeMvoBrief() {
  const level = state.level || 1;
  const note = document.getElementById('video-one-note');
  if (note) setMvoFirstScriptNotes(note.value);
  if (typeof logEvent === 'function') {
    logEvent('video_one_bridge_completed', {
      level: level,
      has_note: !!String(ensurePhase2().firstVideoNote || '').trim()
    });
  }
  currentVideoIndex = 0;
  showScriptView(0);
}

// ── VIDEO INTRO COPY ─────────────────────────────────

function renderFrameworkHTML(framework) {
  if (!framework || !framework.length) return '';
  const beats = framework.map((b, i) => {
    const arrow = i < framework.length - 1 ? '<span class="vi-arrow">→</span>' : '';
    return `<div class="vi-beat"><span class="vi-beat-name">${b.name}</span><span class="vi-beat-trigger">${b.trigger}</span></div>${arrow}`;
  }).join('');
  return `<div class="vi-framework"><div class="vi-framework-title">Script Framework</div><div class="vi-beats-row">${beats}</div></div>`;
}

function renderTriggersHTML(triggers) {
  if (!triggers || !triggers.length) return '';
  const tags = triggers.map(t => `<span class="vi-trigger-tag">${t}</span>`).join('');
  return `<div class="vi-triggers-section"><div class="vi-triggers-label">Psychological Triggers Active</div><div class="vi-triggers">${tags}</div></div>`;
}

function renderResultBadgeHTML(result) {
  if (!result) return '';
  return `<div class="vi-result-badge"><span>Result:</span>${result}</div>`;
}

function renderVideoIntro(videoNum) {
  const lv  = state.level || 1;
  const key = lv === 1 ? 'L1' : 'L2';
  const data = INTRO_COPY[videoNum] && INTRO_COPY[videoNum][key];
  if (!data) return;
  currentPreviewVideoNum = videoNum;
  currentVideoIndex = videoNum - 1;
  buildVideoDots('vi-dots');  // rebuild dots fresh so updateDots has elements to update
  // dots: active on current video (0-based index = videoNum - 1)
  updateDots(videoNum - 1);
  renderVideoTracker('preface');
  const labelEl  = document.getElementById('vi-label');
  const titleEl  = document.getElementById('vi-title');
  const bodyEl   = document.getElementById('vi-body');
  const badgeEl  = document.getElementById('vi-result-badge');
  const fwEl     = document.getElementById('vi-framework');
  const trigEl   = document.getElementById('vi-triggers');
  const makingEl = document.getElementById('vi-making');
  const shareEl  = document.getElementById('vi-share');
  const nextEl   = document.getElementById('vi-next');
  const btn      = document.getElementById('vi-ready-btn');
  if (labelEl)  labelEl.textContent  = data.label;
  if (titleEl)  titleEl.textContent  = data.title;
  if (bodyEl)   bodyEl.textContent   = SIMPLE_VIDEO_INTROS[videoNum - 1] || data.body;
  if (badgeEl)  badgeEl.innerHTML    = renderResultBadgeHTML(data.result);
  if (fwEl)     fwEl.innerHTML       = renderFrameworkHTML(data.framework);
  if (trigEl)   trigEl.innerHTML     = renderTriggersHTML(data.triggers);
  const orientation = VIDEO_ORIENTATION[videoNum - 1] || {};
  if (makingEl) makingEl.textContent = orientation.making || '';
  if (shareEl) shareEl.textContent = orientation.share || '';
  if (nextEl) nextEl.textContent = orientation.next || '';
  const details = document.getElementById('vi-more-details');
  if (details) details.open = false;
  if (btn)      btn.onclick = () => readyForVideo(videoNum - 1);
}

function readyForVideo(idx) {
  currentVideoIndex = idx;
  currentIndex = screenOrder.indexOf('screen-7');
  showScreen('screen-7');
  renderVideoPrompts(idx);
  window.scrollTo(0, 0);
}

// ── MVO BEAT COMPILER ─────────────────────────────────
function compileMvoBeats() {
  const level = state.level || 1;
  const name  = state.name || 'me';
  let q2 = state.mvoQ2 || {};
  let q3 = state.mvoQ3 || {};
  let q4 = state.mvoQ4 || {};
  // Apply any edits the user made on the V1 journal-prompts screen
  const sv = state.videos;
  if (level === 1) {
    if (sv.v0p1) q2 = Object.assign({}, q2, {before_full: sv.v0p1});
    if (sv.v0p2) q3 = Object.assign({}, q3, {catalyst_full: sv.v0p2});
  } else {
    if (sv.v0p0) q2 = Object.assign({}, q2, {village_full: sv.v0p0, village_hook: 'If you are someone who values '+sv.v0p0});
    if (sv.v0p1) q3 = Object.assign({}, q3, {before_full: sv.v0p1});
    if (sv.v0p2) q4 = Object.assign({}, q4, {crack_full: sv.v0p2});
  }
  if (level === 1) {
    const isComeback = String(state.posted || '').split(',').includes('consistent') || state.history === 'was';
    const hookText = isComeback
      ? 'Hey, I\'m ' + name + '. I\'m back. And I want to be honest with you about the fact that I was here before — and I stopped.'
      : 'Hey, I\'m ' + name + '. And I\'m doing something that honestly scares me a little bit.';
    const commitText = isComeback
      ? 'My name is ' + name + '. I was here before and I stopped. That is the honest truth. But I am back, and this time I have seven specific videos to get through — seven commitments I am making to myself right now.'
      : 'My name is ' + name + '. I am not promising forever. I am committing to seven videos. Seven videos to let you see who I am, what I care about, and whether anything I share is actually worth your time. That starts right now.';
    const forYouText = (q4.village_hook ? q4.village_hook + '... I am really glad you found this.' : 'I am making these for ' + (q4.village_full || 'people who are right where I was') + '. If that is you, I am really glad you found this.') + ' Stay with me for the next six.';
    return [
      {label:'HOOK',                    desc:'Grabs attention in the first two seconds — gives the viewer a reason to keep watching before you say anything else.',
                                        text: hookText},
      {label:'IDENTITY',                desc:'Opens with language that makes your exact viewer feel seen — signals who you are and who this is for.',
                                        text: q2.before_full || 'Something has been making it hard to take that first step.'},
      {label:'THE WAITING STRUGGLE',    desc:'Acknowledges the real frustration before offering anything — the internal tension that held you back.',
                                        text: q3.catalyst_full || 'Something finally made it clear that today was the day.'},
      {label:'THE START DECLARATION',   desc:'Closes the open loop — your commitment and the invitation for the right person to stay.',
                                        text: commitText + ' ' + forYouText}
    ];
  } else {
    const commitL2 = 'My name is '+name+'. Over these next seven videos, I am sharing the knowledge, experience, and lived perspective I have kept private for too long, even though I still do not feel fully ready.';
    const inviteL2 = 'If you have been here for a while, thank you for staying. If we have just met, follow along for the next six because I want you to see the full path rather than a polished introduction.';
    return [
      {label:'HOOK',                      desc:'Grabs attention in the first two seconds — gives the viewer a reason to keep watching before you say anything else.',
                                          text:'I have kept an important part of what I know out of sight for longer than I want to admit.'},
      {label:'WHO I HOPE SEES THIS',       desc:'Names the person the speaker hopes will recognize themselves without turning the introduction into a pitch.',
                                          text:q2.village_full||'I know there is a person who needs to hear the perspective I have kept private.'},
      {label:'WHY I STAYED QUIET',         desc:'Keeps the hesitation human and unresolved while showing why beginning now matters.',
                                          text:(q3.before_full||'Speaking openly has felt harder than continuing to wait.')+' '+(q4.crack_full||'Waiting no longer feels neutral.')},
      {label:'THE PUBLIC COMMITMENT',      desc:'Commits the speaker to the series and gives the viewer a relational reason to stay.',
                                          text: commitL2 + ' ' + inviteL2}
    ];
  }
}

function copyAllScripts(btn) {
  const videos = getVideos();
  let allText = '';
  videos.forEach(function(v, i) {
    var script = state.videos['script_v'+i] || '';
    if (!script) {
      if (v.beats) { script = v.beats().map(function(b){return b.text;}).join('\n\n'); }
      else if (v.compile) { script = v.compile(state.videos); }
      else if (v.prebuilt) { script = v.script(); }
    }
    var cleanScript = finalScriptText(i, script, state.level || 1);
    if (cleanScript) {
      allText += 'VIDEO ' + (i+1) + ' — ' + v.title + '\n\n' + cleanScript + '\n\n—\n\n';
    }
  });
  allText = allText.trim();
  if (!allText) {
    if (btn) { btn.textContent = '⚠️ No scripts yet'; setTimeout(function(){ btn.textContent='📋 Copy All 7 Scripts'; }, 2000); }
    return;
  }
  if (typeof logEvent === 'function') {
    logEvent('all_scripts_copied', {level: state.level || null});
  }
  var copied = function() {
    if (btn) { btn.textContent = '✅ All 7 Copied!'; }
    setTimeout(function() { if (btn) btn.textContent = '📋 Copy All 7 Scripts'; }, 2500);
  };
  navigator.clipboard.writeText(allText).then(copied).catch(function() {
    var ta = document.createElement('textarea');
    ta.value = allText; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy');
    document.body.removeChild(ta);
    copied();
  });
}

// ── SCRIPT VIEW HELPERS ────────────────────────────────
function setScriptView(view) {
  const beats     = document.getElementById('sv-beats');
  const clean     = document.getElementById('sv-clean');
  const gBtn      = document.getElementById('sv-guided-btn');
  const cBtn      = document.getElementById('sv-clean-btn');
  const rationale = document.getElementById('sv-rationale');

  if (view === 'clean' && !requireUnlockedScript(currentVideoIndex)) return;

  if (view === 'guided') {
    // Sync: if user edited the textarea, update the structured view before showing it
    const editor = document.getElementById('script-editor');
    if (editor && editor.value) {
      const idx = currentVideoIndex;
      const editKey = 'script_v' + idx;
      const sectionsKey = 'sections_v' + idx;
      const currentEditorText = editor.value;
      // Only sync if it differs from stored (user actually typed something)
      const stored = state.videos[editKey] || '';
      const storedClean = finalScriptText(idx, stored, state.level || 1);
      if (currentEditorText.trim() !== storedClean) {
        state.videos[editKey] = currentEditorText;
        const reParsed = typeof parseScriptSections === 'function' ? parseScriptSections(currentEditorText) : null;
        if (reParsed) {
          state.videos[sectionsKey] = reParsed;
          // Update each beat section text in the structured view
          Object.entries(reParsed).forEach(([key, val]) => {
            const el = document.getElementById('sv-section-text-' + key.replace(' ', '-'));
            if (el) el.textContent = val.trim();
          });
        }
      }
    }
    if (beats)     beats.style.display = 'block';
    if (clean)     clean.style.display = 'none';
    if (gBtn)      gBtn.classList.add('active');
    if (cBtn)      cBtn.classList.remove('active');
    if (rationale) rationale.style.display = 'block';
  } else {
    if (beats)     beats.style.display = 'none';
    if (clean)     clean.style.display = 'block';
    if (gBtn)      gBtn.classList.remove('active');
    if (cBtn)      cBtn.classList.add('active');
    if (rationale) rationale.style.display = 'none';
  }
}

function copyScript(btn) {
  // Get text from state (source of truth) — not the textarea which may be stale or hidden
  const text = finalScriptText(currentVideoIndex);
  // Also sync textarea value in case user expects it to match
  const editor = document.getElementById('script-editor');
  if (editor && !editor.value.trim() && text) editor.value = text;
  if (!text) return;
  if (typeof logEvent === 'function') {
    logEvent('script_copied', {
      video_number: currentVideoIndex + 1,
      level: state.level || 1,
      source: 'script_view'
    });
  }
  const showCopyTip = function() {
    var tip = document.getElementById('script-copy-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'script-copy-tip';
      tip.className = 'copy-tip';
      tip.textContent = '✏️  Now paste it into your teleprompter app and hit record.';
      var svCopyBtn = document.getElementById('sv-copy-btn');
      if (svCopyBtn && svCopyBtn.parentNode) svCopyBtn.parentNode.appendChild(tip);
      else if (btn && btn.parentNode) btn.parentNode.appendChild(tip);
    }
    tip.style.display = 'block';
    setTimeout(function() { if (tip) tip.style.display = 'none'; }, 5000);
  };
  navigator.clipboard.writeText(text).then(() => {
    if (btn) { btn.textContent = '✅ Copied!'; btn.classList.add('copied'); }
    showCopyTip();
    setTimeout(() => { if (btn) { btn.textContent = '📋 Copy Script'; btn.classList.remove('copied'); } }, 2000);
  }).catch(() => {
    // fallback
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy');
    document.body.removeChild(ta);
    if (btn) { btn.textContent = '✅ Copied!'; btn.classList.add('copied'); }
    showCopyTip();
    setTimeout(() => { if (btn) { btn.textContent = '📋 Copy Script'; btn.classList.remove('copied'); } }, 2000);
  });
}

// ── LOCAL STORAGE / RETURNING USER ────────────────────

function saveProgress(options = {}) {
  captureVideoAnswersByLevel();
  if (state.level) archiveActiveJourneyLevel(state.level);
  const phase2 = ensurePhase2();
  if (phase2.resume && resumePositionApplied) {
    phase2.resume.currentIndex = currentIndex;
    phase2.resume.journeyPart = journeyOnboardingIndex;
    phase2.resume.videoIndex = currentVideoIndex;
    phase2.resume.journeyMode = journeyMapMode;
    phase2.resume.journeyLevel = journeyMapLevel;
    phase2.resume.updatedAt = new Date().toISOString();
  }
  const data = {
    name:          state.name          || '',
    level:         state.level         || '',
    posted:        state.posted        || '',
    history:       state.history       || '',
    blocker:       state.blocker       || '',
    minigoal:      state.minigoal      || '',
    minigoalText:  state.minigoalText  || '',
    business:      state.business      || '',
    goal:          state.goal          || '',
    videoStatus:   state.videoStatus   || {},
    videos:        state.videos        || {},
    videoAnswersByLevel: state.videoAnswersByLevel || {},
    journeyMaps:   ensureJourneyMaps(),
    l1VideoStatus: state.l1VideoStatus || null,
    l1Videos:      state.l1Videos      || null,
    l2VideoStatus: state.l2VideoStatus || null,
    l2Videos:      state.l2Videos      || null,
    topicFreewrite:state.topicFreewrite|| '',
    mvoQ2:         state.mvoQ2         || null,
    mvoQ3:         state.mvoQ3         || null,
    mvoQ4:         state.mvoQ4         || null,
    phase2,
    videoPosted:   state.videoPosted   || {},
    videoPostedByLevel: ensureVideoPostedByLevel(),
    engage:        state.engage        || {},
    savedAt:       Date.now()
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch(e) {}
  // Queue DB sync — fires immediately if authenticated, deferred if not
  if (!options.skipDbSync) queueOnboardingSave();
}

function loadProgress() {
  // If there's a valid Supabase auth token in the hash, step aside —
  // onAuthStateChange will handle routing once it processes the token.
  // But don't skip on error hashes like #error=access_denied
  const hash = window.location.hash;
  if (hash && hash.includes('access_token') && !hash.includes('error')) return;

  // If there's an auth error in the hash, clear it and show screen-0 normally
  if (hash && hash.includes('error=')) {
    window.history.replaceState(null, '', window.location.pathname);
  }

  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    // Expire after 30 days
    if (Date.now() - data.savedAt > 30 * 24 * 60 * 60 * 1000) {
      localStorage.removeItem(SAVE_KEY);
      return;
    }
    if (data.name || data.level) {
      // Restore state
      if (data.name)        state.name        = data.name;
      if (data.level)       state.level       = Number(data.level);
      if (data.posted)      state.posted      = data.posted;
      if (data.history)     state.history     = data.history;
      if (data.blocker)     state.blocker     = data.blocker;
      if (data.minigoal)    state.minigoal    = data.minigoal;
      if (data.minigoalText) state.minigoalText = data.minigoalText;
      if (data.business)    state.business    = data.business;
      if (data.goal)        state.goal        = data.goal;
      if (data.videoStatus) state.videoStatus = data.videoStatus;
      if (data.videos)      state.videos      = data.videos;
      if (data.videoAnswersByLevel) state.videoAnswersByLevel = data.videoAnswersByLevel;
      if (data.journeyMaps) state.journeyMaps = data.journeyMaps;
      ensureJourneyMaps();
      if (data.mvoQ2)         state.mvoQ2         = data.mvoQ2;
      if (data.mvoQ3)         state.mvoQ3         = data.mvoQ3;
      if (data.mvoQ4)         state.mvoQ4         = data.mvoQ4;
      if (data.phase2)        state.phase2        = data.phase2;
      ensurePhase2();
      if (data.l1VideoStatus) state.l1VideoStatus = data.l1VideoStatus;
      if (data.l1Videos)      state.l1Videos      = data.l1Videos;
      if (data.l2VideoStatus) state.l2VideoStatus = data.l2VideoStatus;
      if (data.l2Videos)      state.l2Videos      = data.l2Videos;
      if (data.topicFreewrite)state.topicFreewrite= data.topicFreewrite;
      if (data.videoPosted)   state.videoPosted   = data.videoPosted;
      if (data.videoPostedByLevel) state.videoPostedByLevel = data.videoPostedByLevel;
      if (data.engage)        state.engage        = data.engage;
      if (data.mvoQ2 && (data.blocker || data.history)) mvoQ2Skipped = true;
      migrateJourneyLevelState();
      activateJourneyLevel(state.level);

      // Continue from the exact place they left instead of interrupting the flow.
      if (data.level && typeof resumeSavedWorkflow === 'function') {
        resumeSavedWorkflow();
        return;
      }

      // Has name but no level (partial onboarding) — show the banner
      const banner = document.getElementById('returning-banner');
      const nameEl = document.getElementById('rb-name-display');
      if (banner && nameEl) {
        banner.classList.add('visible');
        nameEl.textContent = data.name ? data.name + ' 👋' : '👋';
      }
    }
  } catch(e) {}
}

function resumeSavedWorkflow() {
  ensureFullOnboardingOrder();
  const resume = ensurePhase2().resume;
  if (!resume || !resume.screenId || resume.screenId === 'screen-script-loading') {
    resumePositionApplied = true;
    showDashboard({remember:false});
    return 'dashboard';
  }

  suppressResumeTracking = true;
  try {
    currentVideoIndex = Math.max(0, Math.min(6, Number(resume.videoIndex) || 0));
    journeyOnboardingIndex = Math.max(0, Math.min(6, Number(resume.journeyPart) || 0));
    journeyMapMode = resume.journeyMode || 'onboarding';
    // Onboarding always belongs to the member's own level. A saved 1 may be left from the old overwrite.
    journeyMapLevel = Number((journeyMapMode === 'onboarding' ? state.level : resume.journeyLevel) || state.level || 1) === 2 ? 2 : 1;
    resumePositionApplied = true;
    currentIndex = screenOrder.indexOf(resume.screenId);
    if (currentIndex < 0) currentIndex = 0;

    if (resume.screenId === 'plan-screen') {
      showDashboard({remember:false});
    } else if (resume.screenId === 'screen-journey-map') {
      renderJourneyMap();
      showScreen('screen-journey-map');
    } else if (resume.screenId === 'screen-journey-review') {
      currentIndex = screenOrder.indexOf('screen-journey-map');
      journeyMapMode = 'onboarding';
      if (ensurePhase2().storyDiscoveryMode !== 'imported') ensurePhase2().storyDiscoveryMode = 'self-review';
      renderJourneyMap();
      showScreen('screen-journey-map');
    } else if (resume.screenId === 'screen-mvo2') {
      renderVideoOneBridge();
      showScreen('screen-mvo2');
    } else if (resume.screenId === 'screen-video-intro') {
      renderVideoIntro(currentVideoIndex + 1);
      showScreen('screen-video-intro');
    } else if (resume.screenId === 'screen-7') {
      showScreen('screen-7');
      renderVideoPrompts(currentVideoIndex);
    } else if (resume.screenId === 'screen-script') {
      if (state.videos && state.videos['script_v' + currentVideoIndex]) _doShowScriptView(currentVideoIndex);
      else {
        showScreen('screen-7');
        renderVideoPrompts(currentVideoIndex);
      }
    } else {
      if (resume.screenId === 'screen-1') renderStoryDirectionCards();
      if (resume.screenId === 'screen-3') renderPostedCards();
      if (resume.screenId === 'screen-2a') renderChoiceGrid(BLOCKER_OPTIONS, 'blocker', 'blocker-choice-grid');
      if (resume.screenId === 'screen-commit-desire') renderCommitmentCards('desire');
      if (resume.screenId === 'screen-6') renderCommitmentDeclaration();
      if (resume.screenId === 'screen-recap') populateRecap();
      showScreen(resume.screenId);
    }
  } finally {
    suppressResumeTracking = false;
  }
  updateAppBackButton((document.querySelector('.screen.active') || {}).id || resume.screenId);
  return resume.screenId === 'plan-screen' ? 'dashboard' : 'resumed';
}

function continueSession() {
  document.getElementById('returning-banner').classList.remove('visible');
  // If they completed onboarding (level known), resume at the right place
  if (state.level) {
    ensureFullOnboardingOrder();
    resumeFromDashboard();
    window.scrollTo(0, 0);
  } else {
    goNext();
  }
}

function dismissBanner() {
  // Just hide the banner and let them start fresh locally
  // Don't sign out — they may want to keep their account
  localStorage.removeItem(SAVE_KEY);
  Object.keys(state).forEach(k => state[k] = k === 'videos' || k === 'videoStatus' || k === 'videoAnswersByLevel' ? {} : null);
  state.journeyMaps = {1:[],2:[]};
  state.name = ''; state.minigoalText = ''; state.topicFreewrite = '';
  resetPhase2();
  document.getElementById('returning-banner').classList.remove('visible');
}

// ── CONFETTI ──────────────────────────────────────────
function launchConfetti() {
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  canvas.style.display = 'block';
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#4ade80','#22d3ee','#f9a8d4','#fbbf24','#818cf8','#67e8f9','#a3e635'];
  const particles = [];
  for (let i = 0; i < 160; i++) {
    particles.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height - canvas.height,
      w: Math.random() * 10 + 5,
      h: Math.random() * 5 + 3,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: Math.random() * 4 - 2,
      vy: Math.random() * 4 + 3,
      angle: Math.random() * Math.PI * 2,
      spin: Math.random() * 0.2 - 0.1,
      opacity: 1
    });
  }

  let frame = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.angle += p.spin;
      if (frame > 80) p.opacity -= 0.015;
      if (p.y < canvas.height + 20 && p.opacity > 0) {
        alive = true;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.opacity);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w/2, -p.h/2, p.w, p.h);
        ctx.restore();
      }
    });
    frame++;
    if (alive && frame < 200) {
      requestAnimationFrame(draw);
    } else {
      canvas.style.display = 'none';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  draw();
}

// ── SUPABASE SESSION TRACKING ─────────────────────────
// Legacy anonymous tracking — kept for backwards compatibility during transition

// ── INIT ──────────────────────────────────────────────
(async () => {
  const s0 = document.getElementById('screen-0');
  if (s0) s0.style.visibility = 'hidden';

  let initResult = 'normal';
  try {
    initResult = await initAuth();
  } catch(e) {
    console.warn('[SeenInSeven] initAuth error:', e);
  }

  // If dashboard was shown, don't reveal screen-0 (it's already hidden behind plan-screen).
  // Only restore visibility when staying on the onboarding flow.
  if (initResult !== 'dashboard' && initResult !== 'resumed') {
    if (s0) s0.style.visibility = '';
  }

  const hash = window.location.hash;
  const hasMagicToken = hash && hash.includes('access_token') && !hash.includes('error=');

  if (window.location.pathname === '/dashboard') {
    if (initResult === 'dashboard') {
      // Already there
    } else if (state.level) {
      showDashboard();
    } else {
      window.history.replaceState(null, '', '/');
      loadProgress();
    }
  } else if (initResult !== 'dashboard' && initResult !== 'resumed') {
    if (hasMagicToken) {
      // Magic link — show a loading state while onAuthStateChange processes the token
      s0.classList.add('active');
      const s0inner = s0.querySelector('.screen-inner') || s0;
      const loadDiv = document.createElement('div');
      loadDiv.style.cssText = 'padding:60px 24px;text-align:center;';
      loadDiv.innerHTML = '<div style="font-family:\'Space Mono\',monospace;font-size:11px;letter-spacing:0.2em;color:var(--teal);text-transform:uppercase;margin-bottom:12px;">Signing you in...</div>';
      s0inner.prepend(loadDiv);
    } else {
      loadProgress();
    }
  }

  if (typeof logEvent === 'function') {
    logEvent('app_loaded', {source: 'init'});
  }
  const activeScreen = document.querySelector('.screen.active');
  updateProgress(activeScreen ? activeScreen.id : 'screen-0');
})();
