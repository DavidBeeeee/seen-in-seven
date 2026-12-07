import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  buildSystemPrompt,
  extractTaggedSection,
  hasLevelTwoVideoFourHindsight,
  publishedPrompt,
  stageContract,
  validateBlueprintSource
} from '../api/_lib/prompt-engine.js';
// The app and the Prompt Tester build the member message in the browser copy; test that one.
const browserEngine = { window: {} };
runInNewContext(readFileSync(new URL('../js/script-prompt-engine.js', import.meta.url), 'utf8'), browserEngine);
const buildUserMessage = browserEngine.window.SISPromptEngine.buildUserMessage;
import {
  buildEpisodeArchitectSource,
  buildVideoSevenReturnSource,
  EPISODE_ARCHITECT_HEADINGS,
  EPISODE_ARCHITECT_SYSTEM,
  EPISODE_STAGE_SCHEMAS,
  episodeArchitectSystem,
  episodeContinuityVideos,
  extractCurrentJourneyDirection,
  extractCurrentVideoBrief,
  preserveViewerPremiseSource,
  withoutMemberDirection,
  addWriterContract,
  nextPartLine,
  extractSeriesSpine,
  VIDEO_SEVEN_RETURN_HEADINGS,
  VIDEO_SEVEN_RETURN_SYSTEM,
  normalizeVideoSevenReturnPacket,
  videoSevenReturnPacketIssues,
  findInternalRepetitions,
  polishWholeScriptForClarity
} from '../api/generate.js';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert(start !== -1 && end !== -1, 'Could not extract source between ' + startMarker + ' and ' + endMarker + '.');
  return source.slice(start + startMarker.length, end).trim();
}

function evaluateExpression(source) {
  return runInNewContext('(' + source + ')', { compileMvoBeats: () => [] });
}

function normalizeQuestion(question) {
  return {
    label: String(question && question.label || ''),
    hint: String(question && question.hint || ''),
    key: String(question && question.key || ''),
    placeholder: String(question && (question.ph || question.placeholder) || '')
  };
}

function normalizeVideo(video) {
  return {
    title: String(video && video.title || ''),
    note: String(video && video.note || ''),
    prompts: (video && video.prompts || []).map(normalizeQuestion),
    legacyPrompts: (video && video.legacyPrompts || []).map(normalizeQuestion)
  };
}

const published = publishedPrompt();
const blueprintErrors = validateBlueprintSource(published.source);
assert(!blueprintErrors.length, 'Blueprint validation failed: ' + blueprintErrors.join(' '));

for (const level of [1, 2]) {
  for (let video = 1; video <= 7; video++) {
    const tag = 'l' + level + '_v' + video + '_rules';
    const localRules = extractTaggedSection(published.prompt, tag);
    const focused = buildSystemPrompt(published.prompt, level, video);
    assert(localRules, 'Missing active rules for Level ' + level + ', Video ' + video + '.');
    assert(focused.endsWith(localRules), 'Focused prompt lost Level ' + level + ', Video ' + video + '.');
    assert((localRules.match(/^HOOK guidance:/gm) || []).length === 1, tag + ' does not have exactly one Hook guidance line.');
    assert((localRules.match(/^OPEN LOOP guidance:/gm) || []).length === 1, tag + ' does not have exactly one Open Loop guidance line.');
    assert((localRules.match(/^CONCLUSION guidance:/gm) || []).length === 1, tag + ' does not have exactly one Conclusion guidance line.');
    assert((localRules.match(/^CTA guidance:/gm) || []).length === 1, tag + ' does not have exactly one CTA guidance line.');
    assert(
      focused.includes('<standalone_video_context_rule>') &&
        focused.includes("using the build sheet's WHAT A STRANGER NEEDS") &&
        focused.includes('[HOOK] receives no premise-writing responsibility.'),
      tag + ' does not receive the global standalone-video context contract.'
    );
    assert(
      focused.includes('<episode_architecture_rule>') &&
        focused.includes('WHAT A STRANGER NEEDS') &&
        focused.includes('HELD BACK'),
      tag + ' does not receive the shared episode-architecture contract.'
    );
    assert(stageContract(level, video), 'Missing stage contract for Level ' + level + ', Video ' + video + '.');
  }
}

const levelOneVideoSix = extractTaggedSection(published.prompt, 'l1_v6_rules');
const levelTwoVideoSix = extractTaggedSection(published.prompt, 'l2_v6_rules');
const levelOneVideoSeven = extractTaggedSection(published.prompt, 'l1_v7_rules');
const levelTwoVideoSeven = extractTaggedSection(published.prompt, 'l2_v7_rules');
// David, 2026-11-16: all fourteen sections were rebuilt line by line. Each now says what the
// video is for, the viewer's shift, the psychology in order with the section that carries each
// trigger, how it is built, where each answer goes, its tone, and how to tell it worked.
for (const level of [1, 2]) {
  for (let video = 1; video <= 7; video++) {
    const rules = extractTaggedSection(published.prompt, 'l' + level + '_v' + video + '_rules');
    for (const part of ['WHAT THIS VIDEO IS FOR:', 'THE VIEWER:', 'THE PSYCHOLOGY, IN ORDER', 'HOW IT IS BUILT:', 'TONE:', 'THIS VIDEO WORKS WHEN:']) {
      assert(rules.includes(part), `Level ${level} Video ${video} lost: ${part}`);
    }
    assert(/^CONCLUSION guidance: .*open with a sentence that grows out of the MEAT/im.test(rules), `Level ${level} Video ${video} lost the Conclusion lead-in.`);
    // Quoted lines (the declaration, things a viewer thinks) are speech, not instructions.
    const bans = (rules.split('\n').filter(line => !/^["“]/.test(line.trim()) && !/^(?:Before|After|Still wondering): /.test(line.trim())).join('\n').match(/\b(?:do not|don't|never|must not|cannot)\b/gi) || []).length;
    assert(bans <= 4, `Level ${level} Video ${video} has ${bans} prohibitions. Sections give directions; say what to do.`);
  }
}
for (const level of [1, 2]) {
  const first = extractTaggedSection(published.prompt, 'l' + level + '_v3_rules');
  for (const beat of ['Pattern Break', 'Discovery Arc', 'Cognitive Reframe', 'Simplicity Signal', 'Aha Transfer', 'Cost Revelation', 'Authority Anchor']) {
    assert(first.includes(beat), `Level ${level} Video 3 lost the Epiphany beat: ${beat}`);
  }
  const second = extractTaggedSection(published.prompt, 'l' + level + '_v6_rules');
  for (const beat of ['Sacred Cow', 'Logic Re-stack', 'Emotional Safety', 'Paradigm Break', 'Status Shift', 'Future Pacing', 'Natural Invitation']) {
    assert(second.includes(beat), `Level ${level} Video 6 lost the escalated beat: ${beat}`);
  }
  const fall = extractTaggedSection(published.prompt, 'l' + level + '_v5_rules');
  assert(fall.includes('THE FALL STANDARD:') && fall.includes('The Admission') && fall.includes('one moment told fully'), `Level ${level} Video 5 lost the fall standard, the Admission, or the single moment.`);
}
assert(levelOneVideoSix.includes('living through the fall in Video 5') && levelOneVideoSix.includes('naturally connect'), 'Level 1 Video 6 must be earned by the Video 5 fall, with Video 3 as an optional connection.');
assert(levelTwoVideoSix.includes('from the fall in Video 5, from Video 3, from another experience, or from a pattern seen over time'), 'Level 2 Video 6 must keep all of its supported sources.');
assert(extractTaggedSection(published.prompt, 'l2_v5_rules').includes('THE ONE-WAY DOOR:') && extractTaggedSection(published.prompt, 'l2_v4_rules').includes('THE RECOVERABLE TRIAL:'), 'Level 2 must keep the recoverable trial and the one-way door.');
for (const [level, rules] of [[1, levelOneVideoSeven], [2, levelTwoVideoSeven]]) {
  for (const requirement of ['The six finished scripts are what the viewer has heard', 'expected versus what actually happened', 'feel of the whole journey', 'A viewer who saw none of it should follow it', 'New Normal', 'one to three sentences in I, me, and my', 'video 7 of 7', 'go back to Video 1', 'Reciprocity', 'slowest pace', 'door opening']) {
    assert(rules.includes(requirement), `Level ${level} Video 7 lost: ${requirement}`);
  }
}
assert(levelTwoVideoSeven.includes('Let their professional difference show in what they now do'), 'Level 2 Video 7 lost the earned professional difference.');
const appSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const appHtml = readFileSync(new URL('../seeninseven.html', import.meta.url), 'utf8');
const testerHtml = readFileSync(new URL('../admin-prompt-tester.html', import.meta.url), 'utf8');
const adminQuestionsSource = readFileSync(new URL('../js/admin-prompt-questions.js', import.meta.url), 'utf8');
const generationSource = readFileSync(new URL('../api/generate.js', import.meta.url), 'utf8');
const promptTestSource = readFileSync(new URL('../api/prompt-test.js', import.meta.url), 'utf8');
const engineSource = readFileSync(new URL('../api/_lib/prompt-engine.js', import.meta.url), 'utf8');
const browserEngineSource = readFileSync(new URL('../js/script-prompt-engine.js', import.meta.url), 'utf8');
// Phase 2, 2026-11-21: each chapter is described once, in its blueprint section. The engine reads
// the stage contract from that section instead of keeping its own copy.
for (const level of [1, 2]) {
  for (let video = 1; video <= 7; video++) {
    const section = extractTaggedSection(published.prompt, 'l' + level + '_v' + video + '_rules');
    const contract = stageContract(level, video, buildSystemPrompt(published.prompt, level, video));
    const purpose = (section.match(/WHAT THIS VIDEO IS FOR:\n([^\n]+)/) || [])[1] || '';
    assert(purpose && contract.includes(purpose), `Level ${level} Video ${video}: the stage contract must come from the blueprint section.`);
  }
}
assert(!/'For (?:Video [1-7] at either level|Level [12] Video [1-7])/.test(engineSource), 'The story editor must not keep its own description of a chapter.');
assert(!engineSource.includes('const STAGE_CONTRACTS'), 'The stage contracts must be read from the blueprint, not kept in the engine.');
assert(published.prompt.includes("invite the viewer to follow because they want to remain in this person's world"), 'Video 7 CTA must stay relational.');

const implementationSource = [
  published.source,
  appSource,
  adminQuestionsSource,
  generationSource,
  promptTestSource,
  engineSource
].join('\n');

[
  /must deepen or correct Video 3/i,
  /first realization could not explain/i,
  /causal chain from the Video 3/i,
  /VIDEO 3 FIRST LENS/,
  /LIMIT EXPOSED/
].forEach(pattern => {
  assert(!pattern.test(implementationSource), 'A forced Video 3 dependency remains: ' + pattern.source);
});

const generationCoreSource = generationSource.slice(
  generationSource.indexOf('async function generateScriptCore'),
  generationSource.indexOf('async function generateScript(', generationSource.indexOf('async function generateScriptCore'))
);
const sectionCoreSource = generationSource.slice(
  generationSource.indexOf('async function generateSectionCore'),
  generationSource.indexOf('async function generateSection(', generationSource.indexOf('async function generateSectionCore'))
);
assert(
  generationCoreSource.includes("prepareEpisodeArchitectureMaterial(input.userContext, input.level, input.video, '', prompt.prompt)") &&
    !/prepareLevelTwo(?:VideoOne|Epiphany|VideoFour|VideoFive)Material/.test(generationCoreSource),
  'Production full generation does not use the shared episode architect exclusively.'
);
assert(
  generationSource.includes('MEAT COMPOSITION CONTRACT:') &&
    generationSource.includes('never bolt on connectors merely to imitate continuity') &&
    generationSource.includes('This contract applies only to MEAT and must not pull the HOOK or OPEN LOOP into the same prose rhythm'),
  'Production generation lost the Meat-only Hook-and-Eye composition contract.'
);
// Phase 3, 2026-11-21: the editor names story failures only; craft lives in the blueprint as building.
assert(
  engineSource.includes('A story failure is one of these, and only these:') &&
    !engineSource.includes('const COLD_READ_SYSTEM') &&
    engineSource.includes('Everything else in the blueprint describes how to build a script well. It is never a reason to fail one.') &&
    !engineSource.includes('Apply the complete STYLE GUIDE embedded in the focused blueprint.'),
  'The story editor must be limited to its five story failures, and the removed stranger\'s read must stay removed.'
);
assert(
  EPISODE_STAGE_SCHEMAS[7].includes('as the Video 7 blueprint describes') &&
    generationSource.includes('CURATED VIDEO 7 RETURN:') &&
    generationSource.includes('Build MEAT around EXPECTED VERSUS ACTUAL and MOMENT THAT SHOWS IT NOW'),
  'Video 7 must be planned from its blueprint and built from the curated return.'
);
assert(
  sectionCoreSource.includes('prepareEpisodeArchitectureMaterial(input.userContext, input.level, input.video, input.existingScript, prompt.prompt)') &&
    sectionCoreSource.indexOf("if (input.section === 'HOOK')") <
      sectionCoreSource.indexOf('prepareEpisodeArchitectureMaterial') &&
    sectionCoreSource.indexOf("if (input.section === 'OPEN LOOP')") <
      sectionCoreSource.indexOf('prepareEpisodeArchitectureMaterial'),
  'Section regeneration lost shared planning or incorrectly routed Hook/Open Loop through it.'
);
assert(
  promptTestSource.includes("prepareEpisodeArchitectureMaterial(userMessage, level, video, '', prompt)") &&
    !/prepareLevelTwo(?:VideoOne|Epiphany|VideoFour|VideoFive)Material/.test(promptTestSource),
  'Admin Prompt Tester does not mirror the shared production episode architect.'
);
assert(
  EPISODE_ARCHITECT_HEADINGS.join('|') ===
    'THE MOMENT|THE TURN|WHAT A STRANGER NEEDS|DETAILS THAT CARRY IT|CALLBACK|BEATS|RESERVED CONCLUSION|HELD BACK|VOICE SIGNALS',
  'The shared episode packet headings changed or lost CALLBACK.'
);
assert(
  VIDEO_SEVEN_RETURN_HEADINGS.join('|') ===
    'EXPECTED VERSUS ACTUAL|MOMENT THAT SHOWS IT NOW|RESERVED RETURN|HONEST REMAINDER AND HORIZON|VOICE SIGNALS',
  'The dedicated Video 7 return packet did not switch to Expected-versus-Actual.'
);
[
  'Videos 1 through 6 final scripts and SERIES SPINE are the audience canon.',
  'expected versus what actually happened',
  'slowest pace of the seven videos',
  'EXPECTED VERSUS ACTUAL',
  'MOMENT THAT SHOWS IT NOW',
  'one or two natural callbacks',
  'Never announce video numbers',
  'RESERVED RETURN states only the one homecoming meaning in I/me/my perspective',
  'one to three plain sentences',
  'HONEST REMAINDER AND HORIZON',
  'final line feels like a door opening',
  'independently clear to a cold stranger',
  'When the first and second epiphanies came from independent experiences, preserve that independence',
  'earned professional difference show through action'
].forEach(requirement => {
  assert(VIDEO_SEVEN_RETURN_SYSTEM.includes(requirement), 'Video 7 synthesizer is missing: ' + requirement);
});
const validVideoSevenPacket = `EXPECTED VERSUS ACTUAL:
I started out thinking getting good on camera was the real hurdle, when the real hurdle was trusting my own ordinary experience.
MOMENT THAT SHOWS IT NOW:
I used to hold every story back until it looked clean, and now I send a rough voice note the afternoon a client asks for help.
RESERVED RETURN:
I am the same practical person I started out as, except I no longer wait to look finished before stepping forward.
HONEST REMAINDER AND HORIZON:
I still catch myself editing twice before hitting record, yet I am keeping this notebook open for the next story.
VOICE SIGNALS:
Direct, conversational, warm, and self-aware.`;
assert(
  videoSevenReturnPacketIssues(validVideoSevenPacket).length === 0,
  'A valid Expected-vs-Actual Video 7 packet was rejected.'
);
assert(
  videoSevenReturnPacketIssues(validVideoSevenPacket.replace('I started out thinking', 'I expected a dramatic transformation with ten extra details, '.repeat(8) + 'I started out thinking')).length === 0,
  'David, 2026-11-21: Video 7 must not fail over word-count caps.'
);
assert(
  videoSevenReturnPacketIssues(validVideoSevenPacket.replace(/MOMENT THAT SHOWS IT NOW:[\s\S]*?(?=RESERVED RETURN:)/, '')).some(issue =>
    /One or more required top-level headings are missing|cannot be empty/.test(issue)
  ),
  'A Video 7 packet missing MOMENT THAT SHOWS IT NOW passed validation.'
);
const looselyFormattedVideoSevenPacket = validVideoSevenPacket
  .replace('EXPECTED VERSUS ACTUAL:', '**EXPECTED VERSUS ACTUAL:**')
  .replace('MOMENT THAT SHOWS IT NOW:', '### MOMENT THAT SHOWS IT NOW:');
const normalizedVideoSevenPacket = normalizeVideoSevenReturnPacket(looselyFormattedVideoSevenPacket);
assert(
  normalizedVideoSevenPacket &&
    videoSevenReturnPacketIssues(normalizedVideoSevenPacket).length === 0 &&
    normalizedVideoSevenPacket.includes('EXPECTED VERSUS ACTUAL:') &&
    !normalizedVideoSevenPacket.includes('**EXPECTED VERSUS ACTUAL:**'),
  'Harmless Video 7 packet formatting still blocks generation.'
);
assert(
  normalizeVideoSevenReturnPacket(validVideoSevenPacket.replace(/MOMENT THAT SHOWS IT NOW:[\s\S]*?(?=RESERVED RETURN:)/, '')) === '',
  'Video 7 packet normalization fabricated a missing heading.'
);
{
  const spineContext = [
    'ONBOARDING DATA:',
    '- Why I am here: Why I keep hiding good work behind other people.',
    '',
    'VIDEO 1 FINAL SCRIPT:',
    '[HOOK]\nh\n\n[OPEN LOOP]\nol\n\n[MEAT]\nI sat at my kitchen table staring at the phone before deleting take three.\n\n[CONCLUSION]\nc\n\n[CTA]\nfollow',
    '',
    'CURRENT VIDEO 2 JOURNEY DIRECTION (private planning context only):',
    'The years at the supplement counter.'
  ].join('\n');
  const spine = extractSeriesSpine(spineContext, 2, 2);
  assert(spine.includes('Why I keep hiding good work') && spine.includes('kitchen table'), 'extractSeriesSpine must carry series theme and prior chapter moments.');
  assert(buildEpisodeArchitectSource(spineContext, 2, 2).includes('SERIES SPINE:'), 'buildEpisodeArchitectSource must include SERIES SPINE.');
}
[
  'The current Journey Direction and current-video answers are authoritative.',
  'Do not return a checklist, montage, collection of examples, or several adjacent arguments.',
  'CALLBACK:',
  'distinct setting'
].forEach(requirement => {
  assert(EPISODE_ARCHITECT_SYSTEM.includes(requirement), 'Shared episode architect is missing: ' + requirement);
});
for (let video = 1; video <= 7; video++) {
  const continuity = episodeContinuityVideos(video);
  const activeSystem = episodeArchitectSystem(video);
  assert(EPISODE_STAGE_SCHEMAS[video], 'Video ' + video + ' is missing its active stage schema.');
  assert(
    activeSystem.includes(EPISODE_STAGE_SCHEMAS[video]) &&
      Object.entries(EPISODE_STAGE_SCHEMAS)
        .filter(([number]) => Number(number) !== video)
        .every(([, schema]) => !activeSystem.includes(schema)),
    'Video ' + video + ' receives a competing stage schema.'
  );
  assert(
    continuity.every(previous => previous < video),
    'Video ' + video + ' episode planning includes future story context.'
  );
}
assert(
  browserEngineSource.includes('The current Journey Direction and current-video answers are the authoritative brief') &&
    !engineSource.includes('function buildUserMessage'),
  'The member message must be built only by the browser prompt engine, with current-video source ownership.'
);
[
  browserEngineSource
].forEach((source, index) => {
  assert(
    source.includes('The Journey Direction is also the private Viewer Premise Source.') &&
      source.includes('Translate its essential premise once near the beginning of MEAT'),
    (index ? 'Browser' : 'API') + ' prompt engine is missing the Overview-to-Meat premise contract.'
  );
  assert(
    source.includes('Build the return as the active Video 7 blueprint describes.') &&
      source.includes('Omit additional events that perform a narrative job already completed') &&
      source.includes('Make the full journey understandable to a cold viewer'),
    (index ? 'Browser' : 'API') + ' prompt engine is missing Video 7 audience-canon synthesis.'
  );
});
assert(
  appHtml.includes('/js/script-prompt-engine.js?v=one-builder-1') &&
    testerHtml.includes('/js/script-prompt-engine.js?v=one-builder-1'),
  'The live app or admin tester can retain the pre-premise browser prompt engine from cache.'
);
assert(
  generationSource.includes('[SeenInSeven model empty]') &&
    generationSource.includes('if (attempt === 0) continue;') &&
    generationSource.includes("throw new Error('The AI returned an empty response.')"),
  'The shared model call does not diagnose and retry empty provider responses.'
);
assert(
  !engineSource.includes('callHookModel'),
  'Hook generation still has a second empty-response retry layered over the shared retry.'
);
assert(
  appSource.includes('The current Journey Direction and current-video answers are the authoritative brief') ||
    browserEngineSource.includes('The current Journey Direction and current-video answers are the authoritative brief'),
  'The browser prompt engine is missing current-video source ownership.'
);
assert(
  engineSource.includes('Give a stranger the minimum subject or conflict they need to feel the question, in plain words, since they hear this before the Meat.'),
  'The dedicated Open Loop Studio must make its question clear to a stranger.'
);
assert(
  generationSource.includes("REGENERATION REQUIREMENT: Follow the active Video 7 blueprint\\'s guidance for this section") &&
    generationSource.includes('MEAT REGENERATION REQUIREMENT: Keep the moment, beats, introductions, and HELD BACK from the build sheet.') &&
    generationSource.includes('Rebuild the standalone viewer premise near the beginning of [MEAT]') &&
    generationSource.includes('preserveViewerPremiseSource(input.userContext, preparedContext, input.video)'),
  'Full generation or section regeneration can lose its level-specific architecture.'
);
assert(
  promptTestSource.includes('preserveViewerPremiseSource(userMessage, preparedUserMessage, video)'),
  'Admin Prompt Tester does not preserve the standalone premise through specialized preparation.'
);
assert(
  !/For Level [12]/.test(EPISODE_STAGE_SCHEMAS[6]) &&
    levelTwoVideoSix.includes('from the fall in Video 5, from Video 3, from another experience, or from a pattern seen over time'),
  'Level 2 Video 6 sources belong to its blueprint section, which must keep all of them.'
);

const levelTwoVideoFour = extractTaggedSection(published.prompt, 'l2_v4_rules');
[
  // The July 26 protections, kept as directions: the result is human-sized, heard first in
  // the Conclusion, and built from the action when the answer is only an abstraction.
  'Then the result, human-sized: a response, a conversation, an opportunity, a reason to continue.',
  'The viewer hears the result for the first time in the CONCLUSION.',
  'When this answer gives only an abstraction, build one believable human-sized result that follows from the action and the choice.'
].forEach(requirement => {
  assert(
    levelTwoVideoFour.includes(requirement),
    'Level 2 Video 4 is missing its human-scale payoff boundary: ' + requirement
  );
});
const focusedVideoFourBrief = extractCurrentVideoBrief(
  [
    'ONBOARDING DATA:',
    '- Background: supporting archive only',
    '',
    'CURRENT VIDEO 4 JOURNEY DIRECTION (private planning context only):',
    'Keep the rate accessible while the old approach appears to be winning.',
    'Use this as the intended subject and place in the seven-part journey.',
    '',
    'CURRENT VIDEO 4 PROMPTS:',
    'Question 1: I changed the rate.',
    'Question 2: A more expensive approach won the visible opportunity.',
    'Question 3: I kept my choice while I was uncertain.',
    'Question 4: A human-scale response made continuing possible.',
    '',
    'CURRENT FULL SCRIPT (for context only; write a fresh complete script):',
    'This stale draft must not enter preparation.'
  ].join('\n'),
  4
);
assert(
  focusedVideoFourBrief.startsWith('CURRENT VIDEO 4 JOURNEY DIRECTION') &&
    focusedVideoFourBrief.includes('CURRENT VIDEO 4 PROMPTS:') &&
    !focusedVideoFourBrief.includes('supporting archive only') &&
    !focusedVideoFourBrief.includes('stale draft'),
  'Level 2 Video 4 preparation still drops its Journey Direction or includes unrelated context.'
);
const currentDirection = extractCurrentJourneyDirection(
  [
    'CURRENT VIDEO 4 JOURNEY DIRECTION (private planning context only):',
    'I kept an unconventional rate while the visible market rewarded the opposite choice.',
    'Use this as the intended subject and place in the seven-part journey. Translate its essential premise once near the beginning of MEAT without quoting it, recapping prior videos, or revealing the reserved Conclusion. Do not pull in future journey directions.',
    '',
    'CURRENT VIDEO 4 PROMPTS:',
    'Question 1: I acted on the belief.'
  ].join('\n'),
  4
);
assert(
  currentDirection === 'I kept an unconventional rate while the visible market rewarded the opposite choice.',
  'The Viewer Premise Source cannot be isolated from the current Overview answer.'
);
const architectSource = buildEpisodeArchitectSource(
  [
    'ONBOARDING DATA:',
    '- Name: Test',
    '',
    'VIDEO 2 FINAL SCRIPT (voice and continuity reference; use once, do not repeat it):',
    'The ordinary-world script.',
    '',
    'VIDEO 3 FINAL SCRIPT (voice and continuity reference; use once, do not repeat it):',
    'The first-epiphany script.',
    '',
    'CURRENT VIDEO 4 JOURNEY DIRECTION (private planning context only):',
    currentDirection,
    'Use this as the intended subject and place in the seven-part journey.',
    '',
    'CURRENT VIDEO 4 PROMPTS:',
    'Question 1: I acted on the belief.'
  ].join('\n'),
  2,
  4,
  'The current Video 4 script must remain the same episode.'
);
assert(
  architectSource.includes('LEVEL: 2') &&
    architectSource.includes('VIDEO: 4') &&
    architectSource.includes('The ordinary-world script.') &&
    architectSource.includes('The first-epiphany script.') &&
    architectSource.includes('CURRENT FULL SCRIPT FOR SECTION CONTINUITY:') &&
    architectSource.includes('The current Video 4 script must remain the same episode.') &&
    (architectSource.match(new RegExp(currentDirection.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length === 1,
  'The shared episode architect source loses continuity or duplicates the current Journey Direction inside a prior script.'
);

// David, 2026-11-06: Video 1's brief is its onboarding answers alone, and Part 1 of the story
// stays in the background once. Another session reversed this on 2026-11-14 and rewrote this
// check to match; David had it restored the same day. Do not change it without his decision.
const videoOneMessage = ['Generate Video 1 script.', 'ONBOARDING DATA:', '- Name: Test', '- Background from my outside story research (context only, not the subject of this video): MAP SENTINEL', '', 'VIDEO 1 PREFILLED PROMPTS (user may have edited these):', '1. Opening declaration (read-only): Hi.', '2. What has been making this hard: BLANK SENTINEL'].join('\n');
const videoOneBrief = extractCurrentVideoBrief(videoOneMessage, 1);
const videoOneSource = buildEpisodeArchitectSource(videoOneMessage, 2, 1);
assert(
  videoOneBrief.includes('BLANK SENTINEL') && !videoOneBrief.includes('MAP SENTINEL') &&
    videoOneSource.split('MAP SENTINEL').length === 2 && videoOneSource.split('BLANK SENTINEL').length === 2,
  'Video 1 must brief from onboarding answers once, with the story\'s Part 1 as background once.'
);
{
  const appJs = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert(appJs.includes("currentJourneyDirection: videoIdx === 0 ? '' : journeyDirectionFor(videoIdx, level)") &&
    appJs.includes('Background from my outside story research (context only, not the subject of this video)'),
    'The app must send Part 1 to Video 1 as background only, never as its journey direction.');
}

// David, 2026-11-06: scripts assumed the viewer knew the map, and the 5E was not enforced.
for (const video of [2, 3, 4, 5, 6]) {
  const contracted = addWriterContract('PACKET SENTINEL', video);
  assert(contracted.includes('COLD VIEWER RULE') && contracted.endsWith('PACKET SENTINEL'), 'Video ' + video + ' lost the cold viewer rule or its packet.');
  assert(contracted.includes('5E EPIPHANY CONTRACT') === (video === 3 || video === 6), 'Only Videos 3 and 6 carry the 5E contract.');
}
assert(addWriterContract('PACKET SENTINEL', 1) === 'PACKET SENTINEL' && addWriterContract('PACKET SENTINEL', 7) === 'PACKET SENTINEL', 'Videos 1 and 7 must not change.');
for (const beat of ['DISCOVERY ARC', 'COGNITIVE REFRAME', 'AHA TRANSFER', 'COST REVELATION', 'SIMPLICITY SIGNAL', 'AUTHORITY ANCHOR']) {
  assert(addWriterContract('X', 3).includes(beat), 'The 5E contract lost ' + beat + '.');
}
assert(promptTestSource.includes('addWriterContract(preserveViewerPremiseSource(userMessage, preparedUserMessage, video), video)'), 'The Prompt Tester must use the same writer contract.');

// WBR-472, 2026-11-13: the answer-hiding path and the Epiphany audit are gone. Rig runs
// showed the "leaks" came from the map paragraph being retyped, not from the writer
// knowing the answer, and the blueprint designs the Conclusion first.
for (const source of [generationSource, promptTestSource]) {
  for (const gone of ['withholdReservedConclusion', 'writeConclusionFromMeat', 'auditEpiphanyRule', 'enforceEpiphanyRule']) {
    assert(!source.includes(gone), 'The removed patch is back: ' + gone);
  }
}

// Each video is told the next part's event, and the writer points the CTA at it.
const nextMarked = 'CURRENT VIDEO 4 PROMPTS:\n1. Q: A\n\nNEXT PART OF THE SERIES (private; it is not part of this chapter, so never plan, tell, or hint at it here): The day a guest asked when her episode was coming out.';
assert(nextPartLine(nextMarked).includes('The day a guest asked when her episode was coming out.') && nextPartLine(nextMarked).includes('private context'), 'The writer must be told the next part for the CTA.');
assert(nextPartLine('CURRENT VIDEO 4 PROMPTS:\n1. Q: A') === '', 'No next part means no CTA line.');
assert(generationSource.includes('nextPartLine(userContext)'), 'The planner packet must carry the next part line.');
{
  const sandbox = { window: {} };
  (await import('node:vm')).runInNewContext(readFileSync(new URL('../js/script-prompt-engine.js', import.meta.url), 'utf8'), sandbox);
  const build = sandbox.window.SISPromptEngine.buildUserMessage;
  const base = { level: 2, onboardingLines: [], previousVideos: [], currentMode: 'extended', currentAnswers: [{ label: 'Q', value: 'A' }], currentJourneyDirection: 'This part.' };
  assert(nextPartLine(build({ ...base, video: 4, nextPartEvent: 'The day\nit stopped.' })).includes('The day it stopped.'), 'The app must send the next part in the form the server reads.');
  assert(!build({ ...base, video: 7, nextPartEvent: 'Nothing follows.' }).includes('NEXT PART OF THE SERIES'), 'Video 7 has no next part.');
  assert(!build({ ...base, video: 4 }).includes('NEXT PART OF THE SERIES'), 'No next part is sent when the map has none.');
}
assert(generationSource.includes('never by naming it as an assumption or something they thought'), 'The Video 3 plan must show the old belief through action.');

// David, 2026-11-07: Video 3 opened on a belief the viewer had no situation for. The
// writer must get the setup right the first time, from the plan and its final contract.
assert(generationSource.includes('MEAT opens by telling them the situation in plain words') && generationSource.includes('Never open on a belief, an assumption'), 'The final writing contract must require the setup.');
assert(generationSource.includes('Open with the situation a stranger needs in plain words'), 'The architect plan must begin with the situation.');
assert(published.prompt.includes('Open the MEAT by putting a stranger in the situation in plain words'), 'The standalone rule must open the Meat on the situation.');
assert((generationSource.match(/Open on the situation in plain words/g) || []).length === 2, 'The Video 3 and 6 stage plans must open on the situation.');
assert(addWriterContract('X', 3).includes('Near the start of the MEAT, tell a stranger the situation'), 'The writer must set up the situation near the start of the Meat.');

// Phase 10 cleanup: July Level 2 routers and unused trim editors are removed from api/generate.js.
for (const deadSymbol of [
  'prepareLevelTwoVideoOneMaterial',
  'prepareLevelTwoEpiphanyMaterial',
  'prepareLevelTwoVideoFourMaterial',
  'prepareLevelTwoVideoFiveMaterial',
  'L2V1_MATERIAL_ROUTER_SYSTEM',
  'L2V3_MATERIAL_ROUTER_SYSTEM',
  'L2V4_MATERIAL_ROUTER_SYSTEM',
  'L2V5_MATERIAL_ROUTER_SYSTEM',
  'L2V6_MATERIAL_ROUTER_SYSTEM',
  'tightenMeat',
  'tightenVideoOneMeat',
  'MEAT_EDITOR_RULES'
]) {
  assert(!generationSource.includes(deadSymbol), 'Phase 10 cleanup missed dead symbol in api/generate.js: ' + deadSymbol);
}
assert(generationSource.includes('const deliveredContent = finalContent;') && !generationSource.includes("measureStage(timings, 'meat-edit'"), 'No length trim runs.');

// Phase 4, second pass, 2026-11-21: the member's direction reaches the writer as facts, since
// removing it broke continuity across the series. The blind draft for Videos 3 and 6 removes it,
// and the story writer never sees the next video's event; a separate step writes the CTA.
{
  const rawDirection = 'CURRENT VIDEO 4 JOURNEY DIRECTION (private planning context only):\n' + currentDirection + '\n\nCURRENT VIDEO 4 PROMPTS:\nQuestion 1: I acted on the belief.';
  const sheet = 'Generate Video 4 script.\n\nCURATED EPISODE ARCHITECTURE:\nTHE MOMENT:\nA prepared build sheet.';
  const writerContext = preserveViewerPremiseSource(rawDirection, sheet, 4);
  assert(writerContext.includes(currentDirection) && writerContext.endsWith(sheet), 'The writer must get the member\'s direction as facts, then the build sheet.');
  assert(preserveViewerPremiseSource(rawDirection, sheet, 7) === sheet, 'Video 7 keeps its own canon-based context.');
  assert(!withoutMemberDirection(writerContext).includes(currentDirection), 'The Video 3 and 6 blind draft must not see the direction.');
}

[
  'I could not tell whether the signal meant the choice was working.',
  'I did not know if the message would make me continue or stop.',
  'The blind spot was still sitting inside the decision I had to make.',
  'I saw the warning sign and chose to continue anyway.'
].forEach(example => {
  assert(
    !hasLevelTwoVideoFourHindsight(example),
    'Level 2 Video 4 incorrectly rejects in-the-moment uncertainty: ' + example
  );
});
[
  'Looking back, the message was the first proof that I was right.',
  'I would later realize the quiet response mattered more than the public reaction.',
  'What I could not see until later was why the choice worked.',
  'At the time, I did not recognize the warning that was already there.'
].forEach(example => {
  assert(
    hasLevelTwoVideoFourHindsight(example),
    'Level 2 Video 4 failed to detect explicit later hindsight: ' + example
  );
});

const easyPrompts = evaluateExpression(
  between(appSource, 'const VIDEO_EASY_PROMPTS = ', ';\n\nfunction getEasyPrompt')
);
const levelOneVideos = evaluateExpression(
  between(appSource, 'const level1Videos = ', ';\n\nconst level2Videos =')
);
const levelTwoVideos = evaluateExpression(
  between(appSource, 'const level2Videos = ', ';\n\nfunction getVideos')
);
const adminCatalog = evaluateExpression(
  between(adminQuestionsSource, 'const PROMPT_QUESTION_CATALOG = ', ';\n')
);

assert(
  JSON.stringify(easyPrompts[1].map(item => item && normalizeQuestion(item))) ===
    JSON.stringify(adminCatalog.easy.l1.map(item => item && normalizeQuestion(item))),
  'Level 1 easy questions differ between the app and admin tester.'
);
assert(
  JSON.stringify(easyPrompts[2].map(item => item && normalizeQuestion(item))) ===
    JSON.stringify(adminCatalog.easy.l2.map(item => item && normalizeQuestion(item))),
  'Level 2 easy questions differ between the app and admin tester.'
);
assert(
  JSON.stringify(levelOneVideos.map(normalizeVideo)) === JSON.stringify(adminCatalog.l1.map(normalizeVideo)),
  'Level 1 extended questions differ between the app and admin tester.'
);
assert(
  JSON.stringify(levelTwoVideos.map(normalizeVideo)) === JSON.stringify(adminCatalog.l2.map(normalizeVideo)),
  'Level 2 extended questions differ between the app and admin tester.'
);

assert(levelOneVideos[5].prompts.length === 4, 'Level 1 Video 6 should ask four journal questions.');
assert(levelTwoVideos[5].prompts.length === 4, 'Level 2 Video 6 should ask four journal questions.');
assert(
  /counterintuitive or contrary to common sense/i.test(levelTwoVideos[5].prompts[0].label),
  'Level 2 Video 6 does not ask directly for the counterintuitive elixir.'
);
assert(
  /hardest part.*neither connection is required|neither connection is required/i.test(levelTwoVideos[5].note),
  'Level 2 Video 6 still implies that Video 3 or Video 5 is required.'
);
assert(
  levelOneVideos[5].legacyPrompts.some(prompt => prompt.key === 'v5p2') &&
    levelTwoVideos[5].legacyPrompts.some(prompt => prompt.key === 'v5p2'),
  'Existing Video 6 answers would be discarded instead of retained as optional legacy context.'
);
assert(levelOneVideos[6].prompts.length === 2, 'Level 1 Video 7 should ask two extended journal questions.');
assert(levelTwoVideos[6].prompts.length === 2, 'Level 2 Video 7 should ask two extended journal questions.');
assert(
  levelOneVideos[6].prompts.map(prompt => prompt.key).join('|') === 'v6p1|v6p2' &&
    levelTwoVideos[6].prompts.map(prompt => prompt.key).join('|') === 'v6p1|v6p2',
  'Video 7 should preserve the existing present-change and unfinished answer keys.'
);
assert(
  !JSON.stringify([levelOneVideos[6], levelTwoVideos[6]]).includes('What did telling') &&
    !JSON.stringify([levelOneVideos[6], levelTwoVideos[6]]).includes('why would the right person want to keep following'),
  'Video 7 still asks the user to synthesize the journey or justify the follow.'
);

const videoSevenMessage = buildUserMessage({
  level: 2,
  video: 7,
  onboardingLines: ['- Name: Return Tester'],
  previousVideos: [{
    video: 1,
    mode: 'extended',
    answers: [{ label: 'RAW ANSWER SENTINEL', value: 'DISCARDED DETAIL SENTINEL' }],
    script: 'FINAL SCRIPT SENTINEL'
  }, {
    video: 2,
    mode: 'easy',
    easyAnswer: 'FALLBACK ANSWER SENTINEL',
    answers: [],
    script: ''
  }],
  currentMode: 'extended',
  currentEasyAnswer: '',
  currentAnswers: [{ label: 'PRESENT CHANGE', value: 'CURRENT RETURN SENTINEL' }],
  currentJourneyDirection: 'RETURN DIRECTION SENTINEL'
});
assert(videoSevenMessage.includes('FINAL SCRIPT SENTINEL'), 'Video 7 lost a prior final script.');
assert(!videoSevenMessage.includes('RAW ANSWER SENTINEL') && !videoSevenMessage.includes('DISCARDED DETAIL SENTINEL'), 'Video 7 still receives raw answers behind an existing final script.');
assert(videoSevenMessage.includes('FALLBACK ANSWER SENTINEL'), 'Video 7 lost the raw-answer fallback for a chapter without a final script.');
assert(videoSevenMessage.includes('CURRENT RETURN SENTINEL') && videoSevenMessage.includes('RETURN DIRECTION SENTINEL'), 'Video 7 lost its current return evidence or Journey Direction.');
assert(
  videoSevenMessage.includes('final scripts are the audience canon') &&
    videoSevenMessage.includes('Build the return as the active Video 7 blueprint describes.') &&
    videoSevenMessage.includes('Omit additional events that perform a narrative job already completed') &&
    videoSevenMessage.includes('Make the full journey understandable to a cold viewer') &&
    browserEngineSource.includes('final scripts are the audience canon') &&
    browserEngineSource.includes('Make the full journey understandable to a cold viewer'),
  'The member message lost the Video 7 audience-canon rule.'
);
const videoSevenArchitectSource = buildVideoSevenReturnSource(
  [
    'ONBOARDING DATA:',
    '- Name: Return Tester',
    '',
    'VIDEO 1 FINAL SCRIPT (audience canon; select only what supports the return):',
    'FIRST CANON SCRIPT SENTINEL',
    '',
    'VIDEO 2 FINAL SCRIPT (audience canon; select only what supports the return):',
    'SECOND CANON SCRIPT SENTINEL',
    '',
    'CURRENT VIDEO 7 JOURNEY DIRECTION (private planning context only):',
    'RETURN DIRECTION SENTINEL',
    'Use this to clarify the desired return destination, differentiation, unfinished flaw, or horizon. Do not translate it as a new local premise or let it replace the six final scripts. Do not pull in future journey directions.',
    '',
    'CURRENT VIDEO 7 PROMPTS:',
    'Question 1: CURRENT RETURN SENTINEL'
  ].join('\n'),
  2,
  ''
);
assert(
  extractCurrentJourneyDirection(
    [
      'CURRENT VIDEO 7 JOURNEY DIRECTION (private planning context only):',
      'RETURN DIRECTION SENTINEL',
      'Use this to clarify the desired return destination, differentiation, unfinished flaw, or horizon. Do not translate it as a new local premise or let it replace the six final scripts. Do not pull in future journey directions.',
      '',
      'CURRENT VIDEO 7 PROMPTS:',
      'Question 1: CURRENT RETURN SENTINEL'
    ].join('\n'),
    7
  ) === 'RETURN DIRECTION SENTINEL',
  'Video 7 Journey Direction extraction includes its private routing instruction.'
);
assert(
  videoSevenArchitectSource.includes('VIDEO 1 FINAL SCRIPT:\nFIRST CANON SCRIPT SENTINEL') &&
    videoSevenArchitectSource.includes('VIDEO 2 FINAL SCRIPT:\nSECOND CANON SCRIPT SENTINEL') &&
    videoSevenArchitectSource.includes('CURRENT RETURN DIRECTION:\nRETURN DIRECTION SENTINEL') &&
    videoSevenArchitectSource.includes('CURRENT VIDEO 7 ANSWERS:') &&
    !videoSevenArchitectSource.includes('FIRST CANON SCRIPT SENTINEL\n\nVIDEO 2 FINAL SCRIPT (audience canon'),
  'Video 7 synthesis cannot independently read the audience canon, return direction, and current answers.'
);

console.log('Story architecture checks passed for all 14 video paths and both question catalogs.');

// David, 2026-11-07: "was never X. It was Y" slipped past the false-balance detector in
// four Video 3 conclusions. All five database matches were the real formula.
{
  const { validateOutput: validateForNever } = await import('../api/_lib/prompt-engine.js');
  const engineSource = readFileSync(new URL('../api/_lib/prompt-engine.js', import.meta.url), 'utf8');
  const neverScript = conclusion => '[HOOK]\nA hook here.\n\n[OPEN LOOP]\nWhy did one video take two weeks?\n\n[MEAT]\nI recorded for two weeks.\n\n[CONCLUSION]\n' + conclusion + '\n\n[CTA]\nFollow along because the next part of my 7 Video Challenge is next.';
  const falseBalance = text => validateForNever(neverScript(text), 3, 1, '', '').issues.some(issue => /false-balance/i.test(issue));
  assert(falseBalance('My skill was never in speaking alone. It was in responding to another person.'), 'The detector must catch "was never X. It was Y."');
  assert(falseBalance('Perfection was never protecting my reputation, it was protecting my fear.'), 'The detector must catch "was never X, it was Y."');
  assert(!falseBalance('A camera takes the person away. What you know stays in the room.'), 'A direct conclusion must not be flagged.');
  assert(engineSource.includes('OPEN_LOOP_NO_BORROWING_RULE') && (engineSource.match(/OPEN_LOOP_NO_BORROWING_RULE/g) || []).length >= 3, 'Open Loop retries and repairs must not borrow from the Meat.');
}

// David, 2026-11-08: "I thought it was X, but it was actually Y" is the banned correction formula.
{
  const { validateOutput: validateThought } = await import('../api/_lib/prompt-engine.js');
  const flagged = (text, video) => validateThought('[HOOK]\nA hook here.\n\n[OPEN LOOP]\nWhy did one video take two weeks?\n\n[MEAT]\n' + (video === 1 ? text : 'I recorded for two weeks.') + '\n\n[CONCLUSION]\n' + (video === 1 ? 'I am doing it.' : text) + '\n\n[CTA]\nFollow along because the next part of my 7 Video Challenge is next.', video, 1, '', '').issues.some(issue => /false-balance/i.test(issue));
  assert(flagged('The skill I thought I had was explaining, but the camera showed me it was actually responding.', 3), 'The detector must catch "I thought it was X, but it was actually Y."');
  assert(!flagged("I never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos.", 1), 'A legitimate Video 1 line must not be flagged.');
}

// David, 2026-11-16. Built against a hand-written target set he approved on its second pass.
{
  const gen = await import('../api/generate.js');
  const engine = await import('../api/_lib/prompt-engine.js');
  // Each video's planner reads that video's own blueprint section, for either level.
  const fall = gen.episodeArchitectSystem(5, 2);
  assert(fall.includes('ACTIVE VIDEO BLUEPRINT') && fall.includes('THE ONE-WAY DOOR:') && fall.includes('WHERE EACH ANSWER GOES:'), 'The Level 2 Video 5 planner must read its own blueprint section.');
  assert(gen.episodeArchitectSystem(4, 1).includes('Midpoint Orientation') && !gen.episodeArchitectSystem(4, 1).includes('Ordeal Cliff'), 'Level 1 Video 4 must be planned from the Level 1 section, not Level 2\'s.');
  assert(gen.episodeArchitectSystem(4, 2, 'x <l2_v4_rules>DRAFT SENTINEL</l2_v4_rules> y').includes('DRAFT SENTINEL'), 'The Prompt Tester\'s draft blueprint must reach the planner.');
  assert(gen.EPISODE_ARCHITECT_SYSTEM.includes('THE MOMENT is the one scene this video lives in') && gen.EPISODE_ARCHITECT_SYSTEM.includes('build the scene yourself'), 'The planner must choose one moment and build the scene when notes are thin.');
  // Phase 7: Seamless Rule, positive voice cues, Myers/Pargin tones, zero em dashes, 270-360 range, 7 models of form.
  const promptText = engine.publishedPrompt().prompt;
  assert(!promptText.includes('\u2014'), 'Phase 7: blueprints.txt must contain zero em dashes.');
  assert(
    promptText.includes('Follow David\'s Seamless Rule') &&
      promptText.includes('270-360 words for Videos 2 through 7, untrimmed') &&
      promptText.includes('Sound like David\'s own best voice'),
    'Phase 7: global rules must carry Seamless Rule, David\'s positive voice cadence, and 270-360 untrimmed range.'
  );
  for (const level of [1, 2]) {
    const v1 = engine.buildSystemPrompt(promptText, level, 1);
    const v3 = engine.buildSystemPrompt(promptText, level, 3);
    const v6 = engine.buildSystemPrompt(promptText, level, 6);
    assert(v1.includes('Elyse Myers') && v1.includes('voice memo'), `Phase 7: Level ${level} V1 must use Elyse Myers voice-memo tone description.`);
    assert(v3.includes('Pargin tone') && v3.includes('hidden'), `Phase 7: Level ${level} V3 must use Pargin tone description.`);
    assert(v6.includes('Pargin tone') && v6.includes('quiet'), `Phase 7: Level ${level} V6 must use Pargin tone description.`);
  }
  // The writer is told what to do: one story, connected Meat, David's voice, a lead-in to the Conclusion, the video's tone, and a per-video model of form.
  for (const part of ['ONE STORY', 'CONNECTED MEAT', 'DAVID\'S VOICE', 'CONCLUSION LEAD-IN', 'TONE', 'LENGTH', 'MODEL OF FORM']) {
    assert(gen.SCRIPT_FORM_CONTRACT.includes(part), 'The writer\'s form contract lost: ' + part);
  }
  assert(typeof gen.scriptFormContract === 'function' && gen.SCRIPT_FORM_MODELS && Object.keys(gen.SCRIPT_FORM_MODELS).length === 7, 'Phase 7: must define 7 distinct models of form.');
  const modelBodies = new Set();
  assert(gen.SCRIPT_FORM_MODELS[1].includes('OPENING DECLARATION'), 'Phase 7: Video 1 model of form must include the mandatory opening declaration.');
  for (let video = 1; video <= 7; video++) {
    const contract = gen.scriptFormContract(video);
    assert(contract.includes('MODEL OF FORM (Video ' + video + ':') && !contract.includes('\u2014'), 'Phase 7: video ' + video + ' model header or em-dash check failed.');
    const modelBody = gen.SCRIPT_FORM_MODELS[video];
    assert(modelBody && modelBody.includes('[MEAT]') && modelBody.includes('[CONCLUSION]') && modelBody.includes('[CTA]'), 'Phase 7: video ' + video + ' model must show [MEAT], [CONCLUSION], and [CTA].');
    modelBodies.add(modelBody);
    const spokenBody = modelBody.slice(modelBody.indexOf('[MEAT]'));
    const sampleScript = '[HOOK]\nA stranger might stop scrolling for a moment right here.\n\n[OPEN LOOP]\nWhy would that one afternoon shift how my work held up afterward?\n\n' + spokenBody;
    const issues = engine.validateOutput(sampleScript, video, video === 1 ? 1 : 2, '', promptText).issues.filter(
      i => /banned|false-balance|em dash|cta|because/i.test(i)
    );
    assert(issues.length === 0, 'Phase 7 model ' + video + ' failed validation: ' + issues.join(' | '));
  }
  assert(modelBodies.size === 7, 'Phase 7: all 7 models of form must be distinct.');
  // The next part is context. The blueprint decides what a CTA reveals.
  const next = gen.nextPartLine('NEXT PART OF THE SERIES (private; it is not part of this chapter, so never plan, tell, or hint at it here): The day it ended.');
  assert(next.includes('The active video blueprint decides what this CTA may reveal') && !next.includes('give that coming event in plain words'), 'The next-part line must not tell the CTA to announce the event.');
  // Phase 5, David 2026-11-25: each video has a job and its hook serves that job. The job is the HOOK
  // beat in the video's own section; there is no global recipe.
  for (const level of [1, 2]) {
    const beats = [1, 2, 3, 4, 5, 6, 7].map(video => engine.videoHookBeat(engine.buildSystemPrompt(engine.publishedPrompt().prompt, level, video)));
    assert(beats.every(Boolean) && new Set(beats).size === 7, 'Every video must give its hook its own job, in its own section.');
    for (let video = 1; video <= 7; video++) {
      const system = engine.buildSystemPrompt(engine.publishedPrompt().prompt, level, video);
      const message = engine.hookStudioMessage({ script: '[HOOK]\nh\n\n[OPEN LOOP]\no\n\n[MEAT]\nMEAT SENTINEL.\n\n[CONCLUSION]\nCONCLUSION SENTINEL.\n\n[CTA]\nc', systemPrompt: system, userMessage: '', level, video });
      assert(message.includes(beats[video - 1]) && message.includes('CONCLUSION SENTINEL') && message.includes('MEAT SENTINEL'), 'The hook writer gets its own video\'s job and the whole story.');
    }
  }
  const hookText = engine.HOOK_STUDIO_SYSTEM + engine.extractTaggedSection(engine.publishedPrompt().prompt, 'hook_rule');
  assert(!/\[[a-z]/i.test(hookText.replace(/\{[^}]*\}/g, '')) && !/Hook: "|Report: "|short beats|shorter is better/i.test(hookText), 'The hook prompt holds no shapes and no example sentences to copy.');
  assert(hookText.includes('never tell them what they do, why they do it, or how they feel') && engine.HOOK_STUDIO_SYSTEM.includes('not from the story\'s events') && hookText.includes('one complete, connected sentence'), 'David\'s hook rules: no attack or assumption, no story scenes, complete sentences.');
  assert(engineSource.includes('You are scrolling on your phone') && engineSource.includes('You choose the winning hook') && typeof engine.hookKindsForVideo === 'function', 'Restored cold listener, judge, and per-video hook kinds must be active.');
  assert(engine.unsupportedHookFigures('I hid it for nineteen years.', 'I worked there for 19 years.').length === 0 && engine.unsupportedHookFigures('I wish I knew at twenty-five.', 'I was fifty.').length === 1 && engine.unsupportedHookFigures('In a decade of work.', 'I work hard.').length === 1 && engine.unsupportedHookFigures('I said it three times.', '').length === 0, 'A hook figure the member never gave must be caught.');
  assert(engine.sameHook('I almost deleted the one video my daughter actually asked me to send.', 'I almost deleted the video my daughter asked me to keep.') && !engine.sameHook('Do you ever nod along at work?', 'I told my father I was fine waiting tables.'), 'A hook repeated inside a series must be recognized.');
  // Invented story detail is allowed; made-up numbers and results are not.
  const v4 = text => engine.validateOutput('[HOOK]\nA hook for you.\n\n[OPEN LOOP]\nWould one person treat my story like it mattered then?\n\n[MEAT]\n' + text + '\n\n[CONCLUSION]\nA man asked me about it.\n\n[CTA]\nIf you know that feeling, follow me because this is video 4 of 7 in my 7 Video Challenge and the next part is where I lose it.', 4, 2, '', engine.publishedPrompt().prompt).issues.filter(i => /unsupported precise detail/.test(i)).length;
  assert(v4('Mine had already eaten two weeks, and a few weeks later it was done.') === 0, 'Invented time details must be allowed in Level 2 Video 4.');
  assert(v4('It got ten thousand views and fifty comments overnight.') > 0, 'Made-up audience numbers must still be rejected.');
}

// The draft writer is sent what it writes, and ends on the banned list.
{
  const gen = await import('../api/generate.js');
  const engine = await import('../api/_lib/prompt-engine.js');
  const full = engine.buildSystemPrompt(engine.publishedPrompt().prompt, 2, 5);
  const draft = gen.draftWriterSystem(full);
  assert(!draft.includes('<hook_rule>') && !draft.includes('<open_loop_rule>') && draft.includes('<banned_script_terms>') && draft.includes('THE FALL STANDARD:') && draft.trim().endsWith('it was standing in for.'), 'The draft writer must get its video, the style guide and the banned list, without the later stages\' rules.');
  assert(full.includes('<hook_rule>') && full.includes('<open_loop_rule>'), 'The Hook and Open Loop stages must still receive their rules.');
  // Phase 4: both go through draftScript, which uses the trimmed writer prompt in one step or two.
  const generationText = readFileSync(new URL('../api/generate.js', import.meta.url), 'utf8');
  // Phase 4, second pass: tested by behavior. The story writer gets the trimmed prompt and never
  // the next video's event; the CTA step gets the event and the finished story.
  {
    const next = '\n\nNEXT PART OF THE SERIES (private; it is not part of this chapter, so never plan, tell, or hint at it here): The garage fire.';
    const sheet = 'CURATED EPISODE ARCHITECTURE:\nTHE MOMENT:\nThe huddle.\nRESERVED CONCLUSION:\nAsking out loud keeps people safe.' + gen.nextPartLine(next);
    const calls = [];
    const fake = async (system, user) => { calls.push({ system, user }); return calls.length === 1 ? '[HOOK]\nh\n\n[OPEN LOOP]\no\n\n[MEAT]\nThe story.\n\n[CONCLUSION]\nThe turn.\n\n[CTA]\nOld CTA.' : '[CTA]\nFollow along, because next is a hard week.'; };
    const result = await gen.draftScript({ systemPrompt: full, context: sheet, level: 2, video: 4, callModelFn: fake });
    assert(calls.length === 2 && calls[0].system === draft, 'Video 4 drafts the story with the trimmed writer prompt, then writes the CTA.');
    assert(!/garage fire/.test(calls[0].user) && /garage fire/.test(calls[1].user) && calls[1].user.includes('The story.'), 'Only the CTA step may see the next video, and it sees the finished story.');
    assert(calls[1].user.includes(gen.ctaFormLine(4)) && gen.ctaFormLine(4).includes('THIS IS VIDEO 4 OF 7.') && gen.ctaFormLine(4).includes('"because" exactly once'), 'The CTA step must be told which video it is, to name the next one without a number, and to use "because" once.');
    assert(result.includes('next is a hard week') && !result.includes('Old CTA') && result.includes('The story.'), 'The CTA step replaces only the CTA.');
    const plannerSource = readFileSync(new URL('../api/generate.js', import.meta.url), 'utf8');
    assert(plannerSource.includes('const source = withoutNextPart(buildEpisodeArchitectSource(userContext, level, number, existingScript));'), 'The planner must not see the next video\'s event.');
    calls.length = 0;
    const threeFake = async (system, user) => { calls.push({ system, user }); return calls.length === 1 ? '[HOOK]\nh\n\n[OPEN LOOP]\no\n\n[MEAT]\nThe story.\n\n[CONCLUSION]\nx\n\n[CTA]\nx' : '[CONCLUSION]\nThe turn.\n\n[CTA]\nFollow along.'; };
    await gen.draftScript({ systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 2, 3), context: sheet, level: 2, video: 3, callModelFn: threeFake });
    assert(calls.length === 2 && !/garage fire/.test(calls[0].user) && !/Asking out loud/.test(calls[0].user) && /garage fire/.test(calls[1].user), 'The Video 3 blind draft sees neither the next video nor the realization; its closing step sees the next video.');
    assert(calls[1].user.includes(gen.ctaFormLine(3)), 'The Video 3 closing step gets the same CTA rules.');
  }
  for (const source of [generationText, readFileSync(new URL('../api/prompt-test.js', import.meta.url), 'utf8')]) {
    assert(source.includes('draftScript({ systemPrompt, context:'), 'Live generation and the Prompt Tester must both draft through draftScript.');
  }
  console.log('Draft writer prompt for Level 2 Video 5: ' + draft.split(/\s+/).length + ' words (was ' + full.split(/\s+/).length + ' before trimming, about 11,500 before the rebuild).');
}

// Phase 2, 2026-11-21.
{
  // Video 1: the app screen, the Prompt Tester and the generator use the same four inputs.
  const testerSource = readFileSync(new URL('../js/admin-prompt-tester.js', import.meta.url), 'utf8');
  for (const label of ['Opening declaration (read-only)', 'What has been making this hard', 'What you are moving toward']) {
    assert(appSource.includes(label) && testerSource.includes(label), `Video 1 input "${label}" must match between the app and the Prompt Tester.`);
  }
  assert(appSource.includes('function setVideoOneSource(') && appSource.includes('const videoOneSources = videoOnePromptAnswers(level);'), 'The Video 1 screen must show and edit the answers Video 1 is written from.');
  assert(testerSource.includes("'- Background from my outside story research (context only, not the subject of this video): '"), 'The Prompt Tester must give Video 1 the same background line as the app.');
  // Video 1: the Meat picks up where the declaration leaves off.
  for (const level of [1, 2]) {
    assert(extractTaggedSection(published.prompt, 'l' + level + '_v1_rules').includes("The first sentence of the MEAT picks up where the declaration's last words leave off"), `Level ${level} Video 1 lost the declaration-to-Meat seam.`);
  }
  // Level 1 Video 2 is Ordinary World and Refusal, so it asks for the refusal and routes it.
  const refusal = 'What made staying the same feel safer than letting that part of you count for more?';
  assert(appSource.includes(refusal) && adminQuestionsSource.includes(refusal) && appSource.includes('key:"v1p3"'), 'Level 1 Video 2 must ask for the refusal in the app and the Prompt Tester.');
  assert(extractTaggedSection(published.prompt, 'l1_v2_rules').includes('4. What made staying the same feel safer → the refusal and the unresolved CONCLUSION.'), 'Level 1 Video 2 must route the refusal answer.');
  // One description of each chapter: the journey block points at the video blueprint instead of describing chapters.
  const journeyBlock = extractTaggedSection(published.prompt, 'the_7_video_journey');
  assert(!/\n\d\. VIDEO \d/.test(journeyBlock) && journeyBlock.includes('The active video blueprint describes the chapter being written'), 'The journey block must not keep its own description of each chapter.');
  assert(!/learning to accept guidance/.test(published.prompt), 'Level 2 must not require a guide.');
  assert(!extractTaggedSection(published.prompt, 'l2_v6_rules').includes('invitation to work'), 'No video offers an invitation to work with the speaker.');
}
console.log('Phase 2 checks: one description per chapter, Video 1 parity, and the Level 1 refusal question hold.');

// Phase 3, 2026-11-21: banned words and false balance are fixed sentence by sentence, and a
// script that still breaks either is refused, never delivered.
{
  const engine = await import('../api/_lib/prompt-engine.js');
  const { repairVoiceSentences, reviewAndRepairScript, validateOutput, publishedPrompt: published3, buildSystemPrompt: focus } = engine.default || engine;
  const systemPrompt = focus(published3().prompt, 1, 4);
  const meat = 'I signed up for the open mic at the library in January. There was something about the room that scared me. I went in anyway and read a poem about my worst perm. Walt laughed so hard he took his glasses off.';
  const script = '[HOOK]\nPlaceholder hook.\n\n[OPEN LOOP]\nPlaceholder open loop.\n\n[MEAT]\n' + meat + '\n\n[CONCLUSION]\nBy fall I had a seat in the second row.\n\n[CTA]\nCTA text.';
  const sent = [];
  const fakeModel = async (system, user) => {
    sent.push(user);
    return JSON.stringify({ replacements: { 1: 'The folding chairs and the coffee urn scared me.' } });
  };
  const repaired = await repairVoiceSentences({ script, systemPrompt, callModel: fakeModel, provisionalHook: true, provisionalOpenLoop: true, level: 1, video: 4 });
  const repairedMeat = /\[MEAT\]\n([\s\S]*?)\n\n\[CONCLUSION\]/.exec(repaired)[1];
  // Phase 4, second pass: the whole script goes along read-only, so the fixer knows the speaker;
  // only the flagged sentence is offered for replacement.
  const toFix = sent[0].slice(sent[0].indexOf('PASSAGES TO FIX:'));
  assert(sent.length === 1 && toFix.includes('Passage: There was something about the room that scared me.') && !/Passage: [^\n]*Walt laughed/.test(toFix) && sent[0].includes('THE WHOLE SCRIPT (read-only, for context):') && sent[0].includes('Walt laughed'), 'Only the flagged sentence is offered for repair, with the whole script as read-only context.');
  assert(repairedMeat === 'I signed up for the open mic at the library in January. The folding chairs and the coffee urn scared me. I went in anyway and read a poem about my worst perm. Walt laughed so hard he took his glasses off.', 'Every other sentence keeps its exact words.');
  // A repair that keeps the banned word is retried, and a script that cannot be cleaned is refused.
  let refused = false;
  try {
    await reviewAndRepairScript({
      script, systemPrompt, userMessage: 'Plan.', level: 1, video: 4, provisionalHook: true, provisionalOpenLoop: true,
      callModel: async (system) => /story editor/.test(system) ? '{"pass":true,"issues":[],"replacements":{}}'
        : /fix single sentences/.test(system) ? '{"replacements":{"1":"There was something in that room."}}'
        : '{"pass":false,"issues":[],"replacements":{}}'
    });
  } catch (error) { refused = /still needs correction/.test(error.message); }
  assert(refused, 'A script that still holds a banned word must be refused, never delivered.');
  assert(validateOutput(repaired, 4, 1, '', '').sectionIssues.MEAT === undefined || !validateOutput(repaired, 4, 1, '', '').sectionIssues.MEAT.some(issue => /banned/.test(issue)), 'The repaired Meat is clean.');
}
console.log('Phase 3 checks: sentence-level repair touches only flagged sentences, and an uncleanable script is refused.');

// Phase 4, 2026-11-21: the build sheet and the two-step epiphany.
{
  const gen = await import('../api/generate.js');
  const engine = (await import('../api/_lib/prompt-engine.js'));
  const { buildSystemPrompt: focus4, publishedPrompt: pub4 } = engine.default || engine;
  // Two-step: the Meat writer never sees the realization; the Conclusion is written from the finished Meat.
  const sheet = ['Generate Video 3 script.', '', 'CURATED EPISODE ARCHITECTURE:', 'THE MOMENT:', 'The wedding toast.', 'THE TURN:', 'TURN SENTINEL', 'WHAT A STRANGER NEEDS:', '- my niece', 'DETAILS THAT CARRY IT:', '- the napkin', 'BEATS:', '1. The toast.', 'RESERVED CONCLUSION:', 'ANSWER SENTINEL', 'HELD BACK:', 'HELD SENTINEL', 'VOICE SIGNALS:', 'plain', '', 'The story has already been built. Use this sheet as the plan.'].join('\n');
  const calls = [];
  const drafted = await gen.draftScript({ systemPrompt: focus4(pub4().prompt, 1, 3), context: sheet, level: 1, video: 3, callModelFn: async (system, user) => {
    calls.push(user);
    return calls.length === 1
      ? '[HOOK]\nh\n\n[OPEN LOOP]\no\n\n[MEAT]\nI read the napkin poem at my niece\'s wedding.\n\n[CONCLUSION]\nplaceholder\n\n[CTA]\nplaceholder'
      : '[CONCLUSION]\nI drove home thinking about that napkin. Good enough is what you find out after you go.\n\n[CTA]\nIf that sounds like you, follow along with my 7 Video Challenge, because next I try it on purpose.';
  } });
  assert(calls.length === 2 && !/TURN SENTINEL|ANSWER SENTINEL|HELD SENTINEL/.test(calls[0]) && calls[0].includes('The wedding toast.'), 'The Video 3 Meat writer must not see the turn, the answer, or what is held back.');
  assert(calls[1].includes('ANSWER SENTINEL') && calls[1].includes('I read the napkin poem'), 'The Conclusion must be written from the finished Meat with the answer.');
  assert(drafted.includes('Good enough is what you find out after you go.') && drafted.includes('I read the napkin poem'), 'The two-step draft keeps the Meat and adds the written Conclusion.');
  // Video 4 is drafted in one step.
  let oneStep = 0;
  await gen.draftScript({ systemPrompt: focus4(pub4().prompt, 1, 4), context: sheet, level: 1, video: 4, callModelFn: async () => { oneStep++; return 'x'; } });
  assert(oneStep === 1, 'Only Videos 3 and 6 are drafted in two steps.');
}
console.log('Phase 4 checks: the two-step epiphany and the separate CTA step behave as designed.');

// Phase 5, 2026-11-21: the hook is chosen first, from both kinds of hook, without repeating an
// earlier video's shape; the open loop is then written from it.
{
  const vm = await import('node:vm');
  const engine = (await import('../api/_lib/prompt-engine.js'));
  const { earlierSeriesHooks, finalizeScriptHook, finalizeScriptOpenLoop, buildSystemPrompt: focus5, publishedPrompt: pub5 } = engine.default || engine;
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(new URL('../js/script-prompt-engine.js', import.meta.url), 'utf8'), sandbox);
  const five = (hook) => '[HOOK]\n' + hook + '\n\n[OPEN LOOP]\nol\n\n[MEAT]\nm\n\n[CONCLUSION]\nc\n\n[CTA]\nfollow';
  const request = sandbox.window.SISPromptEngine.buildUserMessage({ level: 1, video: 3, onboardingLines: ['- Name: X'], previousVideos: [
    // As the app sends them: labels stripped by canonicalScript.
    { video: 1, mode: 'extended', answers: [], script: sandbox.window.SISPromptEngine.canonicalScript(five('FIRST HOOK SENTINEL.'), 1, 'Hi, my name is X.') },
    { video: 2, mode: 'easy', easyAnswer: '', answers: [], script: sandbox.window.SISPromptEngine.canonicalScript(five('SECOND HOOK SENTINEL.'), 2, '') }
  ], currentMode: 'easy', currentEasyAnswer: 'x', currentAnswers: [], currentJourneyDirection: 'd' });
  const earlier = earlierSeriesHooks(request);
  assert(earlier.length === 2 && earlier[0].includes('FIRST HOOK SENTINEL') && earlier[1].startsWith('Video 2:'), 'The Hook Studio must read the earlier videos\' hooks from the request.');
  const systemPrompt = focus5(pub5().prompt, 1, 3);
  const story = '[HOOK]\nProvisional.\n\n[OPEN LOOP]\nProvisional open loop.\n\n[MEAT]\nI believed it thirty years. I read a poem off a napkin at my niece\'s wedding, it took ninety seconds, and a stranger asked to keep it.\n\n[CONCLUSION]\nGood enough is what you find out after you go.\n\n[CTA]\nIf that is you, follow along with my 7 Video Challenge, because the next video is where I try it on purpose.';
  const seen = [];
  const hooked = await finalizeScriptHook({ script: story, systemPrompt, userMessage: 'PREPARED', seriesContext: request, level: 1, video: 3, provisionalOpenLoop: true, callModel: async (system, user) => {
    seen.push({ system, user });
    if (/Hook Studio/.test(system)) return JSON.stringify({ candidates: ['I believed you had to be good first for thirty years until a room proved it wrong in ninety seconds.', 'If you are waiting to feel ready, this is going to feel familiar.', 'Most people think I am shy, yet they do not see the poems.', 'You have been told to get good first, and it is costing you the room.', 'I told myself I would read one when I felt ready thirty years ago.', 'Have you ever kept a gift you made hidden from the people you love?'] });
    if (/scrolling on your phone/.test(system)) {
      const n = (String(user).match(/^\d+\. /gm) || []).length;
      return JSON.stringify({ lines: Array.from({ length: n }, (_, i) => ({ number: i + 1, heard: 'clear hook', lost: false, accuses: false })), order: Array.from({ length: n }, (_, i) => i + 1) });
    }
    return JSON.stringify({ pass: true, hook: 'I believed you had to be good first for thirty years until a room proved it wrong in ninety seconds.', reason: 'carries the job' });
  } });
  const studio = seen.find(call => /Hook Studio/.test(call.system));
  assert(studio.user.includes('TONE: Pargin tone with gravity and zero heaviness') && studio.user.includes('Video 1: FIRST HOOK SENTINEL.') && studio.user.includes('Good enough is what you find out after you go.') && studio.user.includes('I read a poem off a napkin'), 'The Hook Studio must get the tone, the earlier hooks, and the finished story.');
  assert(hooked.includes('[HOOK]\nI believed you had to be good first'), 'The chosen hook goes into the script.');
  const loopCalls = [];
  await finalizeScriptOpenLoop({ script: hooked, systemPrompt, userMessage: 'PREPARED', level: 1, video: 3, callModel: async (system, user) => {
    loopCalls.push({ system, user });
    if (/Open Loop Architect/.test(system)) return JSON.stringify({ answer_kind: 'REFRAME', retention_question: 'What did the stranger asking to keep it prove about waiting?', conclusion_answer: 'Good enough is found by going.', meat_boundary: 'The reading and the request.', known_before_payoff: 'She read it unready.', quarantined_details: [] });
    return JSON.stringify({ open_loop: 'I had a whole rule about getting good first, and that night I broke it with my hands shaking. What I could not explain on the drive home was why the rule had stopped making any sense.' });
  } });
  assert(loopCalls.every(call => call.user.includes('I believed you had to be good first')), 'The open loop architect and writer must both see the chosen hook.');
  assert(!engine.default?.OPEN_LOOP_WRITER_SYSTEM?.includes('independent from the HOOK') && !engineSource.includes('The OPEN LOOP is independent from the HOOK') && !engineSource.includes('independent from the Hook'), 'The open loop is no longer independent from the hook.');
  assert(!engine.extractTaggedSection(engine.publishedPrompt().prompt, 'episode_architecture_rule').includes('Open Loop remains an independent'), 'Episode architecture rule no longer says the Open Loop is independent.');
}
{
  assert(engineSource.includes("repeatedSectionPhrase(sections.HOOK, openLoop, 6)"), 'An open loop that copies its hook must be rewritten.');
  const engine = (await import('../api/_lib/prompt-engine.js'));
  const listenerAndJudge = (handler) => async (system, user) => {
    if (system === engine.HOOK_LISTENER_SYSTEM) {
      const count = (String(user).match(/^\d+\. /gm) || []).length;
      return JSON.stringify({
        lines: Array.from({ length: count }, (_, i) => ({ number: i + 1, heard: 'clear tension', lost: false, accuses: false })),
        order: Array.from({ length: count }, (_, i) => i + 1)
      });
    }
    if (system === engine.HOOK_JUDGE_SYSTEM) {
      const first = (String(user).match(/^HOOK CANDIDATES:\n1\. ([^\n]+)/m) || [])[1] || '';
      return JSON.stringify({ pass: true, hook: first.trim(), reason: 'chosen cleanly' });
    }
    return handler(system, user);
  };
  const run = async replies => {
    const seen = [];
    const hook = await engine.generateFinalHook({
      script: '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI read a poem at a wedding.\n\n[CONCLUSION]\nGood enough comes after.\n\n[CTA]\nFollow along with my 7 Video Challenge.',
      systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 1, 3),
      userMessage: '',
      level: 1,
      video: 3,
      provisionalOpenLoop: true,
      callModel: listenerAndJudge(async system => { seen.push(system); return JSON.stringify({ candidates: replies[seen.length - 1] }); })
    });
    return { hook, calls: seen.length };
  };
  const first = await run([['I believed it for [the years].', 'Have you ever kept a letter you wrote in a drawer?', 'Being careful can be a way to hide.']]);
  assert(first.hook === 'Have you ever kept a letter you wrote in a drawer?' && first.calls === 1, 'The first clean hook goes straight to listener/judge with one writer call, and an unfilled bracket never does.');
  const reworded = await run([['Have you ever kept something in a drawer?'], ['Have you ever kept a letter you wrote in a drawer?']]);
  assert(reworded.hook === 'Have you ever kept a letter you wrote in a drawer?' && reworded.calls === 2, 'When every hook has a banned word, they are reworded once.');

  // Phase 5 keep_shut check: skip a hook candidate that leaks a story-specific scene item.
  let keepShutStudioCalls = 0;
  const keepShutHook = await engine.generateFinalHook({
    script: '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI stood near an electrical panel with my apprentice.\n\n[CONCLUSION]\nAsking early keeps everyone safe.\n\n[CTA]\nFollow along with my 7 Video Challenge.',
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 2, 3),
    userMessage: '',
    level: 2,
    video: 3,
    provisionalOpenLoop: true,
    callModel: listenerAndJudge(async () => {
      keepShutStudioCalls++;
      return JSON.stringify({
        notes: { keep_shut: ['electrical panel'] },
        candidates: [
          'The rule that almost hurt my apprentice started right in front of an electrical panel.',
          'Have you ever pretended to know an answer at work because asking felt like admitting you did not belong?'
        ]
      });
    })
  });
  assert(keepShutStudioCalls === 1 && keepShutHook === 'Have you ever pretended to know an answer at work because asking felt like admitting you did not belong?', 'Hook Studio must skip candidates that leak keep_shut details without an extra studio call.');

  // Phase 5 Open Loop quarantine check: writer never gets READ-ONLY CONCLUSION, and quarantined details trigger rewrite.
  const openLoopCalls = [];
  const cleanOpenLoop = await engine.generateFinalOpenLoop({
    script: '[HOOK]\nHave you ever pretended to know an answer at work because asking felt like admitting you did not belong?\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI was on a morning job with my apprentice. He stepped toward the breaker box without asking.\n\n[CONCLUSION]\nKenny later told me why he stayed silent.\n\n[CTA]\nFollow along because this is video 3 of 7 and next comes the test.',
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 2, 3),
    userMessage: '',
    level: 2,
    video: 3,
    callModel: async (system, user) => {
      openLoopCalls.push({ system, user });
      if (system === engine.OPEN_LOOP_ARCHITECT_SYSTEM) {
        return JSON.stringify({
          answer_kind: 'REFRAME',
          retention_question: 'Why did asking a safety question feel riskier than guessing?',
          conclusion_answer: 'Silence protects pride while putting the crew at risk.',
          meat_boundary: 'Stop before the near-miss.',
          known_before_payoff: 'My apprentice stood quietly at the breaker box instead of asking.',
          quarantined_details: ['Kenny']
        });
      }
      assert(!user.includes('READ-ONLY CONCLUSION:'), 'openLoopWriterMessage must not expose READ-ONLY CONCLUSION.');
      if (openLoopCalls.length === 2) {
        return JSON.stringify({ open_loop: 'My apprentice Kenny stood quietly by the breaker box on an ordinary Tuesday morning. Why did asking a simple question feel harder than guessing in front of the crew?' });
      }
      assert(user.includes('quarantined detail "Kenny"'), 'generateFinalOpenLoop must flag leaked quarantined details on retry.');
      return JSON.stringify({ open_loop: 'My new apprentice stood quietly by the breaker box on an ordinary Tuesday morning. Why did asking a simple question feel harder than guessing in front of the crew?' });
    }
  });
  assert(openLoopCalls.length === 3 && !cleanOpenLoop.includes('Kenny'), 'Open Loop writer must reject and rewrite leaked quarantined_details.');

  // Phase 5 dangling pronoun, Do-you-ever, and multi-sentence rejection checks.
  const danglingRejected = await engine.generateFinalHook({
    script: '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI kept folding a poem for my mom.\n\n[CONCLUSION]\nI waited too long.\n\n[CTA]\nFollow along with my 7 Video Challenge.',
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 1, 5),
    userMessage: '',
    level: 1,
    video: 5,
    provisionalOpenLoop: true,
    callModel: listenerAndJudge(async () => JSON.stringify({
      candidates: [
        'I told myself one more fix and then I would show her.',
        'Do you ever tell your mom you will read the poem next Sunday?',
        'She waited by the window. I kept my purse closed.',
        'I carried my mother\'s poem into her room every Sunday and still went home with it folded in my purse.'
      ]
    }))
  });
  assert(danglingRejected.startsWith('I carried my mother\'s poem'), 'Dangling "her", "Do you ever...", and choppy multi-sentence fragments must all be skipped.');

  // Phase 5 per-video hookKindsForVideo specialization check.
  for (let v = 1; v <= 7; v++) {
    const kinds = engine.hookKindsForVideo(v);
    assert(kinds.includes('ONE complete, connected sentence'), `Video ${v} hook kinds must enforce single connected sentence.`);
    if (v === 3 || v === 6) assert(kinds.includes('POSITION (two):'), `Video ${v} must emphasize POSITION challenges.`);
    if (v === 7) assert(kinds.includes('WILD CARD (one):'), 'Video 7 must include a full-circle wild card.');
  }

  // Phase 5 token savings & banned-word-only Open Loop fast-path check.
  const fastPathCalls = [];
  const fastPathLoop = await engine.generateFinalOpenLoop({
    script: '[HOOK]\nHave you ever kept your favorite poems hidden in a shoebox so coworkers would stop asking?\n\n[OPEN LOOP]\ny\n\n[MEAT]\nEvery morning I sat at the reception counter and tucked my notebook behind the paper trays.\n\n[CONCLUSION]\nI refused to call myself a writer.\n\n[CTA]\nFollow along because this is video 2 of 7.',
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 1, 2),
    userMessage: '',
    level: 1,
    video: 2,
    callModel: async (system, user) => {
      fastPathCalls.push({ system, user });
      if (system === engine.OPEN_LOOP_ARCHITECT_SYSTEM) {
        assert(!user.includes('VISIBLE SCRIPT STYLE PACKET:'), 'openLoopArchitectMessage must omit VISIBLE SCRIPT STYLE PACKET to save ~2k tokens.');
        return JSON.stringify({
          answer_kind: 'REFRAME',
          retention_question: 'Why did I refuse to let that hidden work count?',
          conclusion_answer: 'I kept it hidden so I would not risk being judged.',
          meat_boundary: 'Stop before the refusal.',
          known_before_payoff: 'I worked at a desk and hid my notebook in a drawer.',
          quarantined_details: ['called myself a writer']
        });
      }
      if (system === engine.OPEN_LOOP_WRITER_SYSTEM) {
        return JSON.stringify({ open_loop: 'I worked at a desk for ten years, and the one thing I actually liked stayed hidden in a drawer. Why did I refuse to let it count?' });
      }
      if (/fix single sentences/.test(system)) {
        return JSON.stringify({ replacements: { 1: 'I worked at a desk for ten years, and the one craft I actually liked stayed hidden in a drawer.' } });
      }
      throw new Error('Unexpected call in Open Loop banned-word fast-path: ' + system);
    }
  });
  assert(fastPathCalls.length === 3 && fastPathLoop.includes('the one craft I actually liked') && !fastPathLoop.includes('thing'), 'Banned-word-only Open Loop must route to 1 repairVoiceSentences call without triggering a second writer or mechanical call.');

  // Phase 5 DeepSeek-trap checks across all 14 videos.
  const dummyScript = '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI worked at a desk.\n\n[CONCLUSION]\nI waited.\n\n[CTA]\nFollow along because this is video 1 of 7.';
  for (const level of [1, 2]) {
    for (let video = 1; video <= 7; video++) {
      const sp = engine.buildSystemPrompt(engine.publishedPrompt().prompt, level, video);
      const msg = engine.hookStudioMessage({ script: dummyScript, systemPrompt: sp, userMessage: '', level, video });
      const head = msg.slice(0, msg.indexOf('BANNED TERMS:'));
      assert(!/\bsomething\b/i.test(head), `Level ${level} Video ${video} Hook Studio prompt leaks banned "something".`);
      assert(!/one stoplight|the scene is sensory|giving advice, not making videos/i.test(head), `Level ${level} Video ${video} Hook Studio tone leaks Meat sample directions.`);
    }
  }
  const writerPrompt = engine.openLoopWriterMessage({
    script: dummyScript,
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 1, 2),
    level: 1,
    video: 2
  }, {
    answerKind: 'REFRAME',
    retentionQuestion: 'Why did I keep hiding the work?',
    conclusionAnswer: 'SECRET_ANSWER_SHOULD_NOT_APPEAR',
    meatBoundary: 'Stop before the turn.',
    knownBeforePayoff: 'I kept my notebook in a drawer.',
    quarantinedDetails: []
  });
  assert(!writerPrompt.includes('CONCLUSION ANSWER') && !writerPrompt.includes('SECRET_ANSWER_SHOULD_NOT_APPEAR'), 'openLoopWriterMessage must omit CONCLUSION ANSWER.');

  // Reject dangling "If you..., I..." grammar split.
  const noDanglingIfI = await engine.generateFinalHook({
    script: '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI waited at work.\n\n[CONCLUSION]\nWaiting cost me.\n\n[CTA]\nFollow along with my 7 Video Challenge.',
    systemPrompt: engine.buildSystemPrompt(engine.publishedPrompt().prompt, 2, 2),
    userMessage: '',
    level: 2,
    video: 2,
    provisionalOpenLoop: true,
    callModel: listenerAndJudge(async () => JSON.stringify({
      candidates: [
        'If you keep sorting out real messes at work, I overlooked my own best strength the same way.',
        'Have you ever stayed hidden behind a sensible job while the talent people ask for gathers dust in a drawer?'
      ]
    }))
  });
  assert(noDanglingIfI.startsWith('Have you ever stayed hidden'), 'generateFinalHook must reject "If you..., I..." and pass the sharp recognition act.');
}
console.log('Phase 5 checks: the job in each section drives its hook, and the open loop is written from it.');

// Phase 8: intake paths (Easy-mode thin answers -> concrete MOMENT, older maps -> RAW STORY FACTS, member-corrected MOMENT).
{
  const gen = await import('../api/generate.js');
  assert(
    gen.EPISODE_ARCHITECT_SYSTEM.includes('THIN EASY ANSWERS & OLDER STORY MAPS') &&
      gen.EPISODE_ARCHITECT_SYSTEM.includes('MEMBER CORRECTIONS'),
    'Phase 8: planner system prompt must instruct turning thin Easy answers and raw map facts into one concrete MOMENT and honoring member corrections.'
  );
  const sampleSheet = [
    'CURATED EPISODE ARCHITECTURE:',
    'THE MOMENT: At dusk in a small corner hardware store, a customer stared at two off-white paint squares.',
    'THE TURN: The fluorescent light lied.'
  ].join('\n');
  assert(
    gen.extractBuildSheetMoment(sampleSheet) === 'At dusk in a small corner hardware store, a customer stared at two off-white paint squares.',
    'Phase 8: extractBuildSheetMoment must extract THE MOMENT cleanly.'
  );
  const v7Sheet = [
    'EXPECTED VERSUS ACTUAL: I expected quick mastery.',
    'MOMENT THAT SHOWS IT NOW: Yesterday morning I swept cedar curls off the workbench and checked two tenon joints.',
    'RESERVED RETURN: Staying with rough work beats waiting.'
  ].join('\n');
  assert(
    gen.extractBuildSheetMoment(v7Sheet) === 'Yesterday morning I swept cedar curls off the workbench and checked two tenon joints.',
    'Phase 8: extractBuildSheetMoment must extract Video 7 MOMENT THAT SHOWS IT NOW cleanly.'
  );
  const rawFactsBrief = gen.extractCurrentVideoBrief(
    'CURRENT VIDEO 4 JOURNEY DIRECTION (private planning context only):\nThe library Thursday reading.\n\nCURRENT VIDEO 4 RAW STORY FACTS (from earlier story map; treat these as the member\'s raw facts and build one concrete MOMENT from them):\nGoing to the library open mic every month.',
    4
  );
  assert(
    rawFactsBrief.includes('CURRENT VIDEO 4 RAW STORY FACTS') && rawFactsBrief.includes('Going to the library open mic every month.'),
    'Phase 8: extractCurrentVideoBrief must preserve RAW STORY FACTS from older maps.'
  );
}
console.log('Phase 8 checks: slim AI prompt intake, RAW STORY FACTS for older maps, and inspectable/editable MOMENT hold.');

// Phase 11 hardening: catch 5-word Hook copies, 6-word Open Loop copies, vague stand-ins in hooks, and "because" before "follow" in CTAs.
{
  const engine = await import('../api/_lib/prompt-engine.js');
  const promptText = engine.publishedPrompt().prompt;
  const badCta = engine.validateOutput(
    "[HOOK]\nWhy do we wait to start writing?\n\n[OPEN LOOP]\nMy sister asked a simple question at dinner and waiting left me stuck.\n\n[MEAT]\nI worked at an office counter while keeping my drafts locked in a drawer.\n\n[CONCLUSION]\nSilence kept my stories unseen.\n\n[CTA]\nIf you've ever kept your best passion hidden because naming it felt too much, follow along in video 2 of 7 in this 7 Video Challenge.",
    2,
    1,
    '',
    promptText
  ).issues;
  assert(
    badCta.some(i => i.includes('Place "because" after the follow request')),
    'validateOutput must reject CTAs that bury "because" before "follow".'
  );
  const twoBecauseCta = engine.validateOutput(
    "[HOOK]\nWhy do we wait to start writing?\n\n[OPEN LOOP]\nMy sister asked a simple question at dinner and waiting left me stuck.\n\n[MEAT]\nI worked at an office counter while keeping my drafts locked in a drawer.\n\n[CONCLUSION]\nSilence kept my stories unseen.\n\n[CTA]\nIf you kept your drafts hidden because naming them felt too heavy, follow along in this 7 Video Challenge because video 2 shows where that silence began.",
    1,
    1,
    '',
    promptText
  ).issues;
  assert(
    !twoBecauseCta.some(i => /because/i.test(i)),
    'validateOutput must allow one natural bridge "because" when "because" also follows the follow request.'
  );
  const threeBecauseCta = engine.validateOutput(
    "[HOOK]\nWhy do we wait to start writing?\n\n[OPEN LOOP]\nMy sister asked a simple question at dinner and waiting left me stuck.\n\n[MEAT]\nI worked at an office counter while keeping my drafts locked in a drawer.\n\n[CONCLUSION]\nSilence kept my stories unseen.\n\n[CTA]\nIf you kept drafts hidden because naming them felt heavy, follow along in this 7 Video Challenge because video 2 shows why, because that choice still shapes today.",
    1,
    1,
    '',
    promptText
  ).issues;
  assert(
    threeBecauseCta.some(i => /uses "because" 3 times/i.test(i)),
    'validateOutput must still reject CTAs that overuse "because" 3+ times.'
  );
  const sixWordOpenLoopCopy = engine.validateOutput(
    "[HOOK]\nWhy do we wait to start writing?\n\n[OPEN LOOP]\nI kept deleting them the second I heard my voice before hitting send.\n\n[MEAT]\nI recorded four takes and kept deleting them the second I heard my own voice at home.\n\n[CONCLUSION]\nPosting imperfectly starts the work.\n\n[CTA]\nIf you've ever kept quiet at your desk, follow along in this 7 Video Challenge because video 2 shows where that habit started.",
    2,
    1,
    '',
    promptText
  ).issues;
  assert(
    sixWordOpenLoopCopy.some(i => i.includes('OPEN LOOP repeats a long phrase from MEAT')),
    'validateOutput must flag 6-word Open Loop copies from MEAT.'
  );
  const cleanHook = await engine.generateFinalHook({
    script: '[HOOK]\nx\n\n[OPEN LOOP]\ny\n\n[MEAT]\nI always felt my thumb go straight to delete right away.\n\n[CONCLUSION]\nStarting imperfectly broke the cycle.\n\n[CTA]\nIf you wait to feel ready, follow along in this 7 Video Challenge because video 2 goes back to the kitchen.',
    systemPrompt: engine.buildSystemPrompt(promptText, 1, 2),
    userMessage: '',
    level: 1,
    video: 2,
    provisionalOpenLoop: true,
    callModel: async (system, user) => {
      if (system === engine.HOOK_LISTENER_SYSTEM) {
        const count = (String(user).match(/^\d+\. /gm) || []).length;
        return JSON.stringify({
          lines: Array.from({ length: count }, (_, i) => ({ number: i + 1, heard: 'clear hook', lost: false, accuses: false })),
          order: Array.from({ length: count }, (_, i) => i + 1)
        });
      }
      if (system === engine.HOOK_JUDGE_SYSTEM) {
        const lines = (String(user).match(/^\d+\. .+$/gm) || []);
        const pick = lines[0] ? lines[0].replace(/^\d+\.\s*"?|"?$/g, '') : '';
        return JSON.stringify({ pass: true, hook: pick, reason: 'clean' });
      }
      if (/reword social media hooks/i.test(system)) {
        return JSON.stringify({ candidates: [] });
      }
      return JSON.stringify({
        candidates: [
          'Have you ever kept your own quiet act hidden under a desk?',
          'Have you ever kept a written page folded in a bag for weeks?',
          'Have you ever felt my thumb go straight to delete right afterward?',
          'Why do we save our best writing in drawers while waiting to feel qualified?'
        ]
      });
    }
  });
  assert(
    cleanHook.startsWith('Why do we save our best writing'),
    'generateFinalHook must reject vague stand-ins and 5-word Meat copies, keeping only the plain clean hook.'
  );
  const voiceLeaks = [
    ["I'm not afraid of the camera. I'm afraid of the part of myself I like.", 'false-balance'],
    ['The camera was never the problem... hiding my writing has been.', 'false-balance'],
    ["You don't get good and then share. You share until it works.", 'false-balance'],
    ["It wasn't meant for a single soul.", 'single soul']
  ];
  for (const [badLine, label] of voiceLeaks) {
    const res = engine.validateOutput(
      `[HOOK]\nWhy do we wait to start writing?\n\n[OPEN LOOP]\nMy sister asked a simple question at dinner and waiting left me stuck.\n\n[MEAT]\nI worked at an office counter while keeping drafts locked in a drawer. ${badLine}\n\n[CONCLUSION]\nSilence kept my stories unseen.\n\n[CTA]\nIf you've ever kept your best work hidden away, follow along in video 2 of 7 of this 7 Video Challenge because the next video shows where that habit started.`,
      2,
      1,
      '',
      promptText
    );
    assert(res.issues.length > 0, `validateOutput missed ${label}: ${badLine}`);
  }
  const repeatedHookCta = engine.validateOutput(
    "[HOOK]\nHave you ever recorded a video of yourself talking and deleted it?\n\n[OPEN LOOP]\nI set my phone by the sugar jar trying to say my daughter's name.\n\n[MEAT]\nI stood in the kitchen last week trying to speak cleanly for my daughter.\n\n[CONCLUSION]\nSilence cost me more than stammering ever did.\n\n[CTA]\nIf you have ever recorded a video of yourself talking and paused too long, follow along in this 7 Video Challenge because the next video goes back to where it began.",
    1,
    1,
    '',
    promptText
  );
  assert(
    repeatedHookCta.issues.some(i => i.includes('CTA repeats a phrase from HOOK')),
    'validateOutput must flag 5-word Hook phrases repeated inside CTA.'
  );
  {
    const clarityOriginal = `[HOOK]
Have you ever erased a note three times before sharing it with anyone?

[OPEN LOOP]
I spent years keeping my honest drafts hidden inside a locked folder on my desktop because looking unfinished scared me more than staying invisible ever did. So why did posting one rough take change my mind?

[MEAT]
Last Tuesday morning I stood in my kitchen holding a warm mug while trying to record one honest paragraph for friends who keep asking how I started writing. My sister walked past the counter and asked why I kept deleting every draft after the first ten seconds, when she had already heard me tell that exact story over dinner three nights earlier. Hearing her put it that way finally cut through my excuses cleanly and made every fear of sounding rough feel small.

[CONCLUSION]
Standing there beside the stove made me realize hiding rough drafts cost more than stumbling on camera ever could.

[CTA]
If waiting until you feel fearless has kept your best stories locked away, follow along with this 7 Video Challenge because the next video shows where my habit of hiding first started.`;

    const clarityAccepted = `[HOOK]
Have you ever deleted a message three times before hitting send on a single honest thought?

[OPEN LOOP]
I kept my honest drafts locked inside a private folder on my laptop because looking unfinished scared me far more than staying unseen ever did. So why did publishing one rough take change how I saw my work?

[MEAT]
Last Tuesday morning I stood in my kitchen holding a warm mug while trying to record one honest paragraph for friends who keep asking how I started writing. My sister walked past the counter and asked why I kept deleting every take after ten seconds, when she had already heard me tell that exact story at dinner three nights earlier. Hearing her put it plainly cut right through my excuses and made sounding unfinished feel completely manageable.

[CONCLUSION]
Standing beside the stove made clear that hiding rough work cost me more than stumbling on camera ever could.

[CTA]
If waiting to feel fearless has kept your own work hidden away, follow along with this 7 Video Challenge because the next video traces where that quiet habit began.`;

    const acceptedResult = await polishWholeScriptForClarity({
      script: clarityOriginal,
      systemPrompt: promptText,
      userMessage: '',
      level: 1,
      video: 1,
      callModelFn: async () => clarityAccepted
    });
    assert(acceptedResult === clarityAccepted, 'polishWholeScriptForClarity must accept a clean validated script.');

    const bannedResult = await polishWholeScriptForClarity({
      script: clarityOriginal,
      systemPrompt: promptText,
      userMessage: '',
      level: 1,
      video: 1,
      callModelFn: async () => clarityAccepted.replace('a single honest thought', 'something simple')
    });
    assert(bannedResult === clarityOriginal, 'polishWholeScriptForClarity must fall back to original when a banned word appears.');

    const guttedResult = await polishWholeScriptForClarity({
      script: clarityOriginal,
      systemPrompt: promptText,
      userMessage: '',
      level: 1,
      video: 1,
      callModelFn: async () => clarityAccepted.replace(/Last Tuesday[\s\S]*?completely manageable\./, 'I stood in my kitchen trying to record.')
    });
    assert(guttedResult === clarityOriginal, 'polishWholeScriptForClarity must fall back to original when MEAT is gutted.');

    const emDashResult = await polishWholeScriptForClarity({
      script: clarityOriginal,
      systemPrompt: promptText,
      userMessage: '',
      level: 1,
      video: 1,
      callModelFn: async () => clarityAccepted.replace('cut right through', 'cut \u2014 right through')
    });
    assert(emDashResult === clarityOriginal, 'polishWholeScriptForClarity must fall back to original when an em dash appears.');

    const repSample = `[HOOK]\nSilence kept my notebook shut because decent work felt ordinary.\n\n[OPEN LOOP]\nMy locked drawer stayed shut while silent nights grew louder with basic decency holding me back.\n\n[MEAT]\nTuesday evening silence filled the room while I opened that locked drawer again, still calling every decent answer routine.\n\n[CONCLUSION]\nSilence always wins until you speak.\n\n[CTA]\nFollow along with this 7 Video Challenge because the next chapter starts outside.`;
    const reps = findInternalRepetitions(repSample);
    assert(reps.words.some(w => w.stem === 'silen' && w.count >= 3), 'findInternalRepetitions must group silence/silent into one stem family (count >= 3).');
    assert(reps.words.some(w => w.stem === 'decen' && w.count >= 3), 'findInternalRepetitions must group decent/decency into one stem family (count >= 3).');
    assert(reps.phrases.some(p => p.phrase === 'locked drawer' && p.count === 2), 'findInternalRepetitions must detect a 2-word repeated phrase.');
  }
}
console.log('Phase 11 hardening checks: 5-word Hook copy, 6-word Open Loop copy, vague stand-in rejection, CTA-echo guard, false-balance patterns, CTA "because" placement, and clarity-polish pass hold.');
