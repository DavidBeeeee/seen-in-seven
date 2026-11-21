const PROMPT_SUPABASE_URL = 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const PROMPT_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpkdGt3cHpkd256em1kd3J2bWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxNzA5MTgsImV4cCI6MjA5NTc0NjkxOH0.t1OPKb3YuzLxmGvJThUcWSSxkAEwa0sKaVFDCHSoPlE';
const PROMPT_ADMIN_EMAILS = new Set(['contact@davidbee.me', 'davidkamau.t@gmail.com', 'davidkamau@live.com']);
const PROMPT_DRAFT_KEY = 'sis_prompt_tester_draft_v1';
const PROMPT_WORKSPACE_KEY = 'sis_prompt_tester_workspace_v1';
const promptSb = supabase.createClient(PROMPT_SUPABASE_URL, PROMPT_SUPABASE_KEY, window.StudioEgress ? StudioEgress.clientOptions() : undefined);

const promptState = {
  session: null,
  users: [],
  onboarding: [],
  scripts: [],
  publishedSource: '',
  publishedSha: '',
  publishedBranch: '',
  publishConfigured: false,
  canUndoPublish: false,
  rawOutput: '',
  finalOutput: '',
  showRaw: false,
  draftHistory: [],
  draftEditBase: null,
  draftHistoryTimer: null,
  autosaveTimer: null,
  workspace: loadPromptWorkspace()
};

function promptEl(id) {
  return document.getElementById(id);
}

async function sendAdminLink(event) {
  event.preventDefault();
  const email = promptEl('admin-email').value.trim().toLowerCase();
  const message = promptEl('auth-message');
  if (!PROMPT_ADMIN_EMAILS.has(email)) {
    message.textContent = 'This email does not have administrator access.';
    message.className = 'message error';
    return;
  }
  message.textContent = 'Sending secure link...';
  message.className = 'message';
  const { error } = await promptSb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin + '/admin/seeninseven/prompt-tester' }
  });
  message.textContent = error ? error.message : 'Login link sent.';
  message.className = error ? 'message error' : 'message';
}

async function adminLogout() {
  await promptSb.auth.signOut();
  window.location.reload();
}

promptSb.auth.onAuthStateChange((event, session) => {
  if (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION') return;
  if (!session || !session.user) return;
  const email = String(session.user.email || '').toLowerCase();
  if (!PROMPT_ADMIN_EMAILS.has(email)) {
    promptEl('auth-message').textContent = 'This account does not have administrator access.';
    promptEl('auth-message').className = 'message error';
    return;
  }
  promptState.session = session;
  promptEl('auth-screen').hidden = true;
  promptEl('tester-app').hidden = false;
  promptEl('admin-user-email').textContent = email;
  setTimeout(async () => {
    try {
      const { error } = await promptSb.rpc('provision_admin_account');
      if (error) throw error;
      await initializePromptTester();
    } catch (error) {
      showBanner(error.message || 'The Prompt Tester could not be initialized.', true);
    }
  }, 0);
});

async function rpcData(name) {
  const { data, error } = await promptSb.rpc(name);
  if (error) throw error;
  return data || [];
}

async function initializePromptTester() {
  const [users, onboarding, scripts] = await Promise.all([
    rpcData('admin_get_users'),
    rpcData('admin_get_onboarding'),
    rpcData('admin_get_scripts'),
    loadPublishedBlueprint()
  ]);
  promptState.users = users;
  promptState.onboarding = onboarding;
  promptState.scripts = scripts.filter(script => script.is_current !== false);
  renderUserOptions();
  restoreWorkspaceControls();
  initializeEditor();
  promptEl('user-message-editor').addEventListener('input', saveCurrentRawMessage);
  refreshTestMessage(true);
  updateJumpButton();
}

async function loadPublishedBlueprint(preserveDraft) {
  const response = await fetch('/api/prompt-blueprint', {
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + promptState.session.access_token }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Published blueprint could not be loaded.');
  promptState.publishedSource = data.source || '';
  promptState.publishedSha = data.sha || '';
  promptState.publishedBranch = data.branch || '';
  promptState.publishConfigured = data.publishConfigured === true;
  promptState.canUndoPublish = data.canUndo === true;
  const commit = data.latestCommit || {};
  promptEl('published-status').textContent = (promptState.publishedBranch || 'Published') + ' ' + shortSha(commit.sha || promptState.publishedSha);
  promptEl('published-status').className = 'status-pill ' + (promptState.publishConfigured ? 'ready' : 'warning');
  promptEl('publish-meta').textContent = promptState.publishConfigured
    ? 'GitHub connected. Last change: ' + (commit.message || 'unknown commit').split('\n')[0]
    : 'Testing is ready. Publishing needs the restricted GitHub credential.';
  promptEl('publish-button').disabled = !promptState.publishConfigured;
  promptEl('undo-publish-button').disabled = !promptState.publishConfigured || !promptState.canUndoPublish;
  if (!preserveDraft) promptEl('blueprint-editor').value = promptState.publishedSource;
  return data;
}

function initializeEditor() {
  const editor = promptEl('blueprint-editor');
  const stored = loadStoredDraft();
  const storedIsStaleSectionDraft = stored && stored.source && isStaleFourSectionDraft(stored.source);
  if (stored && stored.source && stored.baseSha === promptState.publishedSha && !storedIsStaleSectionDraft) {
    editor.value = stored.source;
    promptEl('autosave-status').textContent = 'Draft restored from this browser';
  } else {
    editor.value = promptState.publishedSource;
    if (storedIsStaleSectionDraft) showBanner('An older browser draft without [CONCLUSION] was not restored. The current test blueprint is loaded.');
    else if (stored && stored.source) showBanner('A draft from an older published blueprint was not restored.');
  }
  editor.addEventListener('beforeinput', captureDraftHistoryBase);
  editor.addEventListener('input', handleBlueprintInput);
  updateDraftMeta();
}

function hasL1V1Conclusion(source) {
  const text = String(source || '');
  const start = text.indexOf('<l1_v1_rules>');
  const end = text.indexOf('</l1_v1_rules>', start);
  if (start === -1 || end === -1) return false;
  const block = text.slice(start, end);
  return block.includes('[CONCLUSION]') && block.includes('CONCLUSION patterns:');
}

function isStaleFourSectionDraft(source) {
  const text = String(source || '');
  if (!hasL1V1Conclusion(text)) return hasL1V1Conclusion(promptState.publishedSource);
  return text.includes('exactly these four labeled sections') ||
    text.includes('all four sections') ||
    text.includes('across all four sections') ||
    text.includes('No other text, labels, headers, or stage directions outside these four sections') ||
    text.includes('Each section label must be exactly: [HOOK], [OPEN LOOP], [MEAT], [CTA]');
}

function captureDraftHistoryBase() {
  if (promptState.draftEditBase == null) promptState.draftEditBase = promptEl('blueprint-editor').value;
}

function handleBlueprintInput() {
  clearTimeout(promptState.draftHistoryTimer);
  promptState.draftHistoryTimer = setTimeout(() => {
    if (promptState.draftEditBase != null && promptState.draftEditBase !== promptEl('blueprint-editor').value) {
      promptState.draftHistory.push(promptState.draftEditBase);
      if (promptState.draftHistory.length > 50) promptState.draftHistory.shift();
    }
    promptState.draftEditBase = null;
  }, 700);
  clearTimeout(promptState.autosaveTimer);
  promptEl('autosave-status').textContent = 'Saving draft...';
  promptState.autosaveTimer = setTimeout(saveDraft, 450);
  updateDraftMeta();
}

function saveDraft() {
  const payload = {
    source: promptEl('blueprint-editor').value,
    baseSha: promptState.publishedSha,
    savedAt: new Date().toISOString()
  };
  localStorage.setItem(PROMPT_DRAFT_KEY, JSON.stringify(payload));
  promptEl('autosave-status').textContent = 'Draft saved in this browser';
}

function loadStoredDraft() {
  try { return JSON.parse(localStorage.getItem(PROMPT_DRAFT_KEY) || 'null'); }
  catch (error) { return null; }
}

function undoDraftEdit() {
  const previous = promptState.draftHistory.pop();
  if (previous == null) {
    showToast('No earlier draft edit available');
    return;
  }
  promptEl('blueprint-editor').value = previous;
  saveDraft();
  updateDraftMeta();
  showToast('Draft edit undone');
}

function restorePublishedDraft() {
  if (promptEl('blueprint-editor').value === promptState.publishedSource) return;
  if (!window.confirm('Restore the currently published blueprint in this editor? Your browser draft will be replaced.')) return;
  promptState.draftHistory.push(promptEl('blueprint-editor').value);
  promptEl('blueprint-editor').value = promptState.publishedSource;
  saveDraft();
  updateDraftMeta();
}

function updateDraftMeta() {
  const source = promptEl('blueprint-editor').value;
  const changed = source !== promptState.publishedSource;
  promptEl('blueprint-count').textContent = source.length.toLocaleString() + ' characters';
  promptEl('draft-meta').textContent = changed ? 'Unpublished browser draft' : 'Matches published blueprint';
}

function renderUserOptions() {
  const select = promptEl('test-user');
  const previousValue = select.value || promptState.workspace.selectedUserId || '';
  const sorted = promptState.users.slice().sort((a, b) => displayUser(a).localeCompare(displayUser(b)));
  select.innerHTML = '<option value="">Choose a user</option>' + sorted.map(user =>
    '<option value="' + escapeHtml(user.id) + '">' + escapeHtml(displayUser(user)) + ' | L' + escapeHtml(user.level || '?') + '</option>'
  ).join('');
  if (sorted.some(user => String(user.id) === String(previousValue))) select.value = String(previousValue);
}

function handleUserChange() {
  const user = selectedUser();
  if (user && (Number(user.level) === 1 || Number(user.level) === 2)) promptEl('test-level').value = String(user.level);
  saveWorkspaceControls();
  refreshTestMessage(true);
}

function handleTesterContextChange() {
  saveWorkspaceControls();
  refreshTestMessage(true);
  highlightActiveBlueprint();
}

function updateJumpButton() {
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const source = promptEl('blueprint-editor').value;
  const jumpButton = promptEl('blueprint-jump');
  if (!jumpButton) return;
  const tag = '<l' + level + '_v' + video + '_rules>';
  jumpButton.textContent = 'Jump to L' + level + 'V' + video;
  jumpButton.hidden = source.indexOf(tag) === -1;
}

function highlightActiveBlueprint() {
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const editor = promptEl('blueprint-editor');
  const source = editor.value;
  const openTag = '<l' + level + '_v' + video + '_rules>';
  const closeTag = '</l' + level + '_v' + video + '_rules>';
  const start = source.indexOf(openTag);
  const end = source.indexOf(closeTag);
  updateJumpButton();
  if (start === -1 || end === -1) return;
  const selEnd = start + openTag.length;
  var targetScroll = scrollOffsetForChar(editor, start);
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(start, selEnd);
  editor.scrollTop = targetScroll;
  setTimeout(function() { editor.scrollTop = targetScroll; }, 0);
  setTimeout(function() { editor.scrollTop = targetScroll; }, 50);
}

function highlightStyleGuide() {
  const editor = promptEl('blueprint-editor');
  const source = editor.value;
  const openTag = '<style_guide>';
  const start = source.indexOf(openTag);
  if (start === -1) return showToast('Style guide marker not found');
  const selEnd = start + openTag.length;
  const targetScroll = scrollOffsetForChar(editor, start);
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(start, selEnd);
  editor.scrollTop = targetScroll;
  setTimeout(function() { editor.scrollTop = targetScroll; }, 0);
}

function scrollOffsetForChar(textarea, charIndex) {
  var mirror = document.getElementById('blueprint-mirror');
  if (!mirror) {
    mirror = document.createElement('div');
    mirror.id = 'blueprint-mirror';
    mirror.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;overflow:hidden;';
    document.body.appendChild(mirror);
  }
  var cs = getComputedStyle(textarea);
  mirror.style.width = cs.width;
  mirror.style.font = cs.font;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.wordWrap = 'break-word';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.padding = cs.padding;
  mirror.style.borderWidth = cs.borderWidth;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.tabSize = cs.tabSize;
  var before = textarea.value.substring(0, charIndex);
  mirror.textContent = before;
  var lineHeight = parseFloat(cs.lineHeight);
  if (!lineHeight || Number.isNaN(lineHeight)) lineHeight = parseFloat(cs.fontSize) * 1.65;
  var lineEstimate = before.split('\n').length * lineHeight;
  var marker = document.createElement('span');
  marker.textContent = '|';
  mirror.appendChild(marker);
  var offset = marker.offsetTop - parseInt(cs.paddingTop, 10);
  return Math.max(0, Math.max(offset, lineEstimate) - 20);
}

function selectedUser() {
  const id = promptEl('test-user').value;
  return promptState.users.find(user => String(user.id) === id) || null;
}

function selectedOnboarding(userId) {
  return promptState.onboarding.find(row => String(row.user_id) === String(userId)) || null;
}

function getPhase2(ob) {
  return ob && ob.phase2_context && typeof ob.phase2_context === 'object' ? ob.phase2_context : {};
}

function loadPromptWorkspace() {
  try {
    const stored = JSON.parse(localStorage.getItem(PROMPT_WORKSPACE_KEY) || 'null');
    return stored && typeof stored === 'object' ? stored : {};
  } catch (error) {
    return {};
  }
}

function savePromptWorkspace() {
  try { localStorage.setItem(PROMPT_WORKSPACE_KEY, JSON.stringify(promptState.workspace)); }
  catch (error) {}
}

function restoreWorkspaceControls() {
  if (promptState.workspace.video) promptEl('test-video').value = String(promptState.workspace.video);
  if (promptState.workspace.level) promptEl('test-level').value = String(promptState.workspace.level);
  if (promptState.workspace.selectedUserId) promptEl('test-user').value = String(promptState.workspace.selectedUserId);
  setGenerationMode(promptState.workspace.generationMode === 'production' ? 'production' : 'consistent', false);
}

function saveWorkspaceControls() {
  promptState.workspace.selectedUserId = promptEl('test-user').value || '';
  promptState.workspace.video = Number(promptEl('test-video').value || 1);
  promptState.workspace.level = Number(promptEl('test-level').value || 1);
  savePromptWorkspace();
}

function setGenerationMode(mode, persist) {
  const selected = mode === 'production' ? 'production' : 'consistent';
  promptState.workspace.generationMode = selected;
  document.querySelectorAll('[data-generation-mode-button]').forEach(button => {
    button.classList.toggle('active', button.dataset.generationModeButton === selected);
  });
  if (persist !== false) savePromptWorkspace();
}

function testerBaseContextKey(user, video, level) {
  return [user ? user.id : 'none', level, video].join(':');
}

function testerContextKey(user, video, level, mode) {
  return testerBaseContextKey(user, video, level) + ':' + mode;
}

function databaseJourneyDirection(ob, video, level) {
  const archive = ob && ob.video_answers && typeof ob.video_answers === 'object' ? ob.video_answers : {};
  const maps = archive._journey_maps && window.SISJourneyMap
    ? SISJourneyMap.normalizeMap(archive._journey_maps)
    : {1:[],2:[]};
  return String((maps[Number(level) === 2 ? 2 : 1] || [])[Number(video) - 1] || '');
}

function testJourneyDirection(user, ob, video, level) {
  const key = testerBaseContextKey(user, video, level);
  const overrides = promptState.workspace.journeyByContext || {};
  return Object.prototype.hasOwnProperty.call(overrides, key)
    ? String(overrides[key] || '')
    : databaseJourneyDirection(ob, video, level);
}

function testerJourneyDirectionChanged(value) {
  const user = selectedUser();
  if (!user) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  if (!promptState.workspace.journeyByContext) promptState.workspace.journeyByContext = {};
  promptState.workspace.journeyByContext[testerBaseContextKey(user, video, level)] = String(value || '');
  savePromptWorkspace();
  const ob = selectedOnboarding(user.id);
  const database = databaseAnswers(user, ob, video, level);
  const mode = currentPromptMode(user, video, level, database);
  rebuildUserMessage(user, ob, video, level, mode, answersForContext(user, ob, video, level, mode));
}

function easyQuestion(video, level) {
  const easyCatalog = PROMPT_QUESTION_CATALOG.easy;
  const questions = Array.isArray(easyCatalog)
    ? easyCatalog
    : easyCatalog[level === 2 ? 'l2' : 'l1'];
  return questions && questions[video - 1] || null;
}

function currentPromptMode(user, video, level, answers) {
  if (video === 1) return 'extended';
  const key = testerBaseContextKey(user, video, level);
  const saved = promptState.workspace.modeByContext && promptState.workspace.modeByContext[key];
  if (saved === 'easy' || saved === 'extended') return saved;
  const p2 = getPhase2(selectedOnboarding(user && user.id));
  const productionModes = p2.videoPromptModesByLevel && p2.videoPromptModesByLevel[String(level)];
  if (productionModes && (productionModes[video - 1] === 'easy' || productionModes[video - 1] === 'extended')) return productionModes[video - 1];
  const easy = easyQuestion(video, level);
  if (easy && answers && answers[easy.key]) return 'easy';
  const extended = questionVideoDefinition(video, level).prompts || [];
  return extended.some(question => answers && answers[question.key]) ? 'extended' : 'easy';
}

function productionPromptMode(user, video, level, answers) {
  if (video === 1) return 'extended';
  const p2 = getPhase2(selectedOnboarding(user && user.id));
  const productionModes = p2.videoPromptModesByLevel && p2.videoPromptModesByLevel[String(level)];
  if (productionModes && (productionModes[video - 1] === 'easy' || productionModes[video - 1] === 'extended')) return productionModes[video - 1];
  const easy = easyQuestion(video, level);
  if (easy && answers && answers[easy.key]) return 'easy';
  const extended = questionVideoDefinition(video, level).prompts || [];
  return extended.some(question => answers && answers[question.key]) ? 'extended' : 'easy';
}

function setTesterPromptMode(mode) {
  const user = selectedUser();
  if (!user || (mode !== 'easy' && mode !== 'extended')) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  if (!promptState.workspace.modeByContext) promptState.workspace.modeByContext = {};
  promptState.workspace.modeByContext[testerBaseContextKey(user, video, level)] = mode;
  savePromptWorkspace();
  refreshTestMessage(true);
}

function questionVideoDefinition(video, level) {
  const catalog = level === 1 ? PROMPT_QUESTION_CATALOG.l1 : PROMPT_QUESTION_CATALOG.l2;
  return catalog[video - 1] || { title:'Video ' + video, note:'', prompts:[] };
}

function videoOneQuestions(user, ob, level) {
  const name = user.name || '(name not provided)';
  const declaration = level === 1
    ? 'Hi, my name is ' + name + ". I never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me... some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of."
    : "For those of you who don't know me yet, my name is " + name + ". I kinda never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me, some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of. I'm specifically doing this 7 Video Challenge because I have to share my knowledge, my experience, and my lived reality for the specific people I want to help before the world changes forever and I won't have the chance. These 7 videos are how I'm establishing myself as a credible voice in my field, but I'm scared, I'm frustrated, I don't know how it's going to go, but I'm committed to finishing.";
  // Phase 2, 2026-11-21: the same four inputs, under the same labels, that the app sends for
  // Video 1 (videoOnePromptAnswers in js/app.js). The generator finds the declaration by the
  // exact label "Opening declaration (read-only)".
  const p2 = getPhase2(ob);
  const questions = [
    { key:level === 1 ? 'v0p0' : 'v0decl', label:'Opening declaration (read-only)', hint:'The fixed opening SeenInSeven supplies for this level.', placeholder:'Opening declaration', fallback:declaration },
    { key:'v0p1', label:'What has been making this hard', hint:"The member's onboarding answer. Edit it until it sounds like their own words.", placeholder:'What has been making this hard?', fallback:p2.commitmentPainText || p2.commitmentPainCustom || p2.commitmentPain || user.blocker || '' },
    { key:'v0p2', label:'What you are moving toward', hint:"The member's onboarding answer about what they want this to lead to.", placeholder:'What are they moving toward?', fallback:p2.commitmentDesireText || p2.commitmentDesireCustom || p2.commitmentDesire || p2.commitmentDeclaration || '' },
    { key:'v0p4', label:'Anything else they want to add', hint:'Any extra story, trait, or context the AI should weave in.', placeholder:'Optional extra context', fallback:p2.firstVideoNote || p2.firstScriptNotes || '' }
  ];
  return questions;
}

function mvoField(value, key) {
  return value && typeof value === 'object' ? value[key] || '' : valueText(value);
}

function databaseAnswers(user, ob, video, level) {
  const archive = ob && ob.video_answers && typeof ob.video_answers === 'object' ? ob.video_answers : {};
  const saved = archive[String(level)] && typeof archive[String(level)] === 'object' ? archive[String(level)] : {};
  if (video !== 1) return Object.assign({}, saved);
  const answers = Object.assign({}, saved);
  videoOneQuestions(user, ob, level).forEach(question => {
    if (!answers[question.key] && question.fallback) answers[question.key] = question.fallback;
  });
  return answers;
}

function answersForContext(user, ob, video, level, mode) {
  const key = testerContextKey(user, video, level, mode);
  const drafts = promptState.workspace.answersByContext || {};
  if (Object.prototype.hasOwnProperty.call(drafts, key)) return Object.assign({}, drafts[key]);
  return databaseAnswers(user, ob, video, level);
}

function currentQuestionSet(user, ob, video, level, mode) {
  if (video === 1) return videoOneQuestions(user, ob, level);
  if (mode === 'easy') {
    const easy = easyQuestion(video, level);
    return easy ? [{ key:easy.key, label:easy.label, hint:easy.hint, placeholder:'Write whatever comes naturally.' }] : [];
  }
  return questionVideoDefinition(video, level).prompts || [];
}

function contextQuestionSet(user, ob, video, level, mode, answers) {
  const visible = currentQuestionSet(user, ob, video, level, mode);
  if (video === 1 || mode === 'easy') return visible;
  const legacy = (questionVideoDefinition(video, level).legacyPrompts || [])
    .filter(question => answers && answers[question.key]);
  return visible.concat(legacy);
}

function renderPromptQuestions(user, ob, video, level, mode, answers) {
  const definition = questionVideoDefinition(video, level);
  const modeControl = promptEl('question-mode-control');
  modeControl.hidden = video === 1;
  promptEl('question-mode-easy').classList.toggle('active', mode === 'easy');
  promptEl('question-mode-extended').classList.toggle('active', mode === 'extended');
  promptEl('question-meta').textContent = 'Video ' + video + ' | Level ' + level + ' | ' + definition.title;
  promptEl('question-note').textContent = definition.note || 'Use these answers to build the test input.';
  const questions = currentQuestionSet(user, ob, video, level, mode);
  promptEl('prompt-questions').innerHTML = questions.map((question, index) =>
    '<label class="question-field">' +
      '<span class="question-label">' + (index + 1) + '. ' + escapeHtml(question.label) + '</span>' +
      '<span class="question-hint">' + escapeHtml(question.hint || '') + '</span>' +
      '<textarea class="question-input" rows="4" placeholder="' + escapeHtml(question.placeholder || '') + '" oninput="testerAnswerChanged(\'' + escapeHtml(question.key) + '\', this.value)">' + escapeHtml(answers[question.key] || '') + '</textarea>' +
    '</label>'
  ).join('');
}

function testerAnswerChanged(key, value) {
  const user = selectedUser();
  if (!user) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const ob = selectedOnboarding(user.id);
  const baseAnswers = databaseAnswers(user, ob, video, level);
  const mode = currentPromptMode(user, video, level, baseAnswers);
  const contextKey = testerContextKey(user, video, level, mode);
  if (!promptState.workspace.answersByContext) promptState.workspace.answersByContext = {};
  const answers = answersForContext(user, ob, video, level, mode);
  answers[key] = value;
  promptState.workspace.answersByContext[contextKey] = answers;
  savePromptWorkspace();
  rebuildUserMessage(user, ob, video, level, mode, answers);
}

function clearTestAnswers() {
  const user = selectedUser();
  if (!user) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const ob = selectedOnboarding(user.id);
  const mode = currentPromptMode(user, video, level, databaseAnswers(user, ob, video, level));
  if (!promptState.workspace.answersByContext) promptState.workspace.answersByContext = {};
  promptState.workspace.answersByContext[testerContextKey(user, video, level, mode)] = {};
  savePromptWorkspace();
  refreshTestMessage();
}

function restoreUserAnswers() {
  const user = selectedUser();
  if (!user) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const ob = selectedOnboarding(user.id);
  const mode = currentPromptMode(user, video, level, databaseAnswers(user, ob, video, level));
  if (promptState.workspace.answersByContext) delete promptState.workspace.answersByContext[testerContextKey(user, video, level, mode)];
  if (promptState.workspace.journeyByContext) delete promptState.workspace.journeyByContext[testerBaseContextKey(user, video, level)];
  savePromptWorkspace();
  refreshTestMessage();
}

function saveCurrentRawMessage() {
  const user = selectedUser();
  if (!user) return;
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const ob = selectedOnboarding(user.id);
  const mode = currentPromptMode(user, video, level, databaseAnswers(user, ob, video, level));
  if (!promptState.workspace.rawMessages) promptState.workspace.rawMessages = {};
  promptState.workspace.rawMessages[testerContextKey(user, video, level, mode)] = promptEl('user-message-editor').value;
  savePromptWorkspace();
}

function refreshTestMessage(useStoredMessage) {
  const user = selectedUser();
  if (!user) {
    promptEl('user-message-editor').value = '';
    promptEl('user-data-meta').textContent = 'Select a user';
    promptEl('question-meta').textContent = 'Select a user';
    promptEl('question-note').textContent = 'Choose a user, level, and video to load its questions.';
    promptEl('prompt-questions').innerHTML = '';
    promptEl('question-mode-control').hidden = true;
    promptEl('journey-direction-test').value = '';
    return;
  }
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || user.level || 1);
  const ob = selectedOnboarding(user.id);
  const database = databaseAnswers(user, ob, video, level);
  const mode = currentPromptMode(user, video, level, database);
  const answers = answersForContext(user, ob, video, level, mode);
  promptEl('journey-direction-test').value = testJourneyDirection(user, ob, video, level);
  renderPromptQuestions(user, ob, video, level, mode, answers);
  const contextKey = testerContextKey(user, video, level, mode);
  const storedMessage = useStoredMessage && promptState.workspace.rawMessages && promptState.workspace.rawMessages[contextKey];
  if (storedMessage != null) promptEl('user-message-editor').value = storedMessage;
  else rebuildUserMessage(user, ob, video, level, mode, answers);
  promptEl('user-data-meta').textContent = displayUser(user) + ' | Video ' + video + ' | Level ' + level;
  saveWorkspaceControls();
}

function rebuildUserMessage(user, ob, video, level, mode, answers) {
  const message = buildTestUserMessage(user, ob, video, level, mode, answers);
  promptEl('user-message-editor').value = message;
  if (!promptState.workspace.rawMessages) promptState.workspace.rawMessages = {};
  promptState.workspace.rawMessages[testerContextKey(user, video, level, mode)] = message;
  savePromptWorkspace();
}

function buildTestUserMessage(user, ob, video, level, mode, answers) {
  const p2 = getPhase2(ob);
  const onboardingLines = SISPromptEngine.buildOnboardingLines({
    name:user.name || '(not provided)',
    postingExperience:ob && ob.posted || user.posted || '(not provided)',
    postingHistory:ob && ob.history || '',
    blocker:user.blocker || ob && ob.blocker || '',
    customBlocker:p2.custom && p2.custom.blocker || '',
    businessStage:ob && ob.business || user.business_stage || '',
    contentIntent:p2.contentIntentTitle || p2.contentIntent || '',
    contextMode:p2.contentMode === 'extended' ? 'Extended' : 'Simple',
    audienceContext:p2.audienceContext || '',
    messageContext:p2.messageContext || '',
    firstScriptNotes:p2.firstScriptNotes || '',
    commitmentPain:p2.commitmentPainText || p2.commitmentPainCustom || p2.commitmentPain || '',
    commitmentDesire:p2.commitmentDesireText || p2.commitmentDesireCustom || p2.commitmentDesire || '',
    commitment:p2.commitmentDeclaration || ob && ob.commitment_declaration || '',
    missionStatement:p2.missionStatement || ob && ob.mission_statement || '',
    topic:ob && ob.topic_freewrite || '',
    knowledgeContext:p2.knowledgeContext || ''
  });
  const previousVideos = [];
  for (let previousVideo = 1; previousVideo < video; previousVideo++) {
    const previousAnswers = databaseAnswers(user, ob, previousVideo, level);
    const previousMode = productionPromptMode(user, previousVideo, level, previousAnswers);
    const previousQuestions = contextQuestionSet(user, ob, previousVideo, level, previousMode, previousAnswers);
    const previousScript = promptState.scripts.find(script =>
      String(script.user_id) === String(user.id) &&
      Number(script.video_number) === previousVideo &&
      Number(script.level) === Number(level)
    );
    const declarationQuestion = previousVideo === 1 ? videoOneQuestions(user, ob, level)[0] : null;
    const declaration = declarationQuestion ? previousAnswers[declarationQuestion.key] || declarationQuestion.fallback : '';
    previousVideos.push({
      video:previousVideo,
      mode:previousMode,
      easyAnswer:previousQuestions[0] ? previousAnswers[previousQuestions[0].key] || '' : '',
      answers:previousQuestions.map(question => ({label:question.label, value:previousAnswers[question.key] || ''})),
      script:previousScript
        ? previousScript.final_content || SISPromptEngine.canonicalScript(previousScript.content || previousScript.script || '', previousVideo, declaration)
        : ''
    });
  }
  const currentQuestions = contextQuestionSet(user, ob, video, level, mode, answers);
  const easy = easyQuestion(video, level);
  // Same as the app: Video 1 gets Part 1 of the story only as background, never as its brief.
  const backgroundPart = Number(video) === 1 ? testJourneyDirection(user, ob, 1, level) : '';
  return SISPromptEngine.buildUserMessage({
    level,
    video,
    onboardingLines: backgroundPart
      ? onboardingLines.concat('- Background from my outside story research (context only, not the subject of this video): ' + backgroundPart)
      : onboardingLines,
    previousVideos,
    currentMode:mode,
    currentEasyAnswer:easy ? answers[easy.key] || '' : '',
    currentAnswers:currentQuestions.map(question => ({label:question.label, value:answers[question.key] || ''})),
    currentJourneyDirection:Number(video) === 1 ? '' : testJourneyDirection(user, ob, video, level),
    // Same as the app: the writer is told the next part's event for the CTA.
    nextPartEvent:Number(video) < 7 ? testJourneyDirection(user, ob, Number(video) + 1, level) : ''
  });
}

async function generateTest() {
  const user = selectedUser();
  if (!user) return showBanner('Choose a test user first.', true);
  const source = promptEl('blueprint-editor').value;
  const errors = validateBlueprint(source);
  if (errors.length) return showBanner(errors.join(' '), true);
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const userMessage = promptEl('user-message-editor').value.trim();
  if (!userMessage) return showBanner('The test user message is empty.', true);
  const buttons = Array.from(document.querySelectorAll('[data-generate-test-button]'));
  buttons.forEach(button => {
    button.disabled = true;
    button.textContent = 'Generating...';
  });
  promptEl('result-meta').textContent = 'DeepSeek is writing a test. Nothing will be saved to the user.';
  promptEl('test-output').textContent = 'Generating test output...';
  promptEl('test-output').className = 'test-output empty-output';
  try {
    const generationMode = promptState.workspace.generationMode === 'production' ? 'production' : 'consistent';
    const response = await fetch('/api/prompt-test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + promptState.session.access_token
      },
      body: JSON.stringify({
        source,
        userContext: userMessage,
        level,
        videoNumber: video,
        generationMode
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Test generation failed.');
    if (!data.content) throw new Error('The AI returned an empty test.');
    promptState.rawOutput = String(data.rawContent || data.content).trim();
    promptState.finalOutput = buildFinalOutput(String(data.content).trim(), video, level, user);
    promptState.showRaw = false;
    renderTestOutput();
    promptEl('result-meta').textContent = 'Generated ' + new Date().toLocaleTimeString([], { hour:'numeric', minute:'2-digit' }) + ' | ' + (generationMode === 'production' ? 'Production Preview' : 'Consistent Test');
    showBanner('Test generated. No user data or saved script was changed.');
  } catch (error) {
    promptEl('test-output').textContent = error.message || 'Test generation failed.';
    promptEl('test-output').className = 'test-output empty-output';
    promptEl('result-meta').textContent = 'Test failed';
    showBanner(error.message || 'Test generation failed.', true);
  } finally {
    buttons.forEach(button => {
      button.disabled = false;
      button.textContent = 'Generate Test';
    });
  }
}

function buildFinalOutput(raw, video, level, user) {
  const ob = selectedOnboarding(user.id);
  const database = databaseAnswers(user, ob, video, level);
  const mode = currentPromptMode(user, video, level, database);
  const answers = answersForContext(user, ob, video, level, mode);
  const declarationKey = level === 1 ? 'v0p0' : 'v0decl';
  const declaration = answers[declarationKey] || videoOneQuestions(user, ob, level)[0].fallback;
  return SISPromptEngine.canonicalScript(raw, video, declaration);
}

function parseSections(text) {
  return SISPromptEngine.parseSections(text);
}

function renderTestOutput() {
  const output = promptState.showRaw ? promptState.rawOutput : promptState.finalOutput;
  promptEl('test-output').textContent = output || 'No test generated.';
  promptEl('test-output').className = 'test-output' + (promptState.showRaw ? ' raw' : '');
}

function toggleRawOutput() {
  if (!promptState.rawOutput) return;
  promptState.showRaw = !promptState.showRaw;
  renderTestOutput();
}

async function copyTestOutput() {
  const output = promptState.showRaw ? promptState.rawOutput : promptState.finalOutput;
  if (!output) return showToast('No test output to copy');
  await navigator.clipboard.writeText(output);
  showToast('Test output copied');
}

function currentTesterSnapshot() {
  const user = selectedUser();
  const video = Number(promptEl('test-video').value || 1);
  const level = Number(promptEl('test-level').value || 1);
  const ob = user ? selectedOnboarding(user.id) : null;
  const database = user ? databaseAnswers(user, ob, video, level) : {};
  const mode = user ? currentPromptMode(user, video, level, database) : 'easy';
  const answers = user ? answersForContext(user, ob, video, level, mode) : {};
  const questions = user ? currentQuestionSet(user, ob, video, level, mode) : [];
  const answerLines = questions.length
    ? questions.map((question, index) => (index + 1) + '. ' + question.label + '\n' + (answers[question.key] || '(blank)'))
    : ['No question answers loaded.'];
  return {
    user,
    video,
    level,
    mode,
    journeyDirection:user ? testJourneyDirection(user, ob, video, level) : '',
    answersText: answerLines.join('\n\n'),
    testCopy: promptEl('user-message-editor').value.trim(),
    output: promptState.showRaw ? promptState.rawOutput : promptState.finalOutput
  };
}

async function copyTestAnswers() {
  const snapshot = currentTesterSnapshot();
  if (!snapshot.user) return showToast('Choose a test user first');
  const text = [
    'SeenInSeven prompt tester answers',
    'User: ' + displayUser(snapshot.user),
    'Level ' + snapshot.level + ' | Video ' + snapshot.video + ' | ' + (snapshot.mode === 'extended' ? 'Extended' : 'Easy'),
    '',
    snapshot.answersText,
    '',
    'Journey direction:',
    snapshot.journeyDirection || '(blank)',
    '',
    '--- Test Copy ---',
    snapshot.testCopy || '(blank)'
  ].join('\n');
  await navigator.clipboard.writeText(text);
  showToast('Answers and test copy copied');
}

async function copyTroubleshootingPack() {
  const snapshot = currentTesterSnapshot();
  if (!snapshot.user) return showToast('Choose a test user first');
  const text = [
    'SeenInSeven prompt tester troubleshooting pack',
    'User: ' + displayUser(snapshot.user),
    'Level ' + snapshot.level + ' | Video ' + snapshot.video + ' | ' + (snapshot.mode === 'extended' ? 'Extended' : 'Easy'),
    'Generation mode: ' + (promptState.workspace.generationMode === 'production' ? 'Production Preview' : 'Consistent Test'),
    '',
    '--- Answers ---',
    snapshot.answersText,
    '',
    '--- Journey Direction ---',
    snapshot.journeyDirection || '(blank)',
    '',
    '--- Test Copy ---',
    snapshot.testCopy || '(blank)',
    '',
    '--- Output ---',
    snapshot.output || '(no output generated)'
  ].join('\n');
  await navigator.clipboard.writeText(text);
  showToast('Answers and output copied');
}

function extractSystemPrompt(source) {
  const prefix = 'const SYSTEM_PROMPT = `';
  const start = source.indexOf(prefix);
  const end = source.lastIndexOf('`;');
  return start === 0 && end > prefix.length ? source.slice(prefix.length, end) : '';
}

function validateBlueprint(source) {
  const errors = [];
  if (source.length < 10000 || source.length > 200000) errors.push('Blueprint length is outside the expected range.');
  if (!/^const SYSTEM_PROMPT = `[^]*`;\s*$/.test(source)) errors.push('The file must contain only the SYSTEM_PROMPT template.');
  if ((source.match(/`/g) || []).length !== 2) errors.push('Backticks are not allowed inside the prompt text.');
  if (source.includes('${')) errors.push('JavaScript interpolation syntax is not allowed inside the prompt text.');
  const structuralMarkers = [
    '<global_rules>',
    '</global_rules>',
    '<style_guide>',
    '</style_guide>',
    '<banned_script_terms>',
    '</banned_script_terms>'
  ];
  SISPromptEngine.SECTION_KEYS.forEach(key => structuralMarkers.push('<' + key + '>', '</' + key + '>'));
  structuralMarkers.concat(['[HOOK]', '[OPEN LOOP]', '[MEAT]', '[CONCLUSION]', '[CTA]']).forEach(marker => {
    const count = source.split(marker).length - 1;
    if (count !== 1 && marker.startsWith('<')) errors.push(marker + ' must appear exactly once.');
    else if (!count) errors.push('Missing ' + marker + '.');
  });
  return errors;
}

function openPublishReview() {
  const source = promptEl('blueprint-editor').value;
  const errors = validateBlueprint(source);
  const validation = promptEl('validation-summary');
  validation.textContent = errors.length ? errors.join('\n') : 'Blueprint structure passed all required checks.';
  validation.className = 'validation-summary' + (errors.length ? ' error' : '');
  promptEl('change-summary').textContent = describeChanges(promptState.publishedSource, source);
  promptEl('review-confirmed').checked = false;
  promptEl('continue-confirm-button').disabled = true;
  promptEl('continue-confirm-button').dataset.valid = errors.length ? 'false' : 'true';
  promptEl('confirm-step-one').hidden = false;
  promptEl('confirm-step-two').hidden = true;
  promptEl('publish-modal').hidden = false;
}

function describeChanges(before, after) {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const changed = [];
  const total = Math.max(beforeLines.length, afterLines.length);
  for (let index = 0; index < total; index++) {
    if (beforeLines[index] !== afterLines[index]) changed.push(index + 1);
  }
  if (!changed.length) return 'No differences from the currently published blueprint.';
  const preview = changed.slice(0, 12).join(', ') + (changed.length > 12 ? ', ...' : '');
  return changed.length + ' changed line' + (changed.length === 1 ? '' : 's') + '\nChanged line numbers: ' + preview + '\nCharacter change: ' + signedNumber(after.length - before.length);
}

function updateFirstConfirmation() {
  const valid = promptEl('continue-confirm-button').dataset.valid === 'true';
  promptEl('continue-confirm-button').disabled = !valid || !promptEl('review-confirmed').checked || promptEl('blueprint-editor').value === promptState.publishedSource;
}

function showFinalConfirmation() {
  promptEl('confirm-step-one').hidden = true;
  promptEl('confirm-step-two').hidden = false;
  promptEl('publish-phrase').value = '';
  promptEl('apply-blueprint-button').disabled = true;
  promptEl('publish-phrase').focus();
}

function backToPublishReview() {
  promptEl('confirm-step-two').hidden = true;
  promptEl('confirm-step-one').hidden = false;
}

function updateFinalConfirmation() {
  promptEl('apply-blueprint-button').disabled = promptEl('publish-phrase').value !== 'APPLY BLUEPRINT';
}

function closePublishModal() {
  promptEl('publish-modal').hidden = true;
}

async function publishBlueprint() {
  const button = promptEl('apply-blueprint-button');
  button.disabled = true;
  button.textContent = 'Applying...';
  try {
    const data = await promptApi({
      action: 'publish',
      source: promptEl('blueprint-editor').value,
      expectedSha: promptState.publishedSha,
      reviewConfirmed: promptEl('review-confirmed').checked,
      confirmation: promptEl('publish-phrase').value
    });
    closePublishModal();
    showBanner(data.message || 'Blueprint committed.');
    localStorage.removeItem(PROMPT_DRAFT_KEY);
    await loadPublishedBlueprint(true);
    promptState.publishedSource = promptEl('blueprint-editor').value;
    updateDraftMeta();
  } catch (error) {
    showBanner(error.message || 'Blueprint could not be published.', true);
  } finally {
    button.textContent = 'Apply Blueprint';
    updateFinalConfirmation();
  }
}

async function requestPublishUndo() {
  if (!window.confirm('Restore the blueprint version from immediately before the last Prompt Tester publish? This creates a new reversal commit.')) return;
  const button = promptEl('undo-publish-button');
  button.disabled = true;
  button.textContent = 'Undoing...';
  try {
    const data = await promptApi({ action:'undo', expectedSha:promptState.publishedSha, confirmation:'UNDO BLUEPRINT' });
    showBanner(data.message || 'Previous blueprint restored.');
    localStorage.removeItem(PROMPT_DRAFT_KEY);
    await loadPublishedBlueprint(false);
    promptEl('blueprint-editor').value = promptState.publishedSource;
    updateDraftMeta();
  } catch (error) {
    showBanner(error.message || 'The last publish could not be undone.', true);
  } finally {
    button.textContent = 'Undo Last Publish';
    button.disabled = !promptState.publishConfigured || !promptState.canUndoPublish;
  }
}

async function promptApi(body) {
  const { data: sessionData } = await promptSb.auth.getSession();
  const token = sessionData && sessionData.session && sessionData.session.access_token;
  if (!token) throw new Error('Your admin session expired. Sign in again.');
  const response = await fetch('/api/prompt-blueprint', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + token },
    body:JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Prompt blueprint request failed.');
  return data;
}

function displayUser(user) {
  return user.name || user.email || ('User ' + String(user.id || '').slice(0, 8));
}

function valueText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  if (typeof value === 'object') return value.before_full || value.catalyst_full || value.village_full || value.crack_full || value.text || JSON.stringify(value);
  return String(value);
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function shortSha(value) {
  return value ? String(value).slice(0, 7) : 'unknown';
}

function signedNumber(value) {
  return value > 0 ? '+' + value : String(value);
}

function showBanner(message, isError) {
  const banner = promptEl('page-message');
  banner.textContent = message;
  banner.className = 'banner' + (isError ? ' error' : '');
  banner.hidden = false;
}

function showToast(message) {
  const toast = promptEl('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 1800);
}
