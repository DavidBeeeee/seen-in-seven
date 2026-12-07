import {
  activeVideoSection,
  buildSystemPrompt,
  composeSections,
  finalizeScriptOpenLoop,
  finalizeScriptHook,
  generateFinalOpenLoop,
  generateFinalHook,
  extractTaggedSection,
  parseSections,
  publishedPrompt,
  repairVoiceSentences,
  reviewAndRepairScript,
  reviewAndRepairSection,
  stripSectionLabels,
  validateOutput
} from './_lib/prompt-engine.js';
import {
  authenticatedUser,
  consumeQuota,
  ensureGuest,
  json
} from './_lib/security.js';

export const config = { maxDuration: 180 };

async function measureStage(timings, name, work) {
  const started = Date.now();
  try {
    return await work();
  } finally {
    timings.push({ stage:name, durationMs:Date.now() - started });
  }
}

function logGenerationTiming(input, timings, started, status) {
  console.info('[SeenInSeven timing]', JSON.stringify({
    mode:input.mode,
    level:input.level,
    video:input.video,
    status,
    totalMs:Date.now() - started,
    stages:timings
  }));
}

const MODES = new Set(['mission', 'script', 'section', 'full-regeneration']);
const SECTIONS = new Set(['HOOK', 'OPEN LOOP', 'MEAT', 'CONCLUSION', 'CTA']);
const MEAT_COMPOSITION_CONTRACT = 'Turn the BEATS into sentence-to-sentence movement inside MEAT rather than listing them as adjacent declarations. A shared topic or correct chronology does not create Hook-and-Eye flow: each sentence must arise from the sentence immediately before it through cause, consequence, time, escalation, contradiction, or changed action. Vary sentence length naturally, and never bolt on connectors merely to imitate continuity. This contract applies only to MEAT and must not pull the HOOK or OPEN LOOP into the same prose rhythm.';
// Phase 4, 2026-11-21: the planner builds the story as a short sheet instead of writing it
// as prose, so the writer has something to build from rather than something to retype.
export const EPISODE_ARCHITECT_HEADINGS = [
  'THE MOMENT',
  'THE TURN',
  'WHAT A STRANGER NEEDS',
  'DETAILS THAT CARRY IT',
  'CALLBACK',
  'BEATS',
  'RESERVED CONCLUSION',
  'HELD BACK',
  'VOICE SIGNALS'
];
export const VIDEO_SEVEN_RETURN_HEADINGS = [
  'EXPECTED VERSUS ACTUAL',
  'MOMENT THAT SHOWS IT NOW',
  'RESERVED RETURN',
  'HONEST REMAINDER AND HORIZON',
  'VOICE SIGNALS'
];

export const EPISODE_ARCHITECT_SYSTEM = `You are the story builder for SeenInSeven. You do not write the script. You build the one story this video tells, as a short build sheet that a writer turns into spoken words.

The current Journey Direction and current-video answers are authoritative. Earlier scripts preserve continuity only, and this chapter's story comes from this chapter's material, never from an older or more dramatic story told earlier. Do not return a checklist, montage, collection of examples, or several adjacent arguments. Build one moment.

Return exactly these nine headings, in this order, with plain text beneath each:
THE MOMENT:
THE TURN:
WHAT A STRANGER NEEDS:
DETAILS THAT CARRY IT:
CALLBACK:
BEATS:
RESERVED CONCLUSION:
HELD BACK:
VOICE SIGNALS:

HOW TO BUILD IT:
- THE MOMENT is the one scene this video lives in: where the speaker was, when, who else was there, and what was said out loud. Two or three sentences. Whatever led up to it shrinks to the one clause of setup a stranger needs.
- The events in this video's answers happened the way the member told them: who was there, where it happened, and what was done. Build the scene around those events, adding the details a storyteller would, and never put a different event, place, or person in their place. Everyone keeps the role the member's material and earlier scripts give them.
- Give this video its own distinct setting, time, and specific detail. Read SERIES SPINE to see what places and objects earlier chapters already used, and never reuse an earlier room, desk, or device unless this video's own answers place the story there.
- THIN EASY ANSWERS & OLDER STORY MAPS: When a member gives a short Easy-mode answer or RAW STORY FACTS from an older map, treat those words as raw material (never copy summary prose verbatim) and build one concrete, specific THE MOMENT (place, person, what was said out loud, small physical detail) that the member can read and correct if anything is inaccurate.
- MEMBER CORRECTIONS: If MEMBER-CORRECTED SCENE MOMENT is supplied, treat those corrected scene facts as authoritative for THE MOMENT.
- THE TURN is what changes inside that moment, in one sentence.
- WHAT A STRANGER NEEDS lists only the people, places, objects, groups, and earlier events that THE MOMENT and BEATS use, one per line, each with the few words that introduce it the first time it is spoken, such as "my neighbor, who drives the school bus" or "the book club I started at work." The viewer has seen no other video and none of these notes, so whatever the script mentions is introduced here. Background the moment does not use stays off the list, however true or good it is, and background the moment does need gets one clause. A relative named with "my" introduces itself. The speaker is never on the list, since the viewer is looking at them, so the script never has them say their own name. Keep every name, role, and relationship exactly as the member's material and earlier scripts give them.
- DETAILS THAT CARRY IT names two to four concrete details, each with the reason the turn needs it. Choose the ones a listener will picture and remember. Let every other good detail go, since in a short video a detail that does not serve the turn makes the story harder to follow.
- CALLBACK names one concrete detail, object, person, or recurring series question carried forward from SERIES SPINE (or, on Video 1, the single connecting question this seven-video series carries) so the seven chapters belong to one lived journey without recapping. Leave it brief ("None needed" only if there is no natural fit).
- BEATS lists four to six beats in the order the MEAT tells them, one line each, saying what happens and what it does for the viewer. Open with the situation a stranger needs in plain words: the first beat says what the speaker was doing and the person, place, or project the story is about. Every beat happens inside THE MOMENT or grows out of it. What came before is the one clause of setup in the first beat, and what this video's answers say came after it, such as months of going back, is told in a beat or two at the end. Follow the active video blueprint's order for this chapter.
- Keep physical locations and chronology logically sound: never place the speaker standing on a job site they lost the bid on; if later beats move to the next morning or weeks later, RESERVED CONCLUSION stays in that later moment instead of flashing back to holding a prop from the earlier scene; and when bridging two separate times (such as months later), include a brief honest transition rather than teleporting between scenes.
- RESERVED CONCLUSION states the one meaning this chapter's Conclusion delivers. It belongs to the Conclusion alone.
- HELD BACK names what this video leaves for its Conclusion and for later videos, from the blueprint's WHAT BELONGS TO LATER VIDEOS.
- VOICE SIGNALS keeps the speaker's own vocabulary, rhythm, humor, roughness, and emotionally charged phrasing, including what is uncomfortable.
- When the notes are thin, build the scene yourself: the place, the other person, the words said out loud, and the small physical details, the way a storyteller who knows this person would, stated as plain facts. The speaker corrects them later. Credentials, numbers, results, and audience praise come only from the notes.
- When several moments are available, choose the one that carries this chapter's turn and let the others go.
- When a CURRENT FULL SCRIPT FOR SECTION CONTINUITY is supplied, keep its moment and facts unless the feedback asks for a different story.
- Write the sheet only, with no hook, open loop, script, or prose paragraphs.`;

export const VIDEO_SEVEN_RETURN_SYSTEM = `You are the private Video 7 journey synthesizer for SeenInSeven.

This is not script writing. Video 7 is not a recap of the first six scripts: bring the speaker's journey home through what they expected versus what actually happened, built at the slowest pace of the seven videos before another model writes the five visible sections.

Return exactly these five headings in this order, with plain prose beneath each (no bullets or word budgets):
EXPECTED VERSUS ACTUAL:
MOMENT THAT SHOWS IT NOW:
RESERVED RETURN:
HONEST REMAINDER AND HORIZON:
VOICE SIGNALS:

SOURCE OWNERSHIP:
- Videos 1 through 6 final scripts and SERIES SPINE are the audience canon. They control what the viewer has heard and which one or two details a returning viewer will recognize.
- If a final script is unavailable, that chapter's saved answer block is fallback evidence only.
- The current Journey Direction describes the desired destination, differentiation, or unresolved flaw. It is not a new scene, thesis, or seventh conflict.
- The current Video 7 answers supply present-day evidence, what surprised the speaker, the honest unfinished element, and the direction that continues.
- Onboarding may clarify identity, audience, or voice, but it cannot introduce an unheard life chapter, professional argument, offer, or result.

RETURN REQUIREMENTS:
- EXPECTED VERSUS ACTUAL states in plain lived contrast what the speaker expected when this challenge or path began versus what actually happened to them, carrying the emotional weight of the whole journey through one or two natural callbacks from SERIES SPINE rather than recapping Videos 1 to 6 in order. Never list earlier venues, brands, or chapters in a row; name at most one or two recurring concrete objects or moments.
- Keep every heading tight (2 to 4 plain sentences per heading, never a long essay) and avoid vague filler nouns (thing, something, someone, somebody, everyone, everything, nothing, for years, version).
- MOMENT THAT SHOWS IT NOW grounds "I used to / Now I" in one specific, observable present-day behavior or quiet scene joined to Video 6 and current Video 7 answers. For Level 2, let the earned professional difference show through action without stating a positioning claim, superiority claim, service pitch, or offer.
- Make the whole piece independently clear to a cold stranger who saw none of Videos 1 to 6 while rewarding returning viewers with concrete recognition. Never announce video numbers, walk sequentially through chapters, or write a list of lessons.
- A cold stranger has never seen Videos 1 through 6, so EVERY callback person or object in Video 7 must carry a brief plain-word intro ("my coworker Dana" rather than bare "Dana", "a shoebox of poems" rather than bare "the shoebox", and "the poem I wrote for my mom" rather than ambiguous "my mom's poem").
- Preserve exact fact ownership on every callback: never reassign another person's action or near-miss to the speaker (if an apprentice's hand was an inch from a live wire, keep it the apprentice's hand, never "my own hand").
- Every theme, person, or callback that RESERVED RETURN lands on must already appear in EXPECTED VERSUS ACTUAL or MOMENT THAT SHOWS IT NOW; never drop an unintroduced earlier-video theme or person into the Conclusion.
- When the first and second epiphanies came from independent experiences, preserve that independence rather than inventing false causality.
- RESERVED RETURN states only the one homecoming meaning in I/me/my perspective that answers the Open Loop in one to three plain sentences. Do not recap chapters, diagnose the viewer, claim superiority, or turn the return into an offer or promise to teach, guide, coach, or rescue the viewer.
- HONEST REMAINDER AND HORIZON names the unresolved flaw, fear, or habit that keeps the speaker human (placed at the end of MEAT), followed by the continuing relational direction whose final line feels like a door opening (reserved for CTA). Recognition and continued human connection must be the reason to stay, never an offer or artificial urgency.
- Telling the story across seven videos may help the speaker notice or articulate the journey; do not claim that filming seven videos created years of transformation.
- VOICE SIGNALS preserves the speaker's actual vocabulary, rhythm, humor, force, roughness, and emotionally charged phrasing without copying full sentences from earlier scripts.
- Do not write a Hook, Open Loop, Meat, Conclusion, CTA, complete script, episode recap, market manifesto, positioning argument, or sales pitch.`;

// Phase 2, 2026-11-21: the active video blueprint is the only description of each chapter.
// Each line here names the chapter's dramatic engine and the planning technique learned for it.
export const EPISODE_STAGE_SCHEMAS = {
  1: `STAGE 1, DECLARATION: plan a present-tense direct-to-camera confession, never a fictional scene or flashback. For Video 1, THE MOMENT is simply the speaker hitting record right now and talking straight to the camera; do not invent room props, background appliances, empty chairs, desks, books, or literal voice-memo recordings, and never build the Conclusion or CTA around an invented room prop. The first beat of MEAT picks up seamlessly from the final words of the Opening Declaration, so the viewer hears one person still talking right now. Use the speaker's actual subject and blocker from ONBOARDING DATA (including background context when supplied) instead of vague placeholders ("a complicated concept," "years of knowledge," "every explanation"), and never turn a personal commitment reason into a job title or profession. Keep HOOK, OPEN LOOP, MEAT, and CONCLUSION on distinct moves rather than repeating the same silence thought across four sections.`,
  2: `STAGE 2, ORDINARY WORLD AND REFUSAL: plan one ordinary identity bind. The routine, the private thread that survived inside it, and one moment the speaker kept it contained, told from who they were then.`,
  3: `STAGE 3, FIRST EPIPHANY: plan one belief collision. Open on the situation in plain words. Show the old belief only through what the speaker did or expected, never by naming it as an assumption or something they thought, then one moment it cannot explain. The BEATS end with both truths in conflict, and the answer stays in RESERVED CONCLUSION.`,
  4: `STAGE 4, ROAD OF TRIALS: plan one recoverable trial. One changed action, one moment the old way pulled hard, the choice made before proof, stopping before the result the Conclusion reveals.`,
  5: `STAGE 5, FALL OR ORDEAL: plan one causal descent. What was real enough to lose, the speaker's own choice, the collapse moment given the most room, and the way back that failed. Own only the specific choice, delay, or blind spot that was actually the speaker's; never blame the speaker for an illness, death, or outside loss they did not cause. The lowest-point belief stays in RESERVED CONCLUSION.`,
  6: `STAGE 6, SECOND EPIPHANY OR ELIXIR: plan one evidence-to-truth thread. Open on the situation in plain words. Show the belief in play, one aftermath moment it cannot explain with who was there, and one visible change. The BEATS end with the contradiction open, and the truth stays in RESERVED CONCLUSION.`,
  7: `STAGE 7, RETURN: plan the return from the six final scripts, as the Video 7 blueprint describes.`
};

// David, 2026-11-16: every video is built differently, and the blueprint section says how.
// The planner used to work from a one-paragraph summary and never saw that section, so each
// video's own construction was flattened. It now reads the section itself.
export function videoBlueprintSection(level, video, blueprintSource = '') {
  let source = String(blueprintSource || '');
  if (!source) {
    try { source = publishedPrompt().prompt; } catch (error) { source = ''; }
  }
  return extractTaggedSection(source, 'l' + (Number(level) === 2 ? 2 : 1) + '_v' + Number(video) + '_rules') || '';
}

export function episodeArchitectSystem(video, level = 0, blueprintSource = '') {
  const schema = EPISODE_STAGE_SCHEMAS[Number(video)];
  if (!schema) throw new Error('The episode stage is not configured.');
  const section = level ? videoBlueprintSection(level, video, blueprintSource) : '';
  return EPISODE_ARCHITECT_SYSTEM + '\n\nACTIVE STAGE SCHEMA:\n' + schema + (section
    ? '\n\nACTIVE VIDEO BLUEPRINT (the design of this chapter; the line above names only its dramatic engine). Plan from its structural beats, its answer routing, and what it reserves for the Conclusion. Its rules about the Hook and Open Loop are for later stages:\n' + section
    : '');
}

export function episodeContinuityVideos(video) {
  const number = Number(video);
  if (number <= 1) return [];
  if (number === 2) return [1];
  if (number === 3) return [1, 2];
  if (number === 4) return [2, 3];
  if (number === 5) return [2, 3, 4];
  if (number === 6) return [3, 4, 5];
  return [1, 2, 3, 4, 5, 6];
}

const MISSION_SYSTEM_PROMPT = `You are writing a first-person mission statement for someone who just committed to completing a 7-video content challenge. This statement will live on their dashboard and should feel like their own words, not an outside analysis.

Write 3 grounded sentences, 65 to 90 words total.

Requirements:
1. Use first person: I, my, me.
2. Mention the real thing they are done carrying or moving beyond.
3. Mention what they are moving toward.
4. Include why being seen matters to them or to the people they want to reach.
5. End with a simple commitment to finish the 7 videos.

Tone: warm, direct, grounded, human. No corporate language. No buzzwords. No exclamation points. No diagnosis. No second-person analysis. No em dashes. No phrases like "embark on," "journey," or "unlock your potential." Return only the mission statement.`;

function boundedString(value, name, maximum, required = false) {
  if (value == null || value === '') {
    if (required) throw new Error(name + ' is required.');
    return '';
  }
  if (typeof value !== 'string') throw new Error(name + ' must be text.');
  const clean = value.trim();
  if (required && !clean) throw new Error(name + ' is required.');
  if (clean.length > maximum) throw new Error(name + ' is too long.');
  return clean;
}

function validateRequest(body) {
  const input = body && typeof body === 'object' ? body : {};
  const mode = String(input.mode || '');
  if (!MODES.has(mode)) throw new Error('Unknown generation mode.');
  if ('systemMsg' in input || 'systemPrompt' in input) throw new Error('Custom system prompts are not accepted.');

  const userContext = boundedString(input.userContext, 'Story context', 90000, true);
  if (mode === 'mission') return { mode, userContext };

  const video = Number(input.videoNumber);
  const level = Number(input.level);
  if (!Number.isInteger(video) || video < 1 || video > 7) throw new Error('Video number must be between 1 and 7.');
  if (level !== 1 && level !== 2) throw new Error('Level must be 1 or 2.');

  const result = { mode, userContext, video, level };
  if (mode === 'section') {
    result.section = String(input.sectionKey || '').toUpperCase().replace(/_/g, ' ');
    if (!SECTIONS.has(result.section)) throw new Error('Unknown script section.');
    result.existingScript = boundedString(input.existingScript, 'Current script', 16000, true);
    result.feedback = boundedString(input.feedback, 'Regeneration feedback', 3000, true);
  } else if (mode === 'full-regeneration') {
    result.feedback = boundedString(input.feedback, 'Regeneration feedback', 3000, true);
  }
  return result;
}

export async function callModel(system, user, temperature = 0.8, maxTokens = 1200) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('Script generation is not configured.');
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 40000);
    try {
      const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + apiKey
        },
        body: JSON.stringify({
          model: 'deepseek-v4-pro',
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user }
          ],
          max_tokens: maxTokens,
          thinking: { type: 'disabled' },
          temperature
        }),
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error && data.error.message ? data.error.message : 'The script service did not respond normally.');
      }
      const choice = data.choices && data.choices[0];
      const content = choice && choice.message && choice.message.content;
      if (!content || !String(content).trim()) {
        console.warn('[SeenInSeven model empty]', JSON.stringify({
          attempt: attempt + 1,
          responseId: data.id || null,
          finishReason: choice && choice.finish_reason || null,
          choiceCount: Array.isArray(data.choices) ? data.choices.length : 0,
          promptTokens: data.usage && data.usage.prompt_tokens || null,
          completionTokens: data.usage && data.usage.completion_tokens || null
        }));
        if (attempt === 0) continue;
        throw new Error('The AI returned an empty response.');
      }
      return String(content).trim();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('The request took too long. Please try again.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error('The AI returned an empty response.');
}

function extractFinalScript(userContext, video) {
  const source = String(userContext || '');
  const marker = new RegExp('VIDEO ' + Number(video) + ' FINAL SCRIPT(?: \\([^\\n]*\\))?:');
  const match = marker.exec(source);
  if (!match) return '';
  const contentStart = match.index + match[0].length;
  const remainder = source.slice(contentStart);
  const nextMarker = remainder.search(/\n(?:VIDEO \d+ FINAL SCRIPT(?: \([^\n]*\))?:|VIDEO \d+ PROMPTS:|VIDEO \d+ JOURNAL ENTRY \(easy mode\):|CURRENT VIDEO \d+ JOURNEY DIRECTION \(private planning context only\):|CURRENT VIDEO \d+ PROMPTS:|CURRENT VIDEO \d+ JOURNAL ENTRY \(easy mode; use this to infer all story beats\):|CURRENT VIDEO \d+ RAW STORY FACTS \(from earlier story map;[^)\n]*\):|CURRENT FULL SCRIPT \(for context only; write a fresh complete script\):)/);
  return remainder.slice(0, nextMarker === -1 ? undefined : nextMarker).trim();
}

function extractCurrentPromptBlock(userContext, video) {
  const source = String(userContext || '');
  const number = Number(video);
  const markers = [
    'VIDEO ' + number + ' PREFILLED PROMPTS (user may have edited these):',
    'CURRENT VIDEO ' + number + ' PROMPTS:',
    'CURRENT VIDEO ' + number + ' JOURNAL ENTRY (easy mode; use this to infer all story beats):',
    'CURRENT VIDEO ' + number + ' RAW STORY FACTS (from earlier story map; treat these as the member\'s raw facts and build one concrete MOMENT from them):'
  ];
  const start = Math.max(...markers.map(marker => source.lastIndexOf(marker)));
  if (start === -1) return source;
  const remainder = source.slice(start);
  const end = remainder.search(/\nCURRENT FULL SCRIPT \(for context only; write a fresh complete script\):/);
  return remainder.slice(0, end === -1 ? undefined : end).trim();
}

export function extractCurrentVideoBrief(userContext, video) {
  const source = String(userContext || '');
  const number = Number(video);
  const directionMarker = 'CURRENT VIDEO ' + number + ' JOURNEY DIRECTION (private planning context only):';
  const directionStart = source.lastIndexOf(directionMarker);
  if (directionStart === -1) return extractCurrentPromptBlock(source, number);
  const remainder = source.slice(directionStart);
  const end = remainder.search(/\nCURRENT FULL SCRIPT \(for context only; write a fresh complete script\):/);
  return remainder.slice(0, end === -1 ? undefined : end).trim();
}

export function extractCurrentJourneyDirection(userContext, video) {
  const source = String(userContext || '');
  const number = Number(video);
  const marker = 'CURRENT VIDEO ' + number + ' JOURNEY DIRECTION (private planning context only):';
  const start = source.lastIndexOf(marker);
  if (start === -1) return '';
  const remainder = source.slice(start + marker.length).trimStart();
  const instructionEnds = [
    remainder.indexOf('\nUse this as the intended subject and place in the seven-part journey.'),
    remainder.indexOf('\nUse this to clarify the desired return destination, differentiation, unfinished flaw, or horizon.')
  ].filter(index => index >= 0);
  const promptEnd = remainder.search(new RegExp(
    '\\n(?:CURRENT VIDEO ' + number + ' (?:PROMPTS:|JOURNAL ENTRY \\(easy mode; use this to infer all story beats\\):|RAW STORY FACTS \\(from earlier story map;[^\\n]*\\):)|VIDEO ' + number + ' PREFILLED PROMPTS)'
  ));
  const ends = [...instructionEnds, promptEnd].filter(index => index >= 0);
  const end = ends.length ? Math.min(...ends) : remainder.length;
  return remainder.slice(0, end).trim();
}

// Every pass that writes or cuts the Meat gets this rule. Without it, an editor deleting
// for length or for the Epiphany rule can delete the one sentence that sets the scene.
const COLD_VIEWER_RULE = `COLD VIEWER RULE (private, never mention it):
The viewer has never seen the story map, the planning notes, or any other video. Everything they know comes from the words they hear in this script.
- Near the start of the MEAT, tell a stranger the situation in plain words: what the speaker was doing, and the project, person, place, or event the story is about, as in "I started writing a book." Do this before anything depends on it, including in the OPEN LOOP.
- Never rely on anything the viewer has not heard. "Those same ideas," "that gap," "that first video," "the manuscript," and "the event" only work after the script has introduced them in spoken words.
- Read the finished script as a stranger. If a sentence only makes sense to someone who has read the private material, fix it.`;

const EPIPHANY_5E_CONTRACT = `5E EPIPHANY CONTRACT (private, never mention it):
An Epiphany is a paradigm-shifting realization that reframes a universal experience and hands the viewer a new intellectual tool. It is not a tip, and it is not only a story about the speaker's own project. These are outcomes to check, not extra spoken beats:
- DISCOVERY ARC: the MEAT walks through one moment or pattern the viewer can picture, so they reach the contradiction before anyone explains it.
- COGNITIVE REFRAME: the CONCLUSION snaps one new lens into place. It lands as inevitable, not as an argument.
- AHA TRANSFER: after the CONCLUSION, the viewer can use this lens on something in their own life. Say the reframe as a truth about how this works, earned by the story, not only as a fact about what happened to the speaker.
- COST REVELATION: the one human consequence shows what the old lens costs anyone still looking through it.
- SIMPLICITY SIGNAL: the reframe is one short sentence someone would screenshot, and it feels obvious once heard.
- AUTHORITY ANCHOR: never claim authority. The viewer should think, "what else does this person see that I don't?"`;

// David, 2026-11-16: the draft writer was reading about 11,500 words to write 300, including
// the full rules for the Hook and Open Loop, which separate stages write afterward and replace.
// It now gets everything except those two blocks, and ends on the rule it broke most.
export function draftWriterSystem(systemPrompt, { placeholders = true } = {}) {
  const trimmed = String(systemPrompt || '')
    .replace(/<open_loop_rule>[\s\S]*?<\/open_loop_rule>\s*/, '')
    .replace(/<hook_rule>[\s\S]*?<\/hook_rule>\s*/, '');
  return trimmed + '\n\nBEFORE YOU FINISH: ' + (placeholders ? 'write a short placeholder for [HOOK] and [OPEN LOOP], since later stages write the real ones. Then ' : '') + 'read your MEAT, CONCLUSION, and CTA once against the banned_script_terms list and replace each listed word with the specific person, action, or detail it was standing in for.';
}

// Phase 4, 2026-11-21: Videos 3 and 6 are built in two steps, restoring the November 7 fix that
// was removed on November 14. The Meat writer never sees the realization, so it cannot leak it;
// the Conclusion and CTA are then written from the finished Meat.
const TWO_STEP_VIDEOS = new Set([3, 6]);
const SHEET_HEADING = /\n(?:THE MOMENT|THE TURN|WHAT A STRANGER NEEDS|DETAILS THAT CARRY IT|CALLBACK|BEATS|RESERVED CONCLUSION|HELD BACK|VOICE SIGNALS):/;

export function sheetPart(context, heading) {
  const source = String(context || '');
  const start = source.indexOf('\n' + heading + ':');
  if (start === -1) return '';
  const rest = source.slice(start + heading.length + 2);
  const end = rest.search(new RegExp(SHEET_HEADING.source + '|\\n\\n(?:The story has already been built|FINAL WRITING CONTRACT|MEAT COMPOSITION CONTRACT|HOW THIS SCRIPT IS WRITTEN)'));
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

export function withholdRealization(context) {
  let source = String(context || '');
  for (const heading of ['THE TURN', 'RESERVED CONCLUSION', 'HELD BACK']) {
    const body = sheetPart(source, heading);
    if (body) source = source.replace('\n' + heading + ':\n' + body, '\n' + heading + ':\n(withheld from this draft)').replace('\n' + heading + ': ' + body, '\n' + heading + ': (withheld from this draft)');
  }
  source = withoutMemberDirection(source);
  return source + '\n\nTWO-STEP EPIPHANY: You have not been told what this video realizes, and you must not invent it. Write the MEAT so the viewer reaches the contradiction and it stays visible and unresolved at its end, without saying what it means or what the speaker came to understand. Write a one-line placeholder for [CONCLUSION] and [CTA]; they are written next, from your finished MEAT.';
}

// Phase 4, second pass: both CTA writers are told the two CTA rules that failed whole videos:
// the place in the series is this video's number (they kept naming the next one), and "because"
// appears once, for the reason to follow (an earlier "hidden because you thought" failed a Video 3).
export function ctaFormLine(video) {
  const number = Number(video);
  return 'THIS IS VIDEO ' + number + ' OF 7. Never say "follow along for video ' + number + ' of 7" or "follow along in video ' + number + ' of 7" (the viewer just watched this video); invite them to follow along with this 7 Video Challenge for "the next video," never naming the next video by number. The CTA uses the word "because" exactly once, for the reason to follow, so anywhere else in the CTA it says the same thing another way.';
}

async function writeEpiphanyClose(draft, context, systemPrompt, level, video, callModelFn) {
  const sections = parseSections(draft);
  const answer = sheetPart(context, 'RESERVED CONCLUSION');
  if (!sections || !sections.MEAT || !answer) return draft;
  const section = activeVideoSection(systemPrompt);
  const guidance = (section.match(/^(?:CONCLUSION|CTA) guidance:.*$/gm) || []).join('\n');
  const request = [
    'LEVEL: ' + level, 'VIDEO: ' + video, '',
    ctaFormLine(video), '',
    EPIPHANY_5E_CONTRACT, '',
    'THIS VIDEO\'S CONCLUSION AND CTA GUIDANCE:', guidance, '',
    'THE TURN (private):', sheetPart(context, 'THE TURN'), '',
    'RESERVED CONCLUSION (private, the meaning the Conclusion delivers):', answer, '',
    nextPartLine(context).trim(), '',
    'FINISHED MEAT (read-only):', sections.MEAT, '',
    'Write the [CONCLUSION] and the [CTA] for this MEAT. The CONCLUSION opens with one sentence that grows out of the last sentence of the MEAT, then delivers the RESERVED CONCLUSION once, in plain words, as the turn the story has earned. The CTA carries that turn into the follow request, and uses plain everyday words rather than vague blueprint phrasing such as "tested this idea against real decisions." Return exactly two labeled sections, [CONCLUSION] and [CTA], and nothing else.'
  ].filter(line => line !== undefined).join('\n');
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = String(await callModelFn(draftWriterSystem(systemPrompt, { placeholders:false }), request, attempt ? 0.3 : 0.6, 900) || '');
    const closing = parseSections(reply);
    if (closing && closing.CONCLUSION && closing.CTA) return composeSections({ ...sections, CONCLUSION: closing.CONCLUSION, CTA: closing.CTA });
  }
  return draft;
}

export function withoutMemberDirection(context) {
  const source = String(context || '');
  const start = source.indexOf(MEMBER_DIRECTION_HEADING);
  if (start === -1) return source;
  const end = source.indexOf('\n\n', start);
  return (source.slice(0, start) + (end === -1 ? '' : source.slice(end + 2))).trim();
}

// Phase 4, second pass: the story writer never sees the next video's event. With it in view the
// Video 4 writer wrote her mother's poem as "written the year she died" while she was alive,
// although the line already said not to hint at it. The CTA is written next, from the finished
// story, by a step that does see it.
export function withoutNextPart(context) {
  return String(context || '')
    .replace(/\n?NEXT PART \(private context\):[^\n]*/g, '')
    .replace(/\n?NEXT PART OF THE SERIES \(private[^)]*\):[^\n]*/g, '')
    .trim();
}

async function writeCta(draft, context, systemPrompt, level, video, callModelFn) {
  const next = nextPartLine(context).trim();
  const sections = parseSections(draft);
  if (!next || !sections || !sections.MEAT || !sections.CONCLUSION) return draft;
  const guidance = (activeVideoSection(systemPrompt).match(/^CTA guidance:.*$/gm) || []).join('\n');
  const request = [
    'LEVEL: ' + level, 'VIDEO: ' + video, '',
    ctaFormLine(video), '',
    'THIS VIDEO\'S CTA GUIDANCE:', guidance || '(use the active video blueprint)', '',
    next, '',
    'FINISHED MEAT (read-only):', sections.MEAT, '',
    'FINISHED CONCLUSION (read-only):', sections.CONCLUSION, '',
    'DRAFT CTA (replace it):', sections.CTA || '(none)', '',
    'Write the [CTA] for this finished story. It carries the Conclusion\'s turn into the follow request and points at the next video the way the CTA guidance says, withholding what it says to withhold. Place "because" AFTER the follow request so it directly gives the reason to follow (never inside the opening "If..." clause). Speak from where the speaker is right now talking to camera, never pretending they are still standing inside a past scene holding a prop (such as "while I\'m still holding this napkin"), never mix a physical container with an abstract noun (such as "a shoebox full of a skill"), never echo the HOOK\'s wording, and name the concrete human tension in plain everyday words rather than blueprint jargon such as "a belief starting to crack," "living by this new rule," or "tested this idea against real decisions and the resistance that came with it." Return exactly one labeled section, [CTA], and nothing else.'
  ].join('\n');
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = String(await callModelFn(draftWriterSystem(systemPrompt, { placeholders:false }), request, attempt ? 0.3 : 0.6, 400) || '');
    const match = reply.match(/\[CTA\]\s*([\s\S]+)/);
    const cta = match && match[1].replace(/\n\s*\[[A-Z ]+\][\s\S]*$/, '').trim();
    if (cta) return composeSections({ ...sections, CTA: cta });
  }
  return draft;
}

// The draft, in one step or, for Videos 3 and 6, in two, then the CTA. Shared by the app and the Prompt Tester.
export async function draftScript({ systemPrompt, context, level, video, retryNote = '', temperature = 0.8, callModelFn = callModel }) {
  const storyContext = withoutNextPart(context);
  if (!TWO_STEP_VIDEOS.has(Number(video)) || !sheetPart(context, 'RESERVED CONCLUSION')) {
    const draft = await callModelFn(draftWriterSystem(systemPrompt), storyContext + retryNote, temperature);
    return writeCta(draft, context, systemPrompt, level, video, callModelFn);
  }
  const blindDraft = await callModelFn(draftWriterSystem(systemPrompt), withholdRealization(storyContext) + retryNote, temperature);
  return writeEpiphanyClose(blindDraft, context, systemPrompt, level, video, callModelFn);
}

// Requirements the writer needs that the planning notes do not carry. Video 7 has
// its own canon-based context, and Video 1 declares rather than tells a story.
export function addWriterContract(preparedContext, video) {
  const number = Number(video);
  const prepared = String(preparedContext || '').trim();
  if (number === 1 || number === 7) return prepared;
  return [COLD_VIEWER_RULE, number === 3 || number === 6 ? EPIPHANY_5E_CONTRACT : '', prepared]
    .filter(Boolean)
    .join('\n\n');
}

const CLARITY_STOPWORDS = new Set([
  'video', 'videos', 'challenge', 'series', 'follow', 'along', 'because', 'story', 'stories',
  'people', 'person', 'their', 'they', 'them', 'there', 'where', 'which', 'while', 'when',
  'what', 'with', 'from', 'have', 'that', 'this', 'just', 'into', 'then', 'were', 'been',
  'your', 'yours', 'still', 'more', 'most', 'some', 'only', 'even', 'than', 'like', 'back',
  'here', 'know', 'knew', 'make', 'made', 'want', 'wanted', 'think', 'thought', 'tell', 'told',
  'said', 'saying', 'time', 'much', 'many', 'also', 'well', 'good', 'right', 'first', 'next',
  'last', 'years', 'year', 'myself', 'yourself', 'about', 'would', 'could', 'should', 'before',
  'after', 'really', 'never', 'ever', 'every', 'other', 'being', 'going', 'started', 'start',
  'around', 'through', 'until', 'enough', 'already', 'always', 'actually', 'someone', 'something',
  'didn', 'don', 'doesn', 'wasn', 'weren', 'isn', 'aren', 'haven', 'couldn', 'wouldn', 'can'
]);

function clarityWordStem(word) {
  const w = String(word || '').toLowerCase();
  if (/^(?:silen(?:t|ce|tly))$/.test(w)) return 'silen';
  if (/^(?:decen(?:t|tly|cy))$/.test(w)) return 'decen';
  if (/^(?:shy|shyness|shyly)$/.test(w)) return 'shy';
  if (/^(?:empty|emptiness)$/.test(w)) return 'empt';
  if (/^(?:quiet|quietly|quietness)$/.test(w)) return 'quiet';
  if (w.length < 6) return w;
  const stripped = w.replace(/(?:ingly|edly|ness|ment|able|ible|tion|sion|ing|ied|ies|ed|ly|es|s)$/, '');
  return stripped.length >= 4 ? stripped : w;
}

export function findInternalRepetitions(script) {
  const sectionOrder = ['HOOK', 'OPEN LOOP', 'MEAT', 'CONCLUSION', 'CTA'];
  const sections = parseSections(script);
  const sectionTexts = sections
    ? sectionOrder.map(key => [key, String(sections[key] || '')])
    : [['FULL', String(script || '')]];
  const cleanTokens = [];
  const stemEntries = new Map();

  for (const [secKey, secText] of sectionTexts) {
    const rawTokens = (secText.toLowerCase().match(/[a-z']+/g) || [])
      .map(t => t.replace(/^'+|'+$/g, ''))
      .filter(Boolean);
    for (const word of rawTokens) {
      cleanTokens.push(word);
      if (word.length < 3 || CLARITY_STOPWORDS.has(word)) continue;
      if (word.length < 4 && !/^(?:shy|job|ask)$/.test(word)) continue;
      const stem = clarityWordStem(word);
      if (CLARITY_STOPWORDS.has(stem)) continue;
      let entry = stemEntries.get(stem);
      if (!entry) {
        entry = { stem, count: 0, forms: new Set(), sections: new Set() };
        stemEntries.set(stem, entry);
      }
      entry.count += 1;
      entry.forms.add(word);
      entry.sections.add(secKey);
    }
  }

  const words = Array.from(stemEntries.values())
    .filter(e => e.count >= 3 || (e.sections.size >= 2 && e.stem.length >= 6 && e.count >= 2))
    .sort((a, b) => b.count - a.count || a.stem.localeCompare(b.stem))
    .slice(0, 10)
    .map(e => ({ word: Array.from(e.forms).join('/'), stem: e.stem, count: e.count }));

  const ignoredPhrases = new Set(['7 video challenge', 'video challenge', 'follow along']);
  const phraseCounts = new Map();
  for (const n of [3, 2]) {
    for (let i = 0; i <= cleanTokens.length - n; i++) {
      const slice = cleanTokens.slice(i, i + n);
      if (slice.some(w => w.length < 2)) continue;
      if (!slice.some(w => w.length >= 4 && !CLARITY_STOPWORDS.has(w))) continue;
      const phrase = slice.join(' ');
      if (ignoredPhrases.has(phrase)) continue;
      phraseCounts.set(phrase, (phraseCounts.get(phrase) || 0) + 1);
    }
  }
  const phrases = Array.from(phraseCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 8)
    .map(([phrase, count]) => ({ phrase, count }));

  return { words, phrases };
}

function clarityRepetitionScore(reps) {
  const wordExcess = (reps.words || []).reduce((sum, w) => sum + (w.count >= 3 ? w.count - 2 : 0), 0);
  const phraseExcess = (reps.phrases || []).reduce((sum, p) => sum + (p.count - 1), 0);
  return wordExcess + phraseExcess;
}

function formatRepetitionLines(reps) {
  const lines = [];
  if (reps.phrases && reps.phrases.length) {
    lines.push('- Repeated phrases to vary or trim: ' + reps.phrases.map(p => `"${p.phrase}" (${p.count}x)`).join(', '));
  }
  if (reps.words && reps.words.length) {
    lines.push('- Overused word families (keep 1-2 strongest uses max, reword the rest): ' + reps.words.map(w => `"${w.word}" (${w.count}x)`).join(', '));
  }
  return lines;
}

export const WHOLE_SCRIPT_CLARITY_SYSTEM = `You are the final spoken-clarity and polish editor for SeenInSeven. The assembled script (and the read-only declaration on Video 1) sits in front of you in the exact spoken order a viewer will hear. Read every word aloud from start to finish and actively revise it where it drags, echoes, or jumps.

Perform these mandatory passes on every script:
1. Eliminate repeated words, phrases, and crutch props: look at REPEATED WORDS & PHRASES TO DEDUPLICATE and scan the entire script yourself from [HOOK] through [CTA]. Whenever a distinctive word or word family (repeated 3+ times, or echoed across sections) or 2- to 4-word phrase repeats within a section or across Hook, Open Loop, Meat, Conclusion, and CTA, keep its single strongest occurrence and replace or trim every other occurrence with fresh, natural spoken phrasing.
2. Build a smooth spoken transition into [MEAT]:
   - On Videos 2 through 7, look at the hinge from the final sentence of [OPEN LOOP] into the opening clause of [MEAT]. Rewrite [MEAT]'s opening so the speaker pivots straight out of that Open Loop question into the story (for example, answering how or where it started) instead of dropping cold with an isolated scene opener. If [OPEN LOOP] and [MEAT] share the same physical prop setup, drop the duplicate prop from [MEAT]'s opening or swap [OPEN LOOP] to the wider human tension before the scene.
   - On Video 1, make [MEAT] pick up directly from the final words of the read-only Opening Declaration as one continuous spoken thought, without naming "that declaration."
3. Fix contradictions, robotic word swaps, and cold-viewer bumps: resolve any clash between [OPEN LOOP] and [MEAT], smooth clunky substitute phrasing into ordinary speech, and clarify any dangling pronoun. Never use em dashes or false-balance phrasing ("not X, it's Y").

Hard preservation rules (breaking any of these rejects your edit):
- Return exactly [HOOK], [OPEN LOOP], [MEAT], [CONCLUSION], and [CTA] in order, and nothing else.
- Keep every real fact, person, place, and concrete scene from the draft (never compress a scene into a summary or invent new facts, props, or credentials).
- Keep [HOOK] punchy and spoiler-free. Keep [OPEN LOOP] between 25 and 50 spoken words, without copying any 6-word phrase from [MEAT] and without giving away the [CONCLUSION] answer.
- Preserve [CTA]'s explicit follow request, series mention, single "because" placed after follow (and Video 7's final-video / go-back close).
- Never use any word in BANNED TERMS. Never replace a repeated word with a vague banned placeholder such as "things," "something," "someone," "anyone," "everyone," "nobody," or "nothing"; use a concrete everyday word instead.`;

export async function polishWholeScriptForClarity({ script, systemPrompt, userMessage = '', level, video, callModelFn = callModel }) {
  const original = parseSections(script);
  if (!original) return script;
  const originalMeatWords = (String(original.MEAT || '').match(/\b[\w’'-]+\b/g) || []).length;
  const declarationMatch = Number(video) === 1
    ? String(userMessage || '').match(/^\d+\.\s+Opening declaration \(read-only\):\s*(.+)$/mi)
    : null;
  const declarationLine = declarationMatch ? declarationMatch[1].trim() : '';
  const bannedBlock = extractTaggedSection(String(systemPrompt || ''), 'banned_words');

  let bestValid = script;
  let bestRepScore = clarityRepetitionScore(findInternalRepetitions(script));
  let workingScript = script;
  let pendingIssues = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const reps = findInternalRepetitions(workingScript);
    const repetitionLines = formatRepetitionLines(reps);
    const request = [
      'LEVEL: ' + Number(level || 1),
      'VIDEO: ' + Number(video || 1),
      bannedBlock ? '\nBANNED TERMS (never use):\n' + bannedBlock : '',
      declarationLine ? '\nREAD-ONLY DECLARATION HEARD BETWEEN [OPEN LOOP] AND [MEAT] (do not output this header; make [MEAT] pick up naturally from its final words):\n' + declarationLine : '',
      repetitionLines.length ? '\nREPEATED WORDS & PHRASES TO DEDUPLICATE:\n' + repetitionLines.join('\n') : '',
      attempt && pendingIssues.length
        ? '\nFIX THESE VALIDATION ISSUES ON THE POLISHED SCRIPT BELOW (keep the [OPEN LOOP] -> [MEAT] bridge and deduplication intact, and fix only what is flagged):\n- ' + pendingIssues.join('\n- ')
        : attempt
          ? '\nSECOND DEDUP PASS ONLY: Keep all facts, the [OPEN LOOP] -> [MEAT] bridge, and strong phrasing intact, and replace ONLY the remaining duplicate words and phrases listed above so none echo across sections.'
          : '',
      '\nASSEMBLED SCRIPT TO READ ALOUD AND POLISH:\n' + String(workingScript || '').trim()
    ].filter(Boolean).join('\n');

    try {
      const temp = pendingIssues.length ? 0.25 : (attempt ? 0.4 : 0.45);
      const reply = String(await callModelFn(WHOLE_SCRIPT_CLARITY_SYSTEM, request, temp, 1600) || '').trim();
      const polished = parseSections(reply);
      if (!polished) break;
      const missingSection = ['HOOK', 'OPEN LOOP', 'MEAT', 'CONCLUSION', 'CTA'].some(key => !String(polished[key] || '').trim());
      if (missingSection) break;
      const polishedMeatWords = (String(polished.MEAT || '').match(/\b[\w’'-]+\b/g) || []).length;
      if (originalMeatWords >= 40 && polishedMeatWords < Math.floor(originalMeatWords * 0.65)) {
        console.warn('[SeenInSeven clarity-polish fallback]', JSON.stringify({ level, video, attempt: attempt + 1, reason: 'MEAT shortened below 65%' }));
        break;
      }
      let composed = composeSections(polished);
      let validation = validateOutput(composed, video, level, userMessage, systemPrompt);
      if (!validation.valid) {
        const onlyVoiceIssues = validation.issues.length > 0 && validation.issues.every(i =>
          /^Remove (?:the )?(?:banned language|.*false.?balance|categorical)|^Do not use em dashes/i.test(i)
        );
        if (onlyVoiceIssues) {
          composed = await repairVoiceSentences({ script: composed, systemPrompt, callModel: callModelFn });
          validation = validateOutput(composed, video, level, userMessage, systemPrompt);
        }
      }
      if (!validation.valid) {
        console.warn('[SeenInSeven clarity-polish fallback]', JSON.stringify({ level, video, attempt: attempt + 1, issues: validation.issues }));
        workingScript = composed;
        pendingIssues = validation.issues;
        continue;
      }
      pendingIssues = [];
      const nextScore = clarityRepetitionScore(findInternalRepetitions(composed));
      if (bestValid === script || nextScore < bestRepScore) {
        bestValid = composed;
        bestRepScore = nextScore;
        workingScript = composed;
      }
      if (bestRepScore === 0) break;
    } catch (error) {
      console.warn('[SeenInSeven clarity-polish fallback]', JSON.stringify({ level, video, attempt: attempt + 1, error: String(error && error.message || error) }));
      break;
    }
  }

  return bestValid;
}

// Phase 4, 2026-11-21, second pass. Taking the member's direction away from the writer is what
// broke continuity in the first Phase 4 run: Phase 3, which kept it, held "my niece's wedding"
// across the series, and the Phase 4 writer, with only one video's sheet, invented "my wedding"
// and "my cousin's wedding." It returns as the member's facts. For Videos 3 and 6 the blind
// draft removes it again, since a direction can hold the realization (November 7).
export const MEMBER_DIRECTION_HEADING = 'THE MEMBER\'S OWN DIRECTION FOR THIS VIDEO (private facts):';
export function preserveViewerPremiseSource(originalContext, preparedContext, video) {
  const prepared = String(preparedContext || '').trim();
  const number = Number(video);
  if (!prepared || number === 1 || number === 7 || prepared.includes(MEMBER_DIRECTION_HEADING)) return prepared;
  const direction = extractCurrentJourneyDirection(originalContext, number);
  if (!direction) return prepared;
  return [
    MEMBER_DIRECTION_HEADING,
    direction,
    'These are the speaker\'s own facts about who was there, where it happened, and what happened. Keep every person, place, and relationship true to them. The build sheet decides what the MEAT tells. This is source material, never quoted.',
    '',
    prepared
  ].join('\n');
}

function extractOnboardingBlock(userContext) {
  const source = String(userContext || '');
  const marker = 'ONBOARDING DATA:';
  const start = source.indexOf(marker);
  if (start === -1) return '';
  const remainder = source.slice(start);
  const end = remainder.search(/\n(?:CURRENT VIDEO \d+ JOURNEY DIRECTION \(private planning context only\):|VIDEO \d+ PREFILLED PROMPTS|VIDEO \d+ PROMPTS:|VIDEO \d+ JOURNAL ENTRY \(easy mode\):|VIDEO \d+ FINAL SCRIPT)/);
  return remainder.slice(0, end === -1 ? undefined : end).trim();
}

function extractPreviousChapterFallback(userContext, video) {
  const source = String(userContext || '');
  const number = Number(video);
  const markers = [
    'VIDEO ' + number + ' PROMPTS:',
    'VIDEO ' + number + ' JOURNAL ENTRY (easy mode):'
  ];
  const starts = markers.map(marker => source.indexOf(marker)).filter(index => index >= 0);
  if (!starts.length) return '';
  const start = Math.min(...starts);
  const remainder = source.slice(start);
  const end = remainder.search(/\n(?:VIDEO \d+ (?:PROMPTS:|JOURNAL ENTRY \(easy mode\):|FINAL SCRIPT(?: \([^\n]*\))?:)|CURRENT VIDEO \d+ JOURNEY DIRECTION \(private planning context only\):|CURRENT VIDEO \d+ PROMPTS:|CURRENT VIDEO \d+ JOURNAL ENTRY \(easy mode; use this to infer all story beats\):)/);
  return remainder.slice(0, end === -1 ? undefined : end).trim();
}

export function extractSeriesSpine(userContext, level, video) {
  const source = String(userContext || '');
  const limit = Math.min(7, Number(video) || 1);
  const items = [];
  for (let number = 1; number < limit; number++) {
    const script = extractFinalScript(source, number);
    if (!script) continue;
    const sections = parseSections(script);
    const meat = (sections && sections.MEAT) || script.split(/\n\s*\n/).slice(number === 1 ? 3 : 2).join(' ') || script;
    const firstSentence = String(meat || '').replace(/\s+/g, ' ').trim().match(/^[^.!?]+[.!?]/);
    const settingCue = (firstSentence ? firstSentence[0] : String(meat || '').slice(0, 140)).trim();
    if (settingCue) items.push('Video ' + number + ': ' + settingCue);
  }
  const onboardingTheme = (extractOnboardingBlock(source).match(/^-\s*(?:Core|Story|Problem|Topic|Challenge|Why|Goal|Who)[^:\n]*:\s*(.+)$/im) || [])[1] || '';
  return [
    onboardingTheme ? 'Series thread: ' + onboardingTheme.trim() : '',
    items.length ? 'Earlier chapter moments (keep settings distinct and pick one callback):\n' + items.join('\n') : ''
  ].filter(Boolean).join('\n');
}

export function buildEpisodeArchitectSource(userContext, level, video, existingScript = '') {
  const source = String(userContext || '');
  const number = Number(video);
  const spine = extractSeriesSpine(source, level, number);
  const continuity = episodeContinuityVideos(number)
    .map(previousVideo => {
      const script = extractFinalScript(source, previousVideo);
      return script ? 'VIDEO ' + previousVideo + ' FINAL SCRIPT:\n' + script : '';
    })
    .filter(Boolean);
  return [
    'LEVEL: ' + Number(level),
    'VIDEO: ' + number,
    '',
    extractOnboardingBlock(source),
    spine ? 'SERIES SPINE:\n' + spine : '',
    continuity.length ? 'PRIOR STORY CONTEXT:\n' + continuity.join('\n\n') : '',
    'AUTHORITATIVE CURRENT CHAPTER BRIEF:\n' + extractCurrentVideoBrief(source, number),
    String(existingScript || '').trim()
      ? 'CURRENT FULL SCRIPT FOR SECTION CONTINUITY:\n' + String(existingScript).trim()
      : ''
  ].filter(Boolean).join('\n\n');
}

export function buildVideoSevenReturnSource(userContext, level, existingScript = '') {
  const source = String(userContext || '');
  const spine = extractSeriesSpine(source, level, 7);
  const canon = [];
  for (let number = 1; number <= 6; number++) {
    const script = extractFinalScript(source, number);
    if (script) {
      canon.push('VIDEO ' + number + ' FINAL SCRIPT:\n' + script);
      continue;
    }
    const fallback = extractPreviousChapterFallback(source, number);
    if (fallback) canon.push('VIDEO ' + number + ' FALLBACK ANSWERS:\n' + fallback);
  }
  return [
    'LEVEL: ' + Number(level),
    'VIDEO: 7',
    '',
    extractOnboardingBlock(source),
    spine ? 'SERIES SPINE:\n' + spine : '',
    canon.length ? 'AUDIENCE CANON:\n' + canon.join('\n\n') : '',
    'CURRENT RETURN DIRECTION:\n' + (extractCurrentJourneyDirection(source, 7) || '(not supplied)'),
    'CURRENT VIDEO 7 ANSWERS:\n' + extractCurrentPromptBlock(source, 7),
    String(existingScript || '').trim()
      ? 'CURRENT FULL SCRIPT FOR SECTION CONTINUITY ONLY:\n' + String(existingScript).trim()
      : ''
  ].filter(Boolean).join('\n\n');
}

function packetHeadingBody(packet, heading, headings) {
  const source = String(packet || '');
  const marker = heading + ':';
  const start = source.indexOf(marker);
  if (start === -1) return '';
  const bodyStart = start + marker.length;
  const laterStarts = headings
    .filter(candidate => candidate !== heading)
    .map(candidate => source.indexOf(candidate + ':', bodyStart))
    .filter(index => index >= 0);
  const end = laterStarts.length ? Math.min(...laterStarts) : source.length;
  return source.slice(bodyStart, end).trim();
}

function packetWordCount(value) {
  return (String(value || '').match(/\b[\w’'-]+\b/g) || []).length;
}

function canonicalizePacketLabels(packet, labels) {
  let source = String(packet || '');
  labels.forEach(label => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    source = source.replace(
      new RegExp('^[ \\t]*(?:#{1,6}[ \\t]*)?(?:\\*\\*|__)?' + escaped + '[ \\t]*:(?:\\*\\*|__)?[ \\t]*', 'gmi'),
      label + ': '
    );
  });
  return source.trim();
}

export function normalizeVideoSevenReturnPacket(packet) {
  const source = canonicalizePacketLabels(cleanPacketOutput(packet), VIDEO_SEVEN_RETURN_HEADINGS);
  if (!source || !hasRouterHeadings(source, VIDEO_SEVEN_RETURN_HEADINGS)) return '';

  const fields = VIDEO_SEVEN_RETURN_HEADINGS.map(heading => ({
    heading,
    body: String(packetHeadingBody(source, heading, VIDEO_SEVEN_RETURN_HEADINGS) || '').replace(/\s+/g, ' ').trim()
  }));
  if (fields.some(entry => !entry.body)) return '';

  return fields.map(entry => entry.heading + ':\n' + entry.body).join('\n');
}

export function videoSevenReturnPacketIssues(packet) {
  const source = String(packet || '').trim();
  const issues = [];
  if (!source) return ['The packet is empty.'];
  if (!hasRouterHeadings(source, VIDEO_SEVEN_RETURN_HEADINGS)) {
    issues.push('One or more required top-level headings are missing.');
    return issues;
  }

  VIDEO_SEVEN_RETURN_HEADINGS.forEach(heading => {
    if (!packetWordCount(packetHeadingBody(source, heading, VIDEO_SEVEN_RETURN_HEADINGS))) {
      issues.push(heading + ' cannot be empty.');
    }
  });
  return issues;
}

export async function prepareVideoSevenReturnMaterial(userContext, level, existingScript = '') {
  const headings = VIDEO_SEVEN_RETURN_HEADINGS;
  const source = buildVideoSevenReturnSource(userContext, level, existingScript);
  let malformed = '';
  let packet = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const request = [
      source,
      attempt
        ? [
            '',
            'FORMAT CORRECTION:',
            'Return this exact private packet shape with prose beneath every required heading.',
            headings.map(heading => heading + ':').join('\n'),
            '',
            'MALFORMED PACKET TO CORRECT:',
            malformed
          ].join('\n')
        : ''
    ].filter(Boolean).join('\n');
    const routed = await callModel(
      VIDEO_SEVEN_RETURN_SYSTEM,
      request,
      attempt ? 0.05 : 0.15,
      1200
    );
    const candidate = cleanPacketOutput(routed);
    const normalizedCandidate = normalizeVideoSevenReturnPacket(candidate);
    const packetIssues = normalizedCandidate
      ? videoSevenReturnPacketIssues(normalizedCandidate)
      : videoSevenReturnPacketIssues(canonicalizePacketLabels(candidate, headings));
    if (normalizedCandidate && hasRouterHeadings(normalizedCandidate, headings) && !packetIssues.length) {
      packet = normalizedCandidate;
      break;
    }
    console.warn('[SeenInSeven Video 7 synthesis cleanup]', JSON.stringify({
      attempt:attempt + 1,
      issues:packetIssues
    }));
    malformed = [
      candidate,
      packetIssues.length ? '\nPACKET ISSUES TO CORRECT:\n- ' + packetIssues.join('\n- ') : ''
    ].filter(Boolean).join('\n');
  }

  if (!packet) {
    throw new Error('The final journey could not be synthesized cleanly. Please try again.');
  }

  return [
    'Generate Video 7 script.',
    '',
    'LEVEL: ' + Number(level),
    'VIDEO: 7',
    '',
    'CURATED VIDEO 7 RETURN:',
    packet,
    '',
    'This synthesis is the controlling story plan. Write at the slowest pace of any video in the seven-part journey rather than listing chapters in order, keeping the whole spoken script concise (270 to 360 words, untrimmed).',
    '',
    'FINAL VIDEO 7 WRITING CONTRACT: Design the brief Conclusion destination first from RESERVED RETURN alone. Build MEAT around EXPECTED VERSUS ACTUAL and MOMENT THAT SHOWS IT NOW, weaving one or two natural callbacks a returning viewer recognizes while keeping every reference completely clear to a cold stranger. Treat every detail as lived experience rather than a lesson, positioning claim, service pitch, or comparison; let any professional difference show through action, and place the honest unresolved human element from HONEST REMAINDER AND HORIZON at the end of MEAT. Apply sentence-level Hook-and-Eye throughout MEAT so each sentence arises from the one before it through cause, consequence, time, escalation, contradiction, recognition, or changed action. Stop before stating the reserved governing meaning. CONCLUSION is a brief homecoming statement of one to three sentences: answer the Open Loop with only that governing meaning, write entirely in I/me/my without you/your language, and never recap chapters or diagnose the viewer. Write [CTA] as ONE connected sentence (25 to 50 words) with exactly one "because": carry the homecoming feeling and relational direction from HONEST REMAINDER AND HORIZON into a follow request, explicitly name "video 7 of 7" (or "the seventh and final video"), invite late viewers to "go back to Video 1," never promise a "next video," and end on a phrase that feels like a door opening. Build OPEN LOOP afterward from the exact missing meaning the Conclusion will reveal, without summarizing the journey or disclosing the answer. Supply a provisional HOOK only for formatting; the global Hook Studio replaces it after the complete story is settled.',
    '',
    scriptFormContract(7)
  ].join('\n');
}

export function extractBuildSheetMoment(preparedContext) {
  const source = String(preparedContext || '');
  const match = source.match(/(?:^|\n)(?:THE MOMENT|MOMENT THAT SHOWS IT NOW):\s*([\s\S]*?)(?=\n[A-Z][A-Z0-9 ]{2,}:|$)/);
  return match ? match[1].trim() : '';
}

export async function prepareEpisodeArchitectureMaterial(userContext, level, video, existingScript = '', blueprintSource = '') {
  const number = Number(video);
  if (number === 7) {
    return prepareVideoSevenReturnMaterial(userContext, level, existingScript);
  }
  const headings = EPISODE_ARCHITECT_HEADINGS;
  // Phase 4, second pass: the planner never sees the next video's event. With it in view, an Easy
  // Video 5 was built around Video 6's reading, and Video 6 then retold the same scene. The CTA
  // step has its own copy (nextPartLine below reads the untouched userContext).
  const source = withoutNextPart(buildEpisodeArchitectSource(userContext, level, number, existingScript));
  let malformed = '';
  let packet = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const request = [
      source,
      attempt
        ? [
            '',
            'FORMAT CORRECTION:',
            'Return every required heading below exactly once and in this order. Do not add, remove, combine, or rename headings.',
            headings.map(heading => heading + ':').join('\n'),
            '',
            'MALFORMED PACKET TO CORRECT:',
            malformed
          ].join('\n')
        : ''
    ].filter(Boolean).join('\n');
    const routed = await callModel(
      episodeArchitectSystem(number, level, blueprintSource),
      request,
      attempt ? 0.05 : 0.15,
      number === 7 ? 1600 : 1400
    );
    const candidate = cleanPacketOutput(routed);
    if (candidate && hasRouterHeadings(candidate, headings)) {
      packet = candidate;
      break;
    }
    malformed = candidate;
  }

  if (!packet) {
    throw new Error('The episode story material could not be prepared cleanly. Please try again.');
  }

  const declarationMatch = String(userContext || '').match(
    /^\d+\.\s+Opening declaration \(read-only\):\s*(.+)$/mi
  );
  const declaration = declarationMatch ? declarationMatch[1].trim() : '';
  return [
    'Generate Video ' + number + ' script.',
    '',
    'LEVEL: ' + Number(level),
    'VIDEO: ' + number,
    number === 1
      ? [
          '',
          'OPENING DECLARATION (read-only; visible between OPEN LOOP and MEAT):',
          declaration || '(use the fixed declaration supplied in the active Video 1 blueprint)'
        ].join('\n')
      : '',
    '',
    'CURATED EPISODE ARCHITECTURE:',
    packet,
    '',
    'The story has already been built. Use this sheet as the plan, and write it as spoken story rather than turning its headings into sentences.',
    '',
    number === 1
      ? 'FINAL WRITING CONTRACT: Write the MEAT from the build sheet as a present-tense direct-to-camera continuation picking up straight from the final sentence of the OPENING DECLARATION (never a hard cut to a past-tense scene like "It was late, and I was at my desk..."). Keep the entire video in direct camera-to-viewer speech right now; do not invent room props, background appliances, empty chairs, desks, books, or literal voice-memo recordings, and never turn an invented prop into a metaphor in the Conclusion or CTA. Name the speaker\'s concrete subject and blocker from their onboarding data instead of vague placeholders ("a complicated concept," "years of knowledge," "every explanation"), and never turn a personal commitment reason into a job title or profession. Keep RESERVED CONCLUSION for the CONCLUSION and leave HELD BACK out of this script. Supply a provisional HOOK and OPEN LOOP only for formatting, since later stages write them. Let the active video blueprint control each section and the CTA.'
      : 'FINAL WRITING CONTRACT: Write the MEAT from the build sheet. The viewer has seen nothing else, so MEAT opens by telling them the situation in plain words: what the speaker was doing, and the project, person, place, or event the story is about, as in "I started writing a book." Never open on a belief, an assumption, or anything the viewer has not been told. Tell THE MOMENT through the BEATS in their order, introduce everything on WHAT A STRANGER NEEDS the first time it is spoken, using its introducing words, and make DETAILS THAT CARRY IT the details the viewer remembers. Other details stay out. When the story reaches back to an earlier time, use only the earlier events the build sheet or the direction from the speaker give, since the other videos own the rest of the past. Keep RESERVED CONCLUSION for the CONCLUSION and leave HELD BACK out of this script. Weave CALLBACK in naturally if present, while keeping the video completely understandable to a cold stranger. Supply a provisional HOOK and OPEN LOOP only for formatting, since later stages write them. Let the active video blueprint control each section and the CTA.',
    '',
    'MEAT COMPOSITION CONTRACT: ' + MEAT_COMPOSITION_CONTRACT,
    '',
    scriptFormContract(number),
    nextPartLine(userContext)
  ].filter(Boolean).join('\n');
}

// Phase 7, 2026-11-28: David's Seamless Rule, David's positive voice cadence, per-video
// models of form (1-7) with invented scenes/people so no member facts leak, plus David's CTA form.
export const SCRIPT_FORM_MODELS = {
  1: `[OPENING DECLARATION (app-inserted, read-only)]
Hi, my name is Hannah. I never thought I'd be here, but I'm actually doing a challenge where I'm committing to make 7 videos about me... some of my deepest thoughts, vulnerable opinions, and personal history that you probably aren't aware of.
[MEAT]
And honestly, the part I'm trying not to laugh at right now is that I've started recording this exact video four different times since October, (twice in my car before work, once in my kitchen while the coffee was brewing), and every time I watched the first ten seconds back I deleted it before my thumb even left the screen. I convinced myself I'd post once I sounded more put together, which is just a polite way of saying I was waiting to become a different person first, until my sister asked me last Sunday why I still hadn't shared the short sourdough lessons I keep talking about at dinner. You probably have one quiet project sitting in your own notes app that you keep pushing to next month while telling yourself the timing isn't right yet.
[CONCLUSION]
That dinner question is the reason I didn't delete this take. Waiting until I feel brave just guarantees I stay quiet, so I'm starting while my voice still sounds a little shaky.
[CTA]
If you've ever talked yourself out of starting before you even hit post, follow along with this 7 Video Challenge, because the next video goes back to the family kitchen where hiding behind preparation first became my habit.`,

  2: `[MEAT]
I taught fourth grade for eleven years, which meant my evenings belonged to a stack of spelling tests and a red pen, while my own house stayed quiet enough to hear the fridge hum. One Thursday a parent stayed after pickup, (still wearing her apron from the diner down on Elm), and said, "You're the only teacher my son talks about at dinner," and I thanked her while I kept stacking chairs, since the building locked at five and I still had copies to make. You know how easy it is to shrug off a line like that when you've spent a decade convincing yourself it's just what the job requires.
[CONCLUSION]
I drove home that evening still thinking about the copier instead of what she said. As far as I could tell, being good with kids was simply the job, and the job ended at the parking lot.
[CTA]
If you've ever brushed off the one skill people keep thanking you for as just doing your job, follow along with this 7 Video Challenge, because the next video is where one Tuesday afternoon made that excuse a lot harder to keep.`,

  3: `[MEAT]
If you ever stand behind a hardware store paint counter on a Saturday morning, you'll watch grown adults panic over two squares of white cardboard that look identical to the naked eye. I mixed cans behind that counter for six summers, and every weekend couples would argue over "linen mist" and "warm plaster" under buzzing fluorescent lights, holding those little chips up against a yellow cinderblock wall like it was going to tell them how their living room felt. Then a retired carpenter named Hal leaned over the shaker, (he'd painted half the houses in our county), and muttered, "Take two scraps of drywall out to the sidewalk in the shade," while watching another couple squint at the shelf. You pick the color under a spotlight at noon, and then spend ten winters living inside it at dusk.
[CONCLUSION]
Watching that couple walk out to the curb with two painted scraps settled a pattern I'd watched go sideways for six summers. The paint chips were fine... the store lighting was lying to them.
[CTA]
If you've ever made a big decision under the wrong kind of light, follow along with my 7 Video Challenge, because the next video is what happened when I finally tried trusting my own eyes instead of the showroom.`,

  4: `[MEAT]
My old plastic stopwatch had pool water fogged up behind the glass at five-thirty on a wet Tuesday morning, while our relay team was three weeks behind schedule and shivering on the deck. When Leo, our quietest sophomore, asked between sets if he could try the shorter flip-turn I'd sketched on a folded heat sheet, I gave him ten laps and watched the clock without breathing, until he hit the wall half a body-length ahead of his best time, (still dripping, eyes wide under foggy goggles). You probably know that quick rush when a hunch you haven't proven yet actually holds up once, right before your stomach drops thinking about Friday's meet.
[CONCLUSION]
Standing on that wet deck gave me my first real reason to believe the change might work, without giving me any guarantee it would hold. One good Tuesday morning feels great for ten seconds, while knowing how fast a real race can wipe it out.
[CTA]
If you know what it feels like to finally get a small win you're still afraid to trust, follow along with my 7 Video Challenge, because the next video is where pushing too hard on a fragile lead cost me the whole season.`,

  5: `[MEAT]
The light over our pressing table always flickered twice before dying, which left the back room half-dark at nine-fifteen on the night we lost the hotel account. Three Mondays earlier, when the hotel manager called to ask why six jacket hems came back uneven, I blamed the humidity instead of admitting I'd left an untrained nephew to finish Friday's batch alone while I went to a ballgame. By nine-thirty the boiler had gone cold, the last driver had locked the back door, and the open ledger was still sitting on the counter under a twenty-watt bulb.
[CONCLUSION]
Flipping off that switch left me with an empty rack and rent due on the first. Every shortcut had looked harmless while the checks were clearing, and owning my part left me staring at an empty shop with nowhere left to hide.
[CTA]
If you've ever watched a good stretch fall apart by your own hand, follow along into the next video of this 7 Video Challenge, because what I finally understood after that night would have sounded backwards to me in that dark room.`,

  6: `[MEAT]
A spotless spreadsheet in a warm office will convince almost any manager that a fleet of city buses is running fine. Last winter I wrecked three weeks of night-shift routes by trusting our maintenance log without walking down to the garage once, until our head mechanic Earl dropped a grease rag onto my clipboard, (still warm from the pit), and asked, "Does this clipboard leak diesel, or do the seals under Bay Four?" Walking out onto cold concrete at four in the morning ends polite guessing fast, since you either kneel beside a warm axle yourself or keep signing off on breakdowns from a swivel chair.
[CONCLUSION]
Wiping black oil off my cuff under those bay lights ended every neat excuse I used to bring to the morning meeting. Clean paperwork kept a bad brake line on the road, and the real answer only lives down beside the grease you've been stepping over.
[CTA]
If you've ever trusted a tidy report over what's actually happening on the ground, follow along for the final video of this 7 Video Challenge, because it shows how that hard rule changed the way I run the shop today.`,

  7: `[MEAT]
When I first pulled open my cedar workbench drawer back in January, I pictured myself finishing glossy oak dining tables by summer like a furniture catalog come to life. What actually happened between that cold morning with my crooked hand plane and tonight looked a lot smaller, (more sawdust in my cuffs, three warped boards stacked behind the water heater, and two neighbors dropping by to talk while coffee cooled on the sawhorse). Even now my joints still come out a hairline wide whenever rain swells the garage door, although the panic I used to feel when a cut went wrong has settled into plain curiosity about what the wood is going to ask for next.
[CONCLUSION]
Sweeping cedar curls off the bench tonight leaves my tools worn in and my expectations a lot more honest than they were in January. Staying with rough wood taught me to keep showing up for the work in front of my hands instead of waiting to feel finished.
[CTA]
If you saw any of yourself in these seven videos, follow along past video 7 of 7 in this 7 Video Challenge, because I'm leaving the shop light on for whatever gets built next, and if you just got here, go back to Video 1 where my hands were still shaking.`
};

export function scriptFormContract(video = 2) {
  const number = Math.min(7, Math.max(1, Number(video) || 2));
  return `HOW THIS SCRIPT IS WRITTEN:
- ONE STORY. This video tells one story and finishes its thought. Tell the moment the plan chose, with what was said out loud, and keep anything else to a clause of setup.
- CONNECTED MEAT (SEAMLESS RULE). Start with a bold truth that flows straight into an intimate personal story, link the realization to the viewer with natural connectors (such as since, while, although, which, who, until, and unless), and make the turn from "I" to "you" mid-paragraph rather than at a new header or section break. A row of short fragments does not make a story a person can tell.
- DAVID'S VOICE. Write with real spoken momentum: longer connected sentences joined by commas, occasional parenthetical asides, ellipses for the pause before a turn, vivid everyday comparisons, and dialogue retold inside the story.
- CONCLUSION LEAD-IN. Open the CONCLUSION with one sentence that grows out of the last sentence of the MEAT, then deliver the turn this chapter owns.
- TONE. Use the tone the active video blueprint names for this video. Each of the seven videos sounds different from the others.
- LENGTH. Aim for 220-300 words for Video 1, and 270-360 words for Videos 2 through 7, untrimmed.
- THE SPEAKER'S FACTS. Scene details in the plan, including ones built for the story, are the speaker's own facts. Tell them plainly.

MODEL OF FORM (Video ${number}: sentence shape, voice, and CTA form only; never reuse its people, places, or events):
${SCRIPT_FORM_MODELS[number]}`;
}

export const SCRIPT_FORM_CONTRACT = scriptFormContract(2);

// WBR-472, 2026-11-13. Each writer saw only its own part of the story, so every CTA
// guessed at the next video. The app now sends the next part's event, and the writer
// is told to point the CTA at it.
export function nextPartLine(userContext) {
  // Phase 4, second pass: the writer's context carries this line's own rewritten form, so both
  // are read. Reading only the raw form left the Video 3 and 6 closing step without the next part.
  const source = String(userContext || '');
  const match = source.match(/NEXT PART OF THE SERIES \(private[^)]*\): (.+)/) ||
    source.match(/NEXT PART \(private context\): The next video in this series is about: (.+?) Use this only so the CTA/);
  if (!match) return '';
  return '\nNEXT PART (private context): The next video in this series is about: ' + match[1].trim() +
    ' Use this only so the CTA never promises a next video that does not exist. The active video blueprint decides what this CTA may reveal. Where it says to foreshadow and withhold the event, withhold it. Do not tell or hint at that event anywhere else in this script.';
}

function hasRouterHeadings(packet, headings) {
  return headings.every(heading => packet.includes(heading + ':'));
}

function cleanPacketOutput(value) {
  return String(value || '')
    .trim()
    .replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
}

export function regenerationMessage(input) {
  if (input.mode === 'full-regeneration') {
    if (Number(input.video) === 7) {
      return `${input.userContext}

FEEDBACK FOR THIS REGENERATION: ${input.feedback}

This is a FRESH FULL REGENERATION. The previous script has been intentionally withheld. Rebuild Video 7, Level ${input.level} from the curated Video 7 Return material and the active Video 7 blueprint, in completely new visible language, without imitating an earlier draft. Apply sentence-level Hook-and-Eye only inside [MEAT]. ${MEAT_COMPOSITION_CONTRACT} Build [OPEN LOOP] independently after [MEAT] and [CONCLUSION] are settled. Supply a provisional [HOOK] for the required format; the global Hook Studio will replace it after the story is finished. Return exactly [HOOK], [OPEN LOOP], [MEAT], [CONCLUSION], and [CTA] with no commentary.`;
    }
    return `${input.userContext}

FEEDBACK FOR THIS REGENERATION: ${input.feedback}

This is a FRESH FULL REGENERATION. The previous script has been intentionally withheld. Rebuild Video ${input.video}, Level ${input.level} from the curated episode architecture, active blueprint, and feedback. Do not restore source material omitted by the episode architect, and do not attempt to preserve, reconstruct, or imitate wording from an earlier draft.

Use the same focused composition process as first-time generation. Keep the build sheet's moment, beats, introductions, RESERVED CONCLUSION, and HELD BACK while creating completely new visible language. Apply sentence-level Hook-and-Eye only inside [MEAT]. ${MEAT_COMPOSITION_CONTRACT} Rebuild the standalone viewer premise near the beginning of [MEAT] from the current Journey Direction or Viewer Premise Source; do not assume the viewer watched an earlier video. Build [OPEN LOOP] independently after [MEAT] and [CONCLUSION] are settled, while making its unanswered question intelligible before the Meat is heard. Supply a provisional [HOOK] for the required format; the global Hook Studio will replace it after the story is finished. Return exactly [HOOK], [OPEN LOOP], [MEAT], [CONCLUSION], and [CTA] with no commentary.`;
  }
  return input.userContext;
}

function sectionMessage(input) {
  const isVideoSeven = Number(input.video) === 7;
  const sectionInstruction = isVideoSeven && ['MEAT', 'CONCLUSION', 'CTA'].includes(input.section)
    ? '\n\nVIDEO 7 ' + input.section + ' REGENERATION REQUIREMENT: Follow the active Video 7 blueprint\'s guidance for this section and the curated Video 7 Return material, in fresh language.'
    : input.section === 'MEAT'
    ? '\n\nMEAT REGENERATION REQUIREMENT: Keep the moment, beats, introductions, and HELD BACK from the build sheet. ' + MEAT_COMPOSITION_CONTRACT + ' Introduce everything on WHAT A STRANGER NEEDS the first time it is spoken. A cold viewer must understand the specific belief, situation, action, relationship, or conflict before the Meat relies on it. Do not restore omitted subplots, quote the Overview, recap prior videos, reveal the reserved Conclusion, or assign this context job to the Hook or Open Loop.'
    : input.section === 'CONCLUSION'
      ? '\n\nCONCLUSION REGENERATION REQUIREMENT: Keep RESERVED CONCLUSION and HELD BACK from the build sheet. Create a fresh supported turn without resolving a later chapter or restoring omitted source material.'
      : input.section === 'CTA'
        ? '\n\nCTA REGENERATION REQUIREMENT: Continue the exact emotional state created by RESERVED CONCLUSION while leaving HELD BACK out. Do not introduce an omitted subplot, later revelation, offer, or unrelated reason to follow.'
    : '';
  return `${input.userContext}

CURRENT FULL SCRIPT (for context):
${input.existingScript}

FEEDBACK FOR THIS REGENERATION: ${input.feedback}

Regenerate ONLY the [${input.section}] section, applying the feedback above while following the same Video ${input.video}, Level ${input.level} blueprint and all supplied user context.${sectionInstruction} Return only the new section text with no label, no other sections, and no commentary.`;
}

async function generateScriptCore(input, prompt, timings) {
  const systemPrompt = buildSystemPrompt(prompt.prompt, input.level, input.video);
  let preparedContext = await measureStage(timings, 'story-preparation', () =>
    prepareEpisodeArchitectureMaterial(input.userContext, input.level, input.video, '', prompt.prompt)
  );
  preparedContext = addWriterContract(preserveViewerPremiseSource(input.userContext, preparedContext, input.video), input.video);
  const userMessage = regenerationMessage({ ...input, userContext: preparedContext });
  let lastError;

  // Standard generation may receive targeted cleanup. Full regeneration keeps
  // its one-piece composition contract and receives a complete rewrite instead.
  // Two fresh attempts keep either path inside the runtime limit.
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const retryNote = attempt
      ? '\n\nA previous draft did not pass the final story check. Write a genuinely fresh complete script. Follow the five-section format exactly, make the CTA current-video orientation precise, and avoid every banned phrase. Do not explain the rewrite.\n\nEXACT FEEDBACK FROM THE PREVIOUS DRAFT:\n' + String(lastError && lastError.message || '')
      : '';
    try {
      const stageSuffix = '-' + (attempt + 1);
      const draft = await measureStage(timings, 'draft' + stageSuffix, () =>
        draftScript({ systemPrompt, context: userMessage, level: input.level, video: input.video, retryNote, temperature: attempt ? 0.45 : 0.8 })
      );
      const content = await measureStage(timings, 'story-review' + stageSuffix, () => reviewAndRepairScript({
        script: draft,
        systemPrompt,
        userMessage: userMessage + retryNote,
        level: input.level,
        video: input.video,
        callModel,
        wholeScriptRewrite: input.mode === 'full-regeneration',
        provisionalHook: true,
        provisionalOpenLoop: true
      }));
      // Phase 5, 2026-11-21: the hook is chosen first, and the open loop is written from it.
      const hookedContent = await measureStage(timings, 'hook' + stageSuffix, () => finalizeScriptHook({
        script: content,
        systemPrompt,
        userMessage: userMessage + retryNote,
        seriesContext: input.userContext,
        level: input.level,
        video: input.video,
        callModel,
        provisionalOpenLoop: true
      }));
      const finalContent = await measureStage(timings, 'open-loop' + stageSuffix, () => finalizeScriptOpenLoop({
        script: hookedContent,
        systemPrompt,
        userMessage: userMessage + retryNote,
        level: input.level,
        video: input.video,
        callModel
      }));
      // David, 2026-11-16: no length trim for now. He would rather a script run long than lose its connections.
      const deliveredContent = finalContent;
      return {
        content: deliveredContent,
        moment: extractBuildSheetMoment(preparedContext),
        promptVersion: prompt.version,
        generationAttempts: attempt + 1
      };
    } catch (error) {
      lastError = error;
      const message = String(error && error.message || '');
      const canRetry = error && error.recoverableGeneration === true
        || /story review found an issue|script response still needs correction/i.test(message);
      if (!canRetry || attempt === maxAttempts - 1) throw error;
    }
  }

  throw lastError || new Error('The script needs another pass.');
}

async function generateScript(input, prompt) {
  const started = Date.now();
  const timings = [];
  let status = 'failed';
  try {
    const result = await generateScriptCore(input, prompt, timings);
    const systemPrompt = buildSystemPrompt(prompt.prompt, input.level, input.video);
    result.content = await measureStage(timings, 'clarity-polish', () => polishWholeScriptForClarity({
      script: result.content,
      systemPrompt,
      userMessage: input.userContext,
      level: input.level,
      video: input.video,
      callModelFn: callModel
    }));
    status = 'completed';
    return result;
  } finally {
    logGenerationTiming(input, timings, started, status);
  }
}

async function generateSectionCore(input, prompt, timings) {
  const systemPrompt = buildSystemPrompt(prompt.prompt, input.level, input.video);
  const directUserMessage = sectionMessage(input);
  if (input.section === 'HOOK') {
    const content = await measureStage(timings, 'hook-regeneration', () => generateFinalHook({
      script:input.existingScript,
      systemPrompt,
      userMessage:directUserMessage,
      seriesContext:input.userContext,
      level:input.level,
      video:input.video,
      callModel
    }));
    return { content, promptVersion:prompt.version };
  }
  if (input.section === 'OPEN LOOP') {
    const content = await measureStage(timings, 'open-loop-regeneration', () => generateFinalOpenLoop({
      script:input.existingScript,
      systemPrompt,
      userMessage:directUserMessage,
      level:input.level,
      video:input.video,
      callModel
    }));
    return { content, promptVersion:prompt.version };
  }

  let preparedContext = await measureStage(timings, 'story-preparation', () =>
    prepareEpisodeArchitectureMaterial(input.userContext, input.level, input.video, input.existingScript, prompt.prompt)
  );
  preparedContext = addWriterContract(preserveViewerPremiseSource(input.userContext, preparedContext, input.video), input.video);
  const userMessage = sectionMessage({ ...input, userContext: preparedContext });
  // Phase 3, 2026-11-21: the same writer as the first draft, without the Hook and Open Loop rules.
  const draft = await measureStage(timings, 'section-draft', () =>
    callModel(draftWriterSystem(systemPrompt, { placeholders:false }), userMessage, 0.8)
  );
  const parsed = parseSections(draft);
  const replacement = parsed && parsed[input.section]
    ? parsed[input.section]
    : stripSectionLabels(draft);
  if (!replacement) throw new Error('The AI returned an empty section.');
  const current = parseSections(input.existingScript);
  if (!current) throw new Error('The current script does not have all five labeled sections.');
  const complete = composeSections({ ...current, [input.section]: replacement });
  const content = await measureStage(timings, 'section-review', () => reviewAndRepairSection({
    script: complete,
    section: input.section,
    systemPrompt,
    userMessage,
    level: input.level,
    video: input.video,
    callModel
  }));
  return { content, promptVersion: prompt.version };
}

async function generateSection(input, prompt) {
  const started = Date.now();
  const timings = [];
  let status = 'failed';
  try {
    const result = await generateSectionCore(input, prompt, timings);
    status = 'completed';
    return result;
  } finally {
    logGenerationTiming(input, timings, started, status);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  try {
    const input = validateRequest(req.body);
    const user = await authenticatedUser(req);
    const guest = user ? null : ensureGuest(req, res);

    if (!user && input.mode !== 'mission' && input.video > 1 && !guest.verifiedAt) {
      return json(res, 403, {
        error: 'Complete the quick human check to keep creating scripts.',
        code: 'HUMAN_CHECK_REQUIRED'
      });
    }

    const subject = user ? 'user:' + user.id : 'guest:' + guest.id;
    const configuredLimit = Number(process.env.LLM_HOURLY_LIMIT);
    const normalLimit = Number.isInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 20;
    const limit = user || guest.verifiedAt ? normalLimit : Math.min(normalLimit, 5);
    const allowed = await consumeQuota({
      subject,
      endpoint: 'generate',
      limit,
      req,
      userId: user ? user.id : null
    });
    if (!allowed) {
      return json(res, 429, {
        error: 'You have generated a lot in a short time. Give it a little while, then try again.'
      });
    }

    if (input.mode === 'mission') {
      const content = await callModel(MISSION_SYSTEM_PROMPT, input.userContext, 0.6, 400);
      return json(res, 200, { content, promptVersion: 'mission-v1' });
    }

    const prompt = publishedPrompt();
    const result = input.mode === 'section'
      ? await generateSection(input, prompt)
      : await generateScript(input, prompt);
    return json(res, 200, result);
  } catch (error) {
    const message = error && error.message ? error.message : 'Script generation failed.';
    console.error('[SeenInSeven generate]', JSON.stringify({
      mode: req && req.body && req.body.mode || 'unknown',
      level: req && req.body && req.body.level,
      videoNumber: req && req.body && req.body.videoNumber,
      message
    }));
    const badRequest = /required|must be|too long|Unknown|not accepted|does not have/.test(message);
    return json(res, badRequest ? 400 : 500, {
      error: message,
      code: badRequest ? 'INVALID_GENERATION_REQUEST' : 'GENERATION_REJECTED'
    });
  }
}
