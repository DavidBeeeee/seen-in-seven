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
  tightenVideoOneMeat,
  tightenMeat,
  addWriterContract,
  nextPartLine,
  VIDEO_SEVEN_RETURN_ANCHORS,
  VIDEO_SEVEN_RETURN_HEADINGS,
  VIDEO_SEVEN_RETURN_SYSTEM,
  normalizeVideoSevenReturnPacket,
  videoSevenReturnPacketIssues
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
  for (const requirement of ['The six finished scripts are what the viewer has heard', 'four anchors', 'feel of the whole journey', 'A viewer who saw none of it should follow it', 'New Normal', 'one to three sentences in I, me, and my', 'video 7 of 7', 'go back to Video 1', 'Reciprocity']) {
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
    generationSource.includes('Build MEAT only from EARLIER SELF, FIRST SHIFT, FALL, and RETURN'),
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
    'THE MOMENT|THE TURN|WHAT A STRANGER NEEDS|DETAILS THAT CARRY IT|BEATS|RESERVED CONCLUSION|HELD BACK|VOICE SIGNALS',
  'The shared episode packet headings changed or multiplied.'
);
assert(
  VIDEO_SEVEN_RETURN_HEADINGS.join('|') ===
    'CONNECTED JOURNEY PROGRESSION|RESERVED RETURN|HONEST REMAINDER AND HORIZON|VOICE SIGNALS',
  'The dedicated Video 7 return packet changed or became a checklist.'
);
assert(
  VIDEO_SEVEN_RETURN_ANCHORS.join('|') === 'EARLIER SELF|FIRST SHIFT|FALL|RETURN',
  'The dedicated Video 7 evidence budget lost or multiplied a journey anchor.'
);
[
  'Videos 1 through 6 final scripts are the audience canon.',
  'one governing identity transformation',
  'private evidence budget',
  '18-35 words on each line',
  'EARLIER SELF selects its evidence from Videos 1-2 only',
  'FIRST SHIFT selects its evidence from Videos 3-4 only',
  'Every anchor is lived evidence',
  'Do not place omitted canon facts inside RESERVED RETURN',
  'RESERVED RETURN states only the one governing meaning',
  "speaker's I/me/my perspective",
  'one governing meaning created by the four anchors',
  'governing meaning returns as recognition shared between equals',
  'HONEST REMAINDER AND HORIZON names the unresolved flaw',
  'honest remainder at the end of MEAT',
  'relational horizon for CTA',
  'unfinished public test may add supporting tension',
  'Make the progression independently understandable to a cold viewer',
  'When the first and second epiphanies came from independent experiences, preserve that independence.',
  'earned professional difference visible without stating a positioning claim'
].forEach(requirement => {
  assert(VIDEO_SEVEN_RETURN_SYSTEM.includes(requirement), 'Video 7 synthesizer is missing: ' + requirement);
});
const validVideoSevenPacket = `CONNECTED JOURNEY PROGRESSION:
EARLIER SELF: The speaker learned that being useful invited more demands without greater value, so accepting money for easy-looking work felt morally suspicious and unsafe.
FIRST SHIFT: An expensive program delivered recycled information without support, forcing the speaker to question whether price represented depth and test a deliberately different approach.
FALL: Years of generous work without a direct invitation left the audience shrinking, until usefulness itself began to feel like evidence that the speaker could not survive.
RETURN: Recognizing hesitation as the repeated opponent now makes the speaker act before certainty, while preserving a human limit around the effort another person must choose.
RESERVED RETURN:
The completed journey reveals that implementation matters more than information and that earned proximity makes the speaker capable of guiding a person still trapped in hesitation. The gift is a clearer distinction between carrying confusion beside someone and pretending to carry the final choice for them.
HONEST REMAINDER AND HORIZON:
The speaker still hesitates before being visible, yet continuing publicly offers the viewer an honest relationship with a guide who remains inside the work.
VOICE SIGNALS:
Direct, conversational, blunt, and self-aware.`;
assert(
  videoSevenReturnPacketIssues(validVideoSevenPacket).length === 0,
  'A valid four-anchor Video 7 evidence packet was rejected.'
);
assert(
  videoSevenReturnPacketIssues(
    validVideoSevenPacket.replace(
      'The speaker learned that being useful invited more demands without greater value, so accepting money for easy-looking work felt morally suspicious and unsafe.',
      'The speaker learned that being useful invited more demands without greater value, so accepting money for easy-looking work felt morally suspicious and unsafe while every earlier job, manager, coworker, customer, schedule, paycheck, promise, argument, disappointment, abandoned project, and private fear also competed for equal space inside the final story.'
    )
  ).length === 0,
  'David, 2026-11-21: a long journey anchor must no longer fail Video 7; only the packet shape is checked.'
);
assert(
  videoSevenReturnPacketIssues(validVideoSevenPacket.replace(/^FALL:.*$/m, '')).some(issue =>
    /FALL must appear exactly once/.test(issue)
  ),
  'A Video 7 packet missing the Fall anchor passed validation.'
);
const looselyFormattedVideoSevenPacket = validVideoSevenPacket
  .replace('CONNECTED JOURNEY PROGRESSION:', '**CONNECTED JOURNEY PROGRESSION:**')
  .replace(
    'EARLIER SELF: The speaker learned that being useful invited more demands without greater value, so accepting money for easy-looking work felt morally suspicious and unsafe.',
    `**EARLIER SELF:**
The speaker learned that being useful invited more demands without greater value, so accepting money for easy-looking work felt morally suspicious and unsafe while every earlier job, manager, customer, disappointment, private fear, and abandoned plan competed for equal space in the final story.`
  );
const normalizedVideoSevenPacket = normalizeVideoSevenReturnPacket(looselyFormattedVideoSevenPacket);
assert(
  normalizedVideoSevenPacket &&
    videoSevenReturnPacketIssues(normalizedVideoSevenPacket).length === 0 &&
    normalizedVideoSevenPacket.includes('EARLIER SELF:') &&
    !normalizedVideoSevenPacket.includes('**EARLIER SELF:**'),
  'Harmless Video 7 packet formatting or excess private evidence still blocks generation.'
);
assert(
  normalizeVideoSevenReturnPacket(validVideoSevenPacket.replace(/^FALL:.*$/m, '')) === '',
  'Video 7 packet normalization fabricated a missing journey anchor.'
);
[
  'The current Journey Direction and current-video answers are authoritative.',
  'Do not return a checklist, montage, collection of examples, or several adjacent arguments.'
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
  engineSource.includes('The viewer hears this before the Meat. Make it independently intelligible') &&
    engineSource.includes('Never rely on an antecedent that appears only in private context or later Meat.'),
  'The dedicated Open Loop Studio still permits private-context shorthand.'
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
// Video 1 Meat is held to the blueprint's 110-140 words, and any failed edit keeps the script.
const longMeatScript = '[HOOK]\nA hook.\n\n[OPEN LOOP]\nA loop.\n\n[MEAT]\n' + 'word '.repeat(200).trim() + '\n\n[CONCLUSION]\nA landing.\n\n[CTA]\nFollow along.';
const editedMeat = await tightenVideoOneMeat(longMeatScript, async () => 'kept '.repeat(125).trim());
assert(
  editedMeat.includes('kept kept') && !editedMeat.includes('word word') &&
    ['A hook.', 'A loop.', 'A landing.', 'Follow along.'].every(part => editedMeat.includes(part)),
  'The Video 1 Meat edit must replace only the Meat.'
);
// A first cut that misses the range gets a second pass told the real number.
const editorCalls = [];
const secondPass = await tightenVideoOneMeat(longMeatScript, async (system, request) => {
  editorCalls.push(request);
  return 'kept '.repeat(editorCalls.length === 1 ? 165 : 130).trim();
});
assert(
  editorCalls.length === 2 && editorCalls[1].includes('The MEAT is 165 words') &&
    (secondPass.match(/kept/g) || []).length === 130,
  'A Video 1 Meat edit that misses the range must get a second pass with the real word count.'
);
// A cut that improves but never reaches the range is still better than the original.
const partialCut = await tightenVideoOneMeat(longMeatScript, async () => 'kept '.repeat(165).trim());
assert((partialCut.match(/kept/g) || []).length === 165, 'A partial Video 1 Meat cut must be kept.');
for (const badEdit of [async () => 'kept '.repeat(40).trim(), async () => 'kept '.repeat(205).trim(), async () => '[CTA] rewritten', async () => { throw new Error('model down'); }]) {
  assert(await tightenVideoOneMeat(longMeatScript, badEdit) === longMeatScript, 'A failed Video 1 Meat edit must keep the finished script.');
}
const fittingMeatScript = '[HOOK]\nA hook.\n\n[MEAT]\n' + 'word '.repeat(130).trim();
assert(await tightenVideoOneMeat(fittingMeatScript, async () => { throw new Error('must not be called'); }) === fittingMeatScript, 'A Meat already in range must not be edited.');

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
// The later deleting passes must not undo it.
for (const video of [1, 3]) {
  let trimSystem = '';
  await tightenMeat('[HOOK]\nA hook.\n\n[MEAT]\n' + 'word '.repeat(400).trim(), video, async system => { trimSystem = system; return 'kept '.repeat(130).trim(); });
  assert(trimSystem.includes('Never delete or blur the sentence that tells a stranger the situation'), 'The Video ' + video + ' Meat trim must keep the setup sentence.');
}
assert(addWriterContract('X', 3).includes('Near the start of the MEAT, tell a stranger the situation'), 'The writer must set up the situation near the start of the Meat.');

// A thin idea cannot be padded to fill a video: Videos 2-6 are held to the blueprint's range.
const storyScript = '[HOOK]\nA hook.\n\n[OPEN LOOP]\nA loop.\n\n[MEAT]\n' + 'word '.repeat(330).trim() + '\n\n[CONCLUSION]\nA landing.\n\n[CTA]\nFollow along.';
const storyEdited = await tightenMeat(storyScript, 2, async () => 'kept '.repeat(280).trim());
assert((storyEdited.match(/kept/g) || []).length === 280, 'Video 2 must be held to its whole-script range.');
const storyFitting = '[HOOK]\nA hook.\n\n[MEAT]\n' + 'word '.repeat(250).trim();
assert(await tightenMeat(storyFitting, 5, async () => { throw new Error('must not be called'); }) === storyFitting, 'A Meat inside the range must not be edited.');
assert(generationSource.includes('const deliveredContent = finalContent;') && !generationSource.includes("measureStage(timings, 'meat-edit'"), 'David, 2026-11-16: no length trim runs for now.');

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
  // The writer is told what to do: one story, connected Meat, a lead-in to the Conclusion, the video's tone.
  for (const part of ['ONE STORY', 'CONNECTED MEAT', 'CONCLUSION LEAD-IN', 'TONE', 'MODEL OF FORM']) {
    assert(gen.SCRIPT_FORM_CONTRACT.includes(part), 'The writer\'s form contract lost: ' + part);
  }
  assert(engine.validateOutput('[HOOK]\nA hook for you.\n\n[OPEN LOOP]\nWhy did it happen that way for me then?\n\n' + gen.SCRIPT_FORM_CONTRACT.slice(gen.SCRIPT_FORM_CONTRACT.indexOf('[MEAT]')) + '\n\n[CTA]\nIf you know that feeling, follow my 7 Video Challenge because the next part is where it broke.', 2, 1, '', engine.publishedPrompt().prompt).issues.filter(i => /banned|false-balance/i.test(i)).length === 0, 'The model of form must itself obey the banned list.');
  // The next part is context. The blueprint decides what a CTA reveals.
  const next = gen.nextPartLine('NEXT PART OF THE SERIES (private; it is not part of this chapter, so never plan, tell, or hint at it here): The day it ended.');
  assert(next.includes('The active video blueprint decides what this CTA may reveal') && !next.includes('give that coming event in plain words'), 'The next-part line must not tell the CTA to announce the event.');
  // Hooks speak to the viewer and carry no story details.
  assert(engine.HOOK_STUDIO_SYSTEM.includes('speaks straight to the viewer') && engine.HOOK_STUDIO_SYSTEM.includes('Use no names, dates, places, objects, quotations, or events from the script') && engine.HOOK_STUDIO_SYSTEM.includes('this is going to feel uncomfortably familiar'), 'The hook step must use the 2026 direct-to-viewer patterns.');
  assert(engine.HOOK_JUDGE_SYSTEM.includes('Fail a Hook that depends on a story detail'), 'The hook judge must reject story-detail hooks.');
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
