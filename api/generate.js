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
  'BEATS',
  'RESERVED CONCLUSION',
  'HELD BACK',
  'VOICE SIGNALS'
];
export const VIDEO_SEVEN_RETURN_HEADINGS = [
  'CONNECTED JOURNEY PROGRESSION',
  'RESERVED RETURN',
  'HONEST REMAINDER AND HORIZON',
  'VOICE SIGNALS'
];
export const VIDEO_SEVEN_RETURN_ANCHORS = [
  'EARLIER SELF',
  'FIRST SHIFT',
  'FALL',
  'RETURN'
];

export const EPISODE_ARCHITECT_SYSTEM = `You are the story builder for SeenInSeven. You do not write the script. You build the one story this video tells, as a short build sheet that a writer turns into spoken words.

The current Journey Direction and current-video answers are authoritative. Earlier scripts preserve continuity only, and this chapter's story comes from this chapter's material, never from an older or more dramatic story told earlier. Do not return a checklist, montage, collection of examples, or several adjacent arguments. Build one moment.

Return exactly these eight headings, in this order, with plain text beneath each:
THE MOMENT:
THE TURN:
WHAT A STRANGER NEEDS:
DETAILS THAT CARRY IT:
BEATS:
RESERVED CONCLUSION:
HELD BACK:
VOICE SIGNALS:

HOW TO BUILD IT:
- THE MOMENT is the one scene this video lives in: where the speaker was, when, who else was there, and what was said out loud. Two or three sentences. Whatever led up to it shrinks to the one clause of setup a stranger needs.
- The events in this video's answers happened the way the member told them: who was there, where it happened, and what was done. Build the scene around those events, adding the details a storyteller would, and never put a different event, place, or person in their place. Everyone keeps the role the member's material and earlier scripts give them.
- Give this video its own setting. Earlier scripts are there to keep facts straight, so reuse their place, time of day, or storytelling device (such as speaking to an empty room) only when this video's answers put the story there.
- THE TURN is what changes inside that moment, in one sentence.
- WHAT A STRANGER NEEDS lists only the people, places, objects, groups, and earlier events that THE MOMENT and BEATS use, one per line, each with the few words that introduce it the first time it is spoken, such as "my neighbor, who drives the school bus" or "the book club I started at work." The viewer has seen no other video and none of these notes, so whatever the script mentions is introduced here. Background the moment does not use stays off the list, however true or good it is, and background the moment does need gets one clause. A relative named with "my" introduces itself. The speaker is never on the list, since the viewer is looking at them, so the script never has them say their own name. Keep every name, role, and relationship exactly as the member's material and earlier scripts give them.
- DETAILS THAT CARRY IT names two to four concrete details, each with the reason the turn needs it. Choose the ones a listener will picture and remember. Let every other good detail go, since in a short video a detail that does not serve the turn makes the story harder to follow.
- BEATS lists four to six beats in the order the MEAT tells them, one line each, saying what happens and what it does for the viewer. Open with the situation a stranger needs in plain words: the first beat says what the speaker was doing and the person, place, or project the story is about. Every beat happens inside THE MOMENT or grows out of it. What came before is the one clause of setup in the first beat, and what this video's answers say came after it, such as months of going back, is told in a beat or two at the end. Follow the active video blueprint's order for this chapter.
- RESERVED CONCLUSION states the one meaning this chapter's Conclusion delivers. It belongs to the Conclusion alone.
- HELD BACK names what this video leaves for its Conclusion and for later videos, from the blueprint's WHAT BELONGS TO LATER VIDEOS.
- VOICE SIGNALS keeps the speaker's own vocabulary, rhythm, humor, roughness, and emotionally charged phrasing, including what is uncomfortable.
- When the notes are thin, build the scene yourself: the place, the other person, the words said out loud, and the small physical details, the way a storyteller who knows this person would, stated as plain facts. The speaker corrects them later. Credentials, numbers, results, and audience praise come only from the notes.
- When several moments are available, choose the one that carries this chapter's turn and let the others go.
- When a CURRENT FULL SCRIPT FOR SECTION CONTINUITY is supplied, keep its moment and facts unless the feedback asks for a different story.
- Write the sheet only, with no hook, open loop, script, or prose paragraphs.`;

export const VIDEO_SEVEN_RETURN_SYSTEM = `You are the private Video 7 journey synthesizer for SeenInSeven.

This is not script writing. Bring the six-part audience canon home as one connected human transformation before another model writes the five visible sections.

Return exactly these four headings and plain text beneath each:
CONNECTED JOURNEY PROGRESSION:
EARLIER SELF: one selected anchor
FIRST SHIFT: one selected anchor
FALL: one selected anchor
RETURN: one selected anchor
RESERVED RETURN:
HONEST REMAINDER AND HORIZON:
VOICE SIGNALS:

SOURCE OWNERSHIP:
- Videos 1 through 6 final scripts are the audience canon. They control what the viewer has heard and what the Return has earned.
- If a final script is unavailable, that chapter's saved answer block is fallback evidence only.
- The current Journey Direction describes the desired destination, differentiation, or unresolved flaw. It is not a new scene, thesis, or seventh conflict.
- The current Video 7 answers supply present-day evidence, the honest unfinished element, and the direction that continues.
- Onboarding may clarify identity, audience, or voice, but it cannot introduce an unheard life chapter, professional argument, offer, or result.

RETURN REQUIREMENTS:
- CONNECTED JOURNEY PROGRESSION is a private evidence budget, not visible prose. Return exactly the four labeled anchor lines shown above, in that order, with 18-35 words on each line.
- EARLIER SELF selects its evidence from Videos 1-2 only and holds the strongest concrete detail that makes the earlier identity and refusal understandable.
- FIRST SHIFT selects its evidence from Videos 3-4 only and holds the strongest detail that combines the actual first epiphany with the meaningful trial it produced. An earlier clue, origin event, or first exchange cannot replace the canonical Video 3 realization.
- FALL selects its evidence from Video 5 only and holds the strongest detail that makes the defeat, owned contribution, and human cost real.
- RETURN selects its evidence from Video 6 plus the current Video 7 answers and holds the strongest detail that joins the elixir to observable present behavior. For Level 2, select behavior that makes the earned professional difference visible without stating a positioning claim. When the elixir came from an independent experience, preserve that independence and connect it through the returned identity rather than false causality.
- Every anchor is lived evidence: a concrete event, choice, consequence, or observable behavior. Do not place a distilled lesson, industry declaration, superiority comparison, service description, positioning claim, or final thesis inside an anchor.
- The four anchors must share one governing identity transformation. Each must cause, contrast with, complicate, or reinterpret the next, while still working as a complete journey for a cold viewer.
- Omit every additional event, number, person, phrase, comparison, or metaphor that performs a job already owned by an anchor. Do not place omitted canon facts inside RESERVED RETURN, HONEST REMAINDER AND HORIZON, or VOICE SIGNALS.
- Make the progression independently understandable to a cold viewer while giving a returning viewer specific recognition. Do not announce video numbers, summarize each installment, create a montage, or write a list of lessons.
- When the first and second epiphanies came from independent experiences, preserve that independence. Show how both now live inside the same returned person without claiming one caused the other.
- RESERVED RETURN states only the one governing meaning created by the four anchors. Write it entirely through the speaker's I/me/my perspective so the final Conclusion does not address or interpret the viewer. It is the brief homecoming statement that will answer the Open Loop. Do not recap an anchor, add another thesis, explain the earned difference again, diagnose the viewer, or introduce a market argument, service description, superiority claim, or unrelated lesson.
- The governing meaning returns as recognition shared between equals rather than a separate viewer lesson. Never turn it into a promise that the speaker will teach, show, guide, coach, rescue, transform, or produce a result for the viewer.
- HONEST REMAINDER AND HORIZON names the unresolved flaw, fear, habit, limitation, or need that keeps the speaker human, followed by the real direction that makes an ongoing relationship meaningful. The writer will place the honest remainder at the end of MEAT and reserve the relational horizon for CTA; neither belongs in CONCLUSION. Recognition, trust, or continued connection with the speaker must be the primary reason to remain. An unfinished public test may add supporting tension, but watching that test cannot be the viewer's only reason to stay. It cannot become a new central conflict, offer, rescue request, or future episode promise.
- Telling the story across seven videos may help the speaker notice, connect, or articulate the journey. Do not claim that filming seven videos created years of transformation.
- VOICE SIGNALS preserves the speaker's actual vocabulary, rhythm, humor, force, roughness, and emotionally charged phrasing without copying full sentences from earlier scripts.
- Do not write a Hook, Open Loop, Meat, Conclusion, CTA, complete script, episode recap, market manifesto, positioning argument, or sales pitch.`;

// Phase 2, 2026-11-21: the active video blueprint is the only description of each chapter.
// Each line here names the chapter's dramatic engine and the planning technique learned for it.
export const EPISODE_STAGE_SCHEMAS = {
  1: `STAGE 1, DECLARATION: plan the commitment. The exact blocker in the speaker's own words, what it has protected or postponed, and why staying quiet stopped working now. The first beat picks up where the declaration's last words leave off, so the viewer hears one person still talking.`,
  2: `STAGE 2, ORDINARY WORLD AND REFUSAL: plan one ordinary identity bind. The routine, the private thread that survived inside it, and one moment the speaker kept it contained, told from who they were then.`,
  3: `STAGE 3, FIRST EPIPHANY: plan one belief collision. Open on the situation in plain words. Show the old belief only through what the speaker did or expected, never by naming it as an assumption or something they thought, then one moment it cannot explain. The BEATS end with both truths in conflict, and the answer stays in RESERVED CONCLUSION.`,
  4: `STAGE 4, ROAD OF TRIALS: plan one recoverable trial. One changed action, one moment the old way pulled hard, the choice made before proof, stopping before the result the Conclusion reveals.`,
  5: `STAGE 5, FALL OR ORDEAL: plan one causal descent. What was real enough to lose, the speaker's own choice, the collapse moment given the most room, and the way back that failed. The lowest-point belief stays in RESERVED CONCLUSION.`,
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
const L2V1_MATERIAL_ROUTER_SYSTEM = `You prepare source material for Level 2, Video 1 of a seven-video personal story.

This is not script writing. Convert the raw onboarding and journal answers into a clean evidence packet that another writer can use.

Return exactly these five headings and plain text beneath each:
GOVERNING BLOCKER:
WHY NOW:
AUDIENCE RECOGNITION:
SUPPORTING STORY EVIDENCE:
VOICE SIGNALS:

Requirements:
- The CURRENT VIDEO 1 JOURNEY DIRECTION and VIDEO 1 PREFILLED PROMPTS are the authoritative brief. The Journey Direction controls the intended chapter. The current answers control its facts, causes, emotional conflict, and meaning.
- Onboarding and background are a supporting archive only. Use an archive detail only when it clarifies or deepens the same causal thread established by the current brief. Never replace that thread with an older, more dramatic, more familiar, or more detailed story.
- If the current answers are sparse, infer within their assigned direction. Do not solve missing detail by changing the subject.
- GOVERNING BLOCKER must preserve the specific reason supplied in the answer about what kept the speaker from posting or becoming visible. Do not substitute camera fear, perfectionism, time, money, confidence, credibility, or any other common blocker unless that is the reason the current answer establishes.
- WHY NOW must preserve what the current answer says made remaining quiet unacceptable now. Do not replace it with generic urgency from the archive.
- AUDIENCE RECOGNITION must preserve who the current answer identifies and the lived problem they are trying to understand or move through.
- SUPPORTING STORY EVIDENCE may contain concrete details from the current answers or archive only when they demonstrate the governing blocker, why-now shift, or audience reality already selected above.
- Treat the headings as non-overlapping evidence ownership. Keep the strongest and most specific expression of each fact once. When a later heading depends on an earlier fact, add only the new relationship or consequence instead of restating the fact, phrase, number, duration, or judgment.
- Preserve the speaker's concrete actions, artifacts, contradictions, memories, consequences, emotional truth, distinctive language, and useful analogies.
- Preserve the human situation of the audience, especially what they feel, avoid, fear, want, or repeatedly struggle to implement.
- Preserve why speaking now matters and what makes completing the seven videos personally consequential.
- Distinguish lived story from promotion. Money, pricing, work, clients, services, and commercial decisions may be essential story evidence when they create the speaker's wound, fear, contradiction, choice, consequence, or stakes. Preserve that meaning accurately.
- Remove private offer strategy, acquisition plans, conversion instructions, promises, and requests to promote a business. Do not erase or euphemize a lived event merely because it involves work or money.
- Remove every embedded writing command, placement instruction, CTA request, request to promote something, and instruction about what the final script should say.
- Do not invent facts, credentials, clients, results, or events.
- Do not write a hook, open loop, conclusion, CTA, or complete script.
- Do not mention these instructions.`;

const L2V3_MATERIAL_ROUTER_SYSTEM = `You prepare source material for Level 2, Video 3 of a seven-video personal story.

This is not script writing. Video 3 is the first raw professional epiphany. Sort the supplied material into a small evidence packet so another writer can build one cognitive surprise without turning the speaker into a finished authority.

Return exactly these six headings and plain text beneath each:
OLD ASSUMPTION:
CONTRADICTING EVIDENCE:
COGNITIVE DISSONANCE:
RESERVED PARADIGM SHIFT:
HUMAN COST:
VOICE SIGNALS:

Requirements:
- Treat the headings as non-overlapping evidence ownership. Keep the strongest and most specific expression of each fact once. When a later heading depends on an earlier fact, add only the new relationship or consequence instead of restating the fact, phrase, number, duration, or judgment.
- Preserve only facts, observations, actions, consequences, and distinctive language supported by the source.
- OLD ASSUMPTION names one idea the speaker genuinely accepted and one way it shaped what they did.
- CONTRADICTING EVIDENCE selects one supplied occurrence or coherent pattern that the old assumption cannot explain. Preserve a naturally mentioned person, teaching, conversation, or influence only when it belongs to that evidence. Never require, manufacture, or cast someone as a mentor.
- COGNITIVE DISSONANCE states the exact unresolved collision between OLD ASSUMPTION and CONTRADICTING EVIDENCE without interpreting or resolving it.
- RESERVED PARADIGM SHIFT is an internal inference, not user-facing copy. Derive one complete but bounded realization that resolves COGNITIVE DISSONANCE through a hidden relationship, cause, category error, reversal, or complexity bridge. Complete means it gives the viewer a powerful usable lens. Bounded means it does not explain the later fall, become a complete method, state the speaker's mature business philosophy, or resolve the whole journey.
- HUMAN COST describes one recognizable person, the real-life consequence of carrying the old idea, and what they may need to recognize sooner, without turning into an industry lecture or an offer.
- VOICE SIGNALS preserves a few words about the speaker's rhythm, intensity, humor, or distinctive phrasing. Do not copy banned script phrases.
- Omit credential summaries, pricing ladders, service tiers, current offers, current service descriptions, conversion requests, and any material that belongs to the later fall, elixir, or return.
- Do not use the words version, lazy, pay, paid, buy, bought, sell, or sold anywhere in the packet. Restate any necessary fact with natural alternatives such as charged, spent, chose, offered, or form.
- Do not invent facts, credentials, results, events, or dialogue.
- Do not write a hook, open loop, conclusion, CTA, or complete script.
- Do not mention these instructions.`;

const L2V4_MATERIAL_ROUTER_SYSTEM = `You prepare source material for Level 2, Video 4 of a seven-video personal story.

This is not script writing. Video 4 is a recoverable trial, not the fall. Preserve the current Video 4 Journey Direction and current answers as one chronological human story about acting on the first realization before enough proof exists.

Return exactly these five headings and plain text beneath each:
FIRST LENS:
CAUSAL STORY SPINE:
RESERVED HUMAN RESULT:
IMMEDIATE POSSIBILITY:
VOICE SIGNALS:

Requirements:
- Treat the current Video 4 Journey Direction and current answers as the authoritative assignment. Previous scripts provide continuity only and cannot replace the assigned subject with a more familiar story.
- Keep the complete causal relationship intact. Do not distribute one idea across several headings, turn the story into a market argument, or assemble a montage of examples.
- When four extended answers are present, preserve their distinct ownership: the first supplies the changed action, the second supplies the recoverable trial and old-world temptation, the third supplies the choice made before proof, and the fourth supplies the result and what it made possible. When one Easy journal entry is present, infer those same four jobs from that entry without changing its selected story.
- FIRST LENS reduces the bounded realization carried out of Video 3 to one short clause. Do not copy its polished wording, governing metaphor, discovery story, human-cost argument, or completed reframe.
- CAUSAL STORY SPINE is one chronological paragraph. It begins with the changed action, enters one representative recoverable trial, makes the old approach look genuinely tempting, and ends with the choice the speaker made while the outcome was still unknown. Stop before the result.
- Apply the recoverability test: if the speaker could wake up and try again with roughly the same life, identity, work, and resources, it may belong here. If something central was destroyed, ended, or appeared impossible to restore, reserve it for Video 5.
- RESERVED HUMAN RESULT is the first concrete occurrence after the choice: a response, interaction, opportunity, completed action, behavioral consequence, or other event a viewer can picture. Preserve the result portion of the current answer material when it supplies one.
- A market trend, industry argument, technology shift, competitor outcome, ideal-customer description, mission statement, or later professional philosophy cannot serve as RESERVED HUMAN RESULT.
- When the result material supplies only an abstraction, use the same current story to infer one plausible, proportionate, non-quantified human-scale occurrence. The inference must grow directly from the supplied action and choice. Do not invent a credential, dramatic success, testimonial, precise amount, metric, direct quotation, or unrelated person.
- IMMEDIATE POSSIBILITY states only what RESERVED HUMAN RESULT allowed the speaker to hope, attempt, or continue at that moment. It cannot become a universal lesson, case study, method, mature authority, audience-positioning statement, or declaration about who the speaker was built to help.
- VOICE SIGNALS preserves a few words about the speaker's rhythm, intensity, humor, or distinctive phrasing. Do not copy banned script phrases.
- Use each distinctive phrase, audience description, governing noun, number, and judgment once in the packet. A later heading may add a consequence but cannot restate the same idea with synonyms.
- Omit current offers, service descriptions, conversion requests, mature authority, Video 5 ordeal, recovery, Video 6 elixir, and Video 7 return.
- Do not use the words version, floor, lazy, pay, paid, buy, bought, sell, or sold anywhere in the packet. Restate any necessary supported fact naturally.
- Do not write a hook, open loop, conclusion, CTA, or complete script.
- Do not mention these instructions.`;

const L2V5_MATERIAL_ROUTER_SYSTEM = `You prepare source material for Level 2, Video 5 of a seven-video personal story.

This is not script writing. Video 5 is the fall: one causal descent that ends in an objective loss or a symbolic professional death the speaker genuinely believed might be permanent. Choose one ordeal nucleus instead of combining every difficult event. Sort the supplied material so another writer can tell the defeat without leaking the recovery or the second epiphany.

Return exactly these nine headings and plain text beneath each:
ORDEAL NUCLEUS:
WHAT BECAME REAL ENOUGH TO LOSE:
COLLAPSE EVIDENCE:
OWNED CHOICE:
IGNORED WARNING AND ESCALATION:
FAILED RECOVERY:
SYMBOLIC DEATH:
LOWEST-POINT THOUGHT:
VOICE SIGNALS:

Requirements:
- Treat the headings as non-overlapping evidence ownership. Keep the strongest and most specific expression of each fact once. When a later heading depends on an earlier fact, add only the new relationship or consequence instead of restating the fact, phrase, number, duration, or judgment.
- Give priority to the current Video 5 journal entry or answers. Use Videos 2 through 4 only to preserve continuity and identify what had become meaningful enough to lose. Video 4 does not need to cause the fall.
- ORDEAL NUCLEUS selects one event or gradual collapse and states the causal spine. Do not assemble a montage of unrelated failures.
- A gradual collapse qualifies. A calling, identity, confidence, judgment, path, relationship to the work, or belief in the value of what the speaker knows may suffer symbolic death even when no company literally closes.
- WHAT BECAME REAL ENOUGH TO LOSE identifies the hope, work, identity, responsibility, relationship, or future that mattered before the fall. Keep this brief.
- COLLAPSE EVIDENCE preserves the most concrete, arresting truthful details that show the defeat was real. Do not turn them into a summary, lesson, market analysis, or hook.
- OWNED CHOICE identifies the speaker's consequential action, refusal, avoidance, overconfidence, or blind spot precisely. The speaker is responsible without becoming the villain.
- IGNORED WARNING AND ESCALATION traces how the owned choice continued or intensified after the speaker had reason to question it.
- FAILED RECOVERY shows the attempted repair and what remained broken when it failed.
- SYMBOLIC DEATH states what the speaker believed had ended or become impossible to restore inside their identity, work, or future.
- LOWEST-POINT THOUGHT preserves the most painful supported first-person question or belief available at the end of the descent. Infer a direct emotional formulation when the source gives the meaning but not polished wording.
- Facts about money, clients, offers, services, products, attention, or public response may remain when they are necessary evidence. They cannot become the thesis, a business lesson, positioning, or a recommendation.
- Preserve explicit hardship and morally complicated, socially risky, or uncomfortable facts supplied by the speaker. Do not sanitize, dispute, moralize, soften, or replace them with a safer professional metaphor.
- When answers are thin, infer motives, emotional consequences, causal connections, and plausible connective detail from the larger supplied story. Do not invent a wholly unrelated disaster, victim, dependent, crime, diagnosis, credential, or result.
- Remove every recovery, lesson, silver lining, mature diagnosis, present-day method, service philosophy, authority claim, and Video 6 epiphany before returning the packet. The writer must not see the answer to the next chapter.
- Do not use the words version, floor, lazy, pay, paid, buy, bought, sell, or sold anywhere in the packet. Restate a necessary fact naturally.
- Do not write a hook, open loop, conclusion, CTA, or complete script.
- Do not mention these instructions.`;

const L2V6_MATERIAL_ROUTER_SYSTEM = `You prepare source material for Level 2, Video 6 of a seven-video personal story.

This is not script writing. Video 6 is the second professional epiphany and elixir: the speaker's more significant counterintuitive way of living or working, grounded in lived evidence and observable behavior. The source may be the Video 5 fall, the Video 3 realization, another experience, or a repeated pattern. No earlier chapter is a required cause, and no relationship may be manufactured.

Return exactly these nine headings and plain text beneath each:
SOURCE EXPERIENCE OR PATTERN:
COMMON-SENSE MODEL:
CONTRADICTING EVIDENCE:
UNRESOLVED COLLISION:
OBSERVABLE PRACTICE:
RESERVED COUNTERINTUITIVE ELIXIR:
VIEWER TRANSFER:
OPTIONAL JOURNEY CONNECTION:
VOICE SIGNALS:

Requirements:
- Treat the headings as non-overlapping evidence ownership. Keep the strongest and most specific expression of each fact once. When a later heading depends on an earlier fact, add only the new relationship or consequence instead of restating the fact, phrase, number, duration, or judgment.
- Preserve only facts, observations, actions, consequences, and distinctive language supported by the source.
- SOURCE EXPERIENCE OR PATTERN identifies the strongest lived source for the elixir. Prefer the current Video 6 answers. Use Video 5, Video 3, or another earlier chapter only when the supplied material naturally connects it.
- COMMON-SENSE MODEL states the conventional assumption, expected behavior, or ordinary explanation that the speaker's lived practice contradicts.
- CONTRADICTING EVIDENCE contains the experience, repeated pattern, consequence, or observation that made the common-sense model impossible for this speaker to trust.
- UNRESOLVED COLLISION states the exact cognitive dissonance between COMMON-SENSE MODEL and CONTRADICTING EVIDENCE without resolving it.
- OBSERVABLE PRACTICE gives one supplied action, boundary, standard, conversation, habit, or decision that proves the speaker actually lives by the counterintuitive truth.
- RESERVED COUNTERINTUITIVE ELIXIR infers one complete significant paradigm shift that resolves UNRESOLVED COLLISION, restructures the viewer's understanding, and is simple enough to carry. Reject a shallow hot take, a repetition of Video 3, an unsupported slogan, or a commercial philosophy disguised as truth.
- VIEWER TRANSFER names one recognizable person and what the earned lens may help them see.
- OPTIONAL JOURNEY CONNECTION contains one brief relationship to Video 3, Video 5, or another earlier chapter only when the supplied story genuinely supports it. Otherwise write "Not supplied." Never force an earlier chapter to cause the elixir.
- VOICE SIGNALS preserves a few words about the speaker's rhythm, intensity, humor, or distinctive phrasing. Do not copy banned script phrases.
- Omit pricing structures, service descriptions, current offers, conversion requests, method lists, and unrelated opinions.
- Do not use the words version, lazy, pay, paid, buy, bought, sell, or sold anywhere in the packet. Restate any necessary fact with natural alternatives such as charged, spent, chose, offered, or form.
- Do not invent facts, credentials, results, events, or dialogue.
- Do not write a hook, open loop, conclusion, CTA, or complete script.
- Do not mention these instructions.`;

const L2_EPIPHANY_PACKET_CLEANUP_SYSTEM = `You are the evidence-packet editor between a story interviewer and a script writer.

Return only the corrected packet with exactly the same headings and heading order supplied by the user. Do not add commentary.

For a Video 3 packet:
- Preserve one old assumption, one contradicting evidence thread, the unresolved cognitive dissonance between them, one complete but bounded reserved paradigm shift, and one human cost.
- Preserve a naturally supplied person or influence only when they belong to the evidence. Never require or manufacture a mentor, and never turn names into a credential list.
- The reserved paradigm shift must reveal a hidden relationship, cause, category error, reversal, or complexity bridge and give the viewer a useful new lens. It cannot prescribe what an industry, price, method, or person should do, explain the later fall, or become a complete method.
- Never invent a direct conversation, quote, meeting, credential, result, or event.

For a Video 6 packet:
- Preserve the causal chain from one supported source experience or repeated pattern through the common-sense model, contradicting evidence, unresolved cognitive dissonance, observable practice, and one reserved counterintuitive elixir.
- Preserve an optional connection to Video 3, Video 5, or another earlier chapter only when the source explicitly or naturally supports it. "Not supplied" is correct when the second epiphany is independent.
- Remove forced earlier-chapter causality, shallow hot takes, repeated Video 3 conclusions, unsupported slogans, methods, offers, and commercial positioning.
- Never invent a fact, result, event, or behavioral change.

For both packets:
- Deduplicate across headings before returning the packet. Keep each fact, phrase, number, duration, event, and consequence in its strongest location once. A dependent heading adds only the new relationship or interpretation.
- Remove credential summaries, pricing ladders, service tiers, current offers, current service descriptions, conversion requests, and material owned by another chapter.
- Do not use the words version, lazy, pay, paid, buy, bought, sell, or sold. Use natural alternatives when a supported fact requires one.
- Keep the packet concise. This is source material, not a script.`;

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

const L2V1_DIRECTIVE_SENTENCE_PATTERN = /\b(?:make it|keep the (?:ending|cta)|point (?:the|it)|the (?:ending|cta|next step) should|tell (?:them|the viewer)|ask (?:them|the viewer)|working with me|talk(?:ing)? to me|sign(?:ing)? up|book(?:ing)? a call|direct message)\b/i;
function sanitizeLevelTwoVideoOneMaterial(value) {
  return String(value || '')
    .split('\n')
    .map(line => {
      if (/^[A-Z ]+:\s*$/.test(line.trim())) return line.trim();
      const sentences = line.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
      return sentences
        .map(sentence => sentence.trim())
        .filter(sentence => sentence && !L2V1_DIRECTIVE_SENTENCE_PATTERN.test(sentence))
        .join(' ');
    })
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function prepareLevelTwoVideoOneMaterial(userContext) {
  const raw = String(userContext || '').trim();
  const declarationMatch = raw.match(/^\d+\.\s+Opening declaration \(read-only\):\s*(.+)$/mi);
  const declaration = declarationMatch ? declarationMatch[1].trim() : '';
  const routed = await callModel(L2V1_MATERIAL_ROUTER_SYSTEM, raw, 0.2, 1000);
  const packet = sanitizeLevelTwoVideoOneMaterial(routed);
  if (!packet) throw new Error('The private story material could not be prepared cleanly. Please try again.');
  return [
    'Generate Video 1 script.',
    '',
    'LEVEL: 2',
    'VIDEO: 1',
    '',
    'OPENING DECLARATION (read-only; visible between OPEN LOOP and MEAT):',
    declaration || '(use the fixed Level 2 declaration supplied in the focused blueprint)',
    '',
    'CURATED STORY MATERIAL:',
    packet
  ].join('\n');
}

function extractFinalScript(userContext, video) {
  const source = String(userContext || '');
  const marker = new RegExp('VIDEO ' + Number(video) + ' FINAL SCRIPT(?: \\([^\\n]*\\))?:');
  const match = marker.exec(source);
  if (!match) return '';
  const contentStart = match.index + match[0].length;
  const remainder = source.slice(contentStart);
  const nextMarker = remainder.search(/\n(?:VIDEO \d+ FINAL SCRIPT(?: \([^\n]*\))?:|VIDEO \d+ PROMPTS:|VIDEO \d+ JOURNAL ENTRY \(easy mode\):|CURRENT VIDEO \d+ JOURNEY DIRECTION \(private planning context only\):|CURRENT VIDEO \d+ PROMPTS:|CURRENT VIDEO \d+ JOURNAL ENTRY \(easy mode; use this to infer all story beats\):|CURRENT FULL SCRIPT \(for context only; write a fresh complete script\):)/);
  return remainder.slice(0, nextMarker === -1 ? undefined : nextMarker).trim();
}

function extractCurrentPromptBlock(userContext, video) {
  const source = String(userContext || '');
  const number = Number(video);
  const markers = [
    'VIDEO ' + number + ' PREFILLED PROMPTS (user may have edited these):',
    'CURRENT VIDEO ' + number + ' PROMPTS:',
    'CURRENT VIDEO ' + number + ' JOURNAL ENTRY (easy mode; use this to infer all story beats):'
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
    '\\n(?:CURRENT VIDEO ' + number + ' (?:PROMPTS:|JOURNAL ENTRY \\(easy mode; use this to infer all story beats\\):)|VIDEO ' + number + ' PREFILLED PROMPTS)'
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

const KEEP_SETUP_RULE = 'Never delete or blur the sentence that tells a stranger the situation: what the speaker was doing and the project, person, or event the story is about.';

const MEAT_EDITOR_RULES = `Cut the MEAT to the target length by deleting, not rewriting.
- ${KEEP_SETUP_RULE}
- Delete any sentence that repeats an idea already said in the HOOK, OPEN LOOP, or MEAT, even in different words. Saying one idea several ways is the main thing to remove.
- Keep the surviving sentences in the speaker's exact words. Change a word only to join two sentences.
- Add no new facts, ideas, or lessons, and do not state what the CONCLUSION says.

Return only the edited MEAT text, with no label or explanation.`;

const VIDEO_ONE_MEAT_EDITOR_SYSTEM = `You are the final line editor for Video 1 of a seven-video challenge. Video 1 declares the challenge. It does not tell the speaker's story.

- Delete background and experience the speaker does not need in order to declare.
- Keep the specific blocker, why now, and who this is for.
${MEAT_EDITOR_RULES}`;

const STORY_MEAT_EDITOR_SYSTEM = `You are the final line editor for a short video in a seven-video story. A stranger will hear it once, so every sentence has to move the story forward.

- Keep every step of what happened: the events, the choices, and what followed.
- Delete explanation, commentary, and restated feeling that a viewer has already understood.
${MEAT_EDITOR_RULES}`;

function spokenWordCount(text) {
  return (String(text || '').match(/\b[\w’'-]+\b/g) || []).length;
}

// The blueprint's lengths are pacing targets that nothing else enforces, and a thin
// idea gets padded to fill them. Video 1 uses its own Meat range. The others leave the
// Meat whatever the top of the whole-script range allows, excluding the declaration.
function meatLimit(sections, video) {
  const number = Number(video);
  if (number === 1) return 140;
  const scriptLimit = number === 2 || number === 4 ? 300 : 360;
  const rest = spokenWordCount(sections.HOOK) + spokenWordCount(sections['OPEN LOOP']) +
    spokenWordCount(sections.CONCLUSION) + spokenWordCount(sections.CTA);
  return Math.max(120, scriptLimit - rest);
}

// Models miscount, so it gets a second pass with the real number, and any cut that
// is an improvement is kept. Any failure keeps the finished script as it is.
export async function tightenMeat(script, video, callModelFn) {
  const sections = parseSections(script);
  if (!sections || !sections.MEAT) return script;
  const limit = meatLimit(sections, video);
  const floor = Math.min(100, limit - 40);
  const startWords = spokenWordCount(sections.MEAT);
  if (startWords <= limit) return script;
  const system = Number(video) === 1 ? VIDEO_ONE_MEAT_EDITOR_SYSTEM : STORY_MEAT_EDITOR_SYSTEM;
  let meat = sections.MEAT;
  let words = startWords;
  try {
    for (let attempt = 0; attempt < 2 && words > limit; attempt++) {
      const request = composeSections({ ...sections, MEAT: meat }) +
        '\n\nThe target is ' + (limit - 15) + ' to ' + limit + ' words. The MEAT is ' + words + ' words. Delete about ' + (words - limit + 15) + ' words.';
      const edited = String(await callModelFn(system, request, 0.2, 800) || '')
        .replace(/^\s*\[MEAT\]\s*/i, '')
        .trim();
      const editedWords = spokenWordCount(edited);
      console.log('[generate] Video ' + video + ' Meat edit: ' + words + ' -> ' + editedWords + ' words (limit ' + limit + ')');
      if (editedWords < floor || editedWords >= words || /\[(?:HOOK|OPEN LOOP|CONCLUSION|CTA)\]/i.test(edited)) break;
      meat = edited;
      words = editedWords;
    }
  } catch (error) {
    console.log('[generate] Video ' + video + ' Meat edit failed: ' + error.message);
  }
  return words < startWords ? composeSections({ ...sections, MEAT: meat }) : script;
}

export function tightenVideoOneMeat(script, callModelFn) {
  return tightenMeat(script, 1, callModelFn);
}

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
const SHEET_HEADING = /\n(?:THE MOMENT|THE TURN|WHAT A STRANGER NEEDS|DETAILS THAT CARRY IT|BEATS|RESERVED CONCLUSION|HELD BACK|VOICE SIGNALS):/;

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
  return 'THIS IS VIDEO ' + number + ' OF 7. When the CTA names a place in the series, it names this video, ' + number + ' of 7, and it calls the one after it "the next video," never by its number. The CTA uses the word "because" exactly once, for the reason to follow, so anywhere else in the CTA it says the same thing another way.';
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
    'Write the [CONCLUSION] and the [CTA] for this MEAT. The CONCLUSION opens with one sentence that grows out of the last sentence of the MEAT, then delivers the RESERVED CONCLUSION once, in plain words, as the turn the story has earned. The CTA carries that turn into the follow request. Return exactly two labeled sections, [CONCLUSION] and [CTA], and nothing else.'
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
    'Write the [CTA] for this finished story. It carries the Conclusion\'s turn into the follow request and points at the next video the way the CTA guidance says, withholding what it says to withhold. Return exactly one labeled section, [CTA], and nothing else.'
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

export function buildEpisodeArchitectSource(userContext, level, video, existingScript = '') {
  const source = String(userContext || '');
  const number = Number(video);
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
    continuity.length ? 'PRIOR STORY CONTEXT:\n' + continuity.join('\n\n') : '',
    'AUTHORITATIVE CURRENT CHAPTER BRIEF:\n' + extractCurrentVideoBrief(source, number),
    String(existingScript || '').trim()
      ? 'CURRENT FULL SCRIPT FOR SECTION CONTINUITY:\n' + String(existingScript).trim()
      : ''
  ].filter(Boolean).join('\n\n');
}

export function buildVideoSevenReturnSource(userContext, level, existingScript = '') {
  const source = String(userContext || '');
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

function videoSevenAnchorBody(progression, anchor) {
  const escapedAnchor = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const followingLabels = VIDEO_SEVEN_RETURN_ANCHORS
    .map(label => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const match = String(progression || '').match(
    new RegExp(
      '(?:^|\\n)\\s*' + escapedAnchor + ':\\s*([\\s\\S]*?)(?=\\n\\s*(?:' + followingLabels + '):|$)',
      'i'
    )
  );
  return match ? match[1].trim() : '';
}

function compactPrivatePacketField(value, maximumWords) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  if (!clean || packetWordCount(clean) <= maximumWords) return clean;

  const sentences = clean.match(/[^.!?]+[.!?]+(?:["')\]]+)?/g) || [];
  let complete = '';
  for (const sentence of sentences) {
    const candidate = [complete, sentence.trim()].filter(Boolean).join(' ');
    if (packetWordCount(candidate) > maximumWords) break;
    complete = candidate;
  }
  if (complete && packetWordCount(complete) >= Math.floor(maximumWords / 2)) return complete;

  const words = clean.match(/\S+/g) || [];
  return words
    .slice(0, maximumWords)
    .join(' ')
    .replace(/[,;:]+$/, '')
    .replace(/[.!?]*$/, '.');
}

export function normalizeVideoSevenReturnPacket(packet) {
  const labels = [...VIDEO_SEVEN_RETURN_HEADINGS, ...VIDEO_SEVEN_RETURN_ANCHORS];
  const source = canonicalizePacketLabels(cleanPacketOutput(packet), labels);
  if (!source || !hasRouterHeadings(source, VIDEO_SEVEN_RETURN_HEADINGS)) return '';

  const progression = packetHeadingBody(
    source,
    'CONNECTED JOURNEY PROGRESSION',
    VIDEO_SEVEN_RETURN_HEADINGS
  );
  const anchors = VIDEO_SEVEN_RETURN_ANCHORS.map(anchor => ({
    anchor,
    body: compactPrivatePacketField(videoSevenAnchorBody(progression, anchor), 35)
  }));
  if (anchors.some(entry => !entry.body)) return '';

  const reserved = compactPrivatePacketField(packetHeadingBody(
    source,
    'RESERVED RETURN',
    VIDEO_SEVEN_RETURN_HEADINGS
  ), 65);
  const horizon = compactPrivatePacketField(packetHeadingBody(
    source,
    'HONEST REMAINDER AND HORIZON',
    VIDEO_SEVEN_RETURN_HEADINGS
  ), 45);
  if (!reserved || !horizon) return '';

  const voiceSignals = String(packetHeadingBody(
    source,
    'VOICE SIGNALS',
    VIDEO_SEVEN_RETURN_HEADINGS
  ) || '').replace(/\s+/g, ' ').trim();

  return [
    'CONNECTED JOURNEY PROGRESSION:',
    ...anchors.map(entry => entry.anchor + ': ' + entry.body),
    'RESERVED RETURN:',
    reserved,
    'HONEST REMAINDER AND HORIZON:',
    horizon,
    'VOICE SIGNALS:',
    voiceSignals
  ].join('\n');
}

export function videoSevenReturnPacketIssues(packet) {
  const source = String(packet || '').trim();
  const issues = [];
  if (!source) return ['The packet is empty.'];
  if (!hasRouterHeadings(source, VIDEO_SEVEN_RETURN_HEADINGS)) {
    issues.push('One or more required top-level headings are missing.');
    return issues;
  }

  const progression = packetHeadingBody(
    source,
    'CONNECTED JOURNEY PROGRESSION',
    VIDEO_SEVEN_RETURN_HEADINGS
  );
  // 2026-11-21, David: word caps here failed whole Video 7s over one or two words (a 36-word
  // anchor against 35, twice). The prompt still asks for its lengths; only the shape is checked.
  VIDEO_SEVEN_RETURN_ANCHORS.forEach(anchor => {
    const matches = [...progression.matchAll(new RegExp('^' + anchor + ':\\s*(.+)$', 'gmi'))];
    if (matches.length !== 1) {
      issues.push(anchor + ' must appear exactly once as one labeled line.');
      return;
    }
    if (!packetWordCount(matches[0][1])) issues.push(anchor + ' cannot be empty.');
  });

  const reservedWords = packetWordCount(packetHeadingBody(
    source,
    'RESERVED RETURN',
    VIDEO_SEVEN_RETURN_HEADINGS
  ));
  if (!reservedWords) {
    issues.push('RESERVED RETURN cannot be empty.');
  }

  const horizonWords = packetWordCount(packetHeadingBody(
    source,
    'HONEST REMAINDER AND HORIZON',
    VIDEO_SEVEN_RETURN_HEADINGS
  ));
  if (!horizonWords) {
    issues.push('HONEST REMAINDER AND HORIZON cannot be empty.');
  }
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
            'Return this exact private packet shape. Keep every anchor on one line and obey each supplied word budget.',
            [
              'CONNECTED JOURNEY PROGRESSION:',
              ...VIDEO_SEVEN_RETURN_ANCHORS.map(anchor => anchor + ':'),
              'RESERVED RETURN:',
              'HONEST REMAINDER AND HORIZON:',
              'VOICE SIGNALS:'
            ].join('\n'),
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
      : videoSevenReturnPacketIssues(canonicalizePacketLabels(
          candidate,
          [...VIDEO_SEVEN_RETURN_HEADINGS, ...VIDEO_SEVEN_RETURN_ANCHORS]
        ));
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
    'This synthesis is the controlling story plan and complete evidence budget. Use every transformation represented by the four anchor lines, but no canon event omitted from those anchors. Do not restore raw scripts, rebuild the Return around one current scene, or turn the packet headings and anchor labels into separate spoken paragraphs.',
    '',
    'FINAL VIDEO 7 WRITING CONTRACT: Design the brief Conclusion destination first from RESERVED RETURN alone. Build MEAT only from EARLIER SELF, FIRST SHIFT, FALL, and RETURN; never restore omitted canon merely to mention another chapter or example. Treat every anchor as lived evidence rather than a lesson, positioning claim, service description, or comparison. Develop those four anchors into natural, complete spoken thoughts, let the earned identity or professional difference emerge from that lived progression, and place the honest unresolved human element from HONEST REMAINDER AND HORIZON at the end of MEAT. Apply sentence-level Hook-and-Eye throughout MEAT so each sentence arises from the one before it through cause, consequence, time, escalation, contradiction, recognition, or changed action. Stop before stating the reserved governing meaning. CONCLUSION is a brief homecoming statement of one to three sentences: answer the Open Loop with only that governing meaning, write entirely in I/me/my without you/your language, and do not replay an anchor event, name the four moments again, diagnose the viewer, add evidence, or perform another miniature Return. Reserve direct viewer recognition and the continuing relational direction from HONEST REMAINDER AND HORIZON for CTA. Build OPEN LOOP afterward from the exact missing meaning the Conclusion will reveal, without summarizing the journey or disclosing the answer. Supply a provisional HOOK only for formatting; the global Hook Studio replaces it after the complete story is settled. Let the active Video 7 blueprint control the final relational CTA.'
  ].join('\n');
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
    'FINAL WRITING CONTRACT: Write the MEAT from the build sheet. The viewer has seen nothing else, so MEAT opens by telling them the situation in plain words: what the speaker was doing, and the project, person, place, or event the story is about, as in "I started writing a book." Never open on a belief, an assumption, or anything the viewer has not been told. Tell THE MOMENT through the BEATS in their order, introduce everything on WHAT A STRANGER NEEDS the first time it is spoken, using its introducing words, and make DETAILS THAT CARRY IT the details the viewer remembers. Other details stay out. When the story reaches back to an earlier time, use only the earlier events the build sheet or the direction from the speaker give, since the other videos own the rest of the past. Keep RESERVED CONCLUSION for the CONCLUSION and leave HELD BACK out of this script. Supply a provisional HOOK and OPEN LOOP only for formatting, since later stages write them. Let the active video blueprint control each section and the CTA.',
    '',
    'MEAT COMPOSITION CONTRACT: ' + MEAT_COMPOSITION_CONTRACT,
    '',
    SCRIPT_FORM_CONTRACT,
    nextPartLine(userContext)
  ].filter(Boolean).join('\n');
}

// David, 2026-11-16, from his corrections to a hand-written target set. These say what to
// do. The model shows sentence form with a story that belongs to no member.
export const SCRIPT_FORM_CONTRACT = `HOW THIS SCRIPT IS WRITTEN:
- ONE STORY. This video tells one story and finishes its thought. Tell the moment the plan chose, with what was said out loud, and keep anything else to a clause of setup.
- CONNECTED MEAT. Write the MEAT in full sentences that each grow out of the one before through time, cause, consequence, or contrast, joined naturally with words such as which, while, since, so, until, and although. A row of short fragments does not make a story a person can tell.
- CONCLUSION LEAD-IN. Open the CONCLUSION with one sentence that grows out of the last sentence of the MEAT, then deliver the turn this chapter owns.
- TONE. Use the tone the active video blueprint names for this video. Each of the seven videos sounds different from the others.
- THE SPEAKER'S FACTS. Scene details in the plan, including ones built for the story, are the speaker's own facts. Tell them plainly.

MODEL OF FORM (sentence shape only; never reuse its people, places, or events):
[MEAT]
I taught fourth grade for eleven years, which meant my evenings belonged to a stack of spelling tests and a red pen, and I had stopped noticing how quiet my own house had become. One Thursday a parent stayed after pickup and said, "You're the only teacher my son talks about at dinner," and I thanked her while I kept stacking chairs, since the building locked at five and I still had copies to make.
[CONCLUSION]
I drove home that evening still thinking about the copier. As far as I could tell, being good with children was simply the job, and the job ended at the parking lot.`;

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

function epiphanyRouterSource(userContext, video) {
  const continuityVideos = Number(video) === 3 ? [1, 2] : [3, 4, 5];
  const continuity = continuityVideos
    .map(number => {
      const script = extractFinalScript(userContext, number);
      return script ? 'VIDEO ' + number + ' FINAL SCRIPT:\n' + script : '';
    })
    .filter(Boolean);
  return [
    continuity.length ? 'PRIOR STORY CONTEXT:\n' + continuity.join('\n\n') : '',
    extractCurrentPromptBlock(userContext, video)
  ].filter(Boolean).join('\n\n');
}

function videoFourRouterSource(userContext) {
  const continuity = [2, 3]
    .map(number => {
      const script = extractFinalScript(userContext, number);
      return script ? 'VIDEO ' + number + ' FINAL SCRIPT:\n' + script : '';
    })
    .filter(Boolean);
  return [
    continuity.length ? 'PRIOR STORY CONTEXT:\n' + continuity.join('\n\n') : '',
    'AUTHORITATIVE CURRENT VIDEO 4 BRIEF:\n' + extractCurrentVideoBrief(userContext, 4)
  ].filter(Boolean).join('\n\n');
}

function videoFiveRouterSource(userContext) {
  const continuity = [2, 3, 4]
    .map(number => {
      const script = extractFinalScript(userContext, number);
      return script ? 'VIDEO ' + number + ' FINAL SCRIPT:\n' + script : '';
    })
    .filter(Boolean);
  return [
    extractOnboardingBlock(userContext),
    continuity.length ? 'PRIOR STORY CONTEXT:\n' + continuity.join('\n\n') : '',
    extractCurrentPromptBlock(userContext, 5)
  ].filter(Boolean).join('\n\n');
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

export async function prepareLevelTwoEpiphanyMaterial(userContext, video) {
  const number = Number(video);
  if (number !== 3 && number !== 6) return String(userContext || '').trim();
  const isFirst = number === 3;
  const system = isFirst ? L2V3_MATERIAL_ROUTER_SYSTEM : L2V6_MATERIAL_ROUTER_SYSTEM;
  const headings = isFirst
    ? ['OLD ASSUMPTION', 'CONTRADICTING EVIDENCE', 'COGNITIVE DISSONANCE', 'RESERVED PARADIGM SHIFT', 'HUMAN COST', 'VOICE SIGNALS']
    : ['SOURCE EXPERIENCE OR PATTERN', 'COMMON-SENSE MODEL', 'CONTRADICTING EVIDENCE', 'UNRESOLVED COLLISION', 'OBSERVABLE PRACTICE', 'RESERVED COUNTERINTUITIVE ELIXIR', 'VIEWER TRANSFER', 'OPTIONAL JOURNEY CONNECTION', 'VOICE SIGNALS'];
  const routed = await callModel(system, epiphanyRouterSource(userContext, number), 0.15, 1200);
  const routedPacket = String(routed || '').trim();
  if (!routedPacket || !hasRouterHeadings(routedPacket, headings)) {
    throw new Error('The epiphany story material could not be prepared cleanly. Please try again.');
  }
  let packet = '';
  let malformed = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const cleanupMessage = [
      'VIDEO: ' + number,
      '',
      'REQUIRED HEADINGS IN THIS EXACT ORDER:',
      headings.map(heading => heading + ':').join('\n'),
      '',
      attempt
        ? 'The previous cleanup omitted or renamed a required heading. Include every required heading exactly, even when its value must say "Not supplied." Do not add or rename headings.'
        : '',
      malformed ? '\nMALFORMED CLEANUP TO CORRECT:\n' + malformed : '',
      '',
      'PACKET TO CLEAN:',
      routedPacket
    ].filter(Boolean).join('\n');
    const cleaned = await callModel(L2_EPIPHANY_PACKET_CLEANUP_SYSTEM, cleanupMessage, 0.05, 1200);
    const candidate = cleanPacketOutput(cleaned);
    if (candidate && hasRouterHeadings(candidate, headings)) {
      packet = candidate;
      break;
    }
    malformed = candidate;
  }
  if (!packet) {
    throw new Error('The epiphany story material could not be cleaned safely. Please try again.');
  }
  const draftingConstraints = isFirst
    ? 'FINAL VIDEO 3 WRITING CONSTRAINTS: Privately pair one exact UNANSWERED QUESTION with the RESERVED PARADIGM SHIFT that answers it. The OPEN LOOP is written independently from the completed Meat and reserved Conclusion and creates that exact conceptually unfinished question without implying the answer. It does not explain or continue the Hook. The MEAT carries OLD ASSUMPTION through CONTRADICTING EVIDENCE and ends with COGNITIVE DISSONANCE unresolved. State RESERVED PARADIGM SHIFT for the first time in the CONCLUSION, followed by one HUMAN COST. Supply a provisional HOOK label for formatting; the global Hook Studio will replace its text after the story is settled.'
    : 'FINAL VIDEO 6 WRITING CONSTRAINTS: Privately pair one exact UNANSWERED QUESTION with the RESERVED COUNTERINTUITIVE ELIXIR that answers it. The OPEN LOOP is written independently from the completed Meat and reserved Conclusion and creates the exact unanswered meaning produced by SOURCE EXPERIENCE OR PATTERN and CONTRADICTING EVIDENCE without implying its resolution. It does not explain or continue the Hook. The MEAT carries SOURCE EXPERIENCE OR PATTERN through COMMON-SENSE MODEL and CONTRADICTING EVIDENCE into UNRESOLVED COLLISION, ending with that cognitive dissonance unresolved. State RESERVED COUNTERINTUITIVE ELIXIR for the first time in the CONCLUSION, followed by one new possibility or VIEWER TRANSFER. Use OPTIONAL JOURNEY CONNECTION only when it contains a genuine supported relationship; otherwise omit earlier chapters completely. Supply a provisional HOOK label for formatting; the global Hook Studio will replace its text after the story is settled.';
  return [
    'Generate Video ' + number + ' script.',
    '',
    'LEVEL: 2',
    'VIDEO: ' + number,
    '',
    'CURATED EPIPHANY MATERIAL:',
    packet,
    '',
    'The raw answers have already been sorted for this chapter. Use only this packet and the prior-script facts inside it as story material. Do not reconstruct omitted methods, pricing, offers, mentor lists, or later-stage conclusions.',
    '',
    draftingConstraints
  ].join('\n');
}

export async function prepareLevelTwoVideoFourMaterial(userContext) {
  const headings = ['FIRST LENS', 'CAUSAL STORY SPINE', 'RESERVED HUMAN RESULT', 'IMMEDIATE POSSIBILITY', 'VOICE SIGNALS'];
  const source = videoFourRouterSource(userContext);
  let packet = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const routerMessage = [
      source,
      attempt
        ? [
            '',
            'FORMAT CORRECTION:',
            'Return every required heading below exactly once and in this order. Keep CAUSAL STORY SPINE as one chronological paragraph rather than splitting it into new categories.',
            headings.map(heading => heading + ':').join('\n')
          ].join('\n')
        : ''
    ].filter(Boolean).join('\n');
    const routed = await callModel(L2V4_MATERIAL_ROUTER_SYSTEM, routerMessage, attempt ? 0.05 : 0.15, 1200);
    const candidate = cleanPacketOutput(routed);
    if (candidate && hasRouterHeadings(candidate, headings)) {
      packet = candidate;
      break;
    }
  }
  if (!packet) {
    throw new Error('The Video 4 story material could not be prepared cleanly. Please try again.');
  }
  return [
    'Generate Video 4 script.',
    '',
    'LEVEL: 2',
    'VIDEO: 4',
    '',
    'CURATED RECOVERABLE-TRIAL MATERIAL:',
    packet,
    '',
    'The current Journey Direction and Video 4 answer material have already been preserved as one causal story. Do not disassemble CAUSAL STORY SPINE into separate arguments or repeat its governing nouns and audience language across sections. Privately pair one exact pressing UNANSWERED QUESTION from the completed Meat with RESERVED HUMAN RESULT as its reserved answer. Write the OPEN LOOP independently from that unfinished relationship after the Meat and Conclusion are settled. It does not explain or continue the Hook. It is not a place for general setup, a decision summary, stakes language, or vague anticipation. Supply a provisional HOOK label for formatting; the global Hook Studio will replace its text after the story is settled.',
    '',
    'FINAL VIDEO 4 WRITING CONSTRAINTS: Write entirely from the speaker\'s perspective at that point in time. The OPEN LOOP independently creates the pressing unanswered question from the completed story. The MEAT must tell CAUSAL STORY SPINE as one connected chronological occurrence and stop before RESERVED HUMAN RESULT. Use FIRST LENS only as one brief continuity clause. Concrete contrasts involving names, diagrams, pages, promotions, prices, or presentation may remain when they belong to the lived pressure and choice; do not convert them into present-day positioning or a sales argument. Reveal RESERVED HUMAN RESULT for the first time in the CONCLUSION, then use IMMEDIATE POSSIBILITY only to show what that occurrence made possible then. An ideal-audience description, mission statement, market forecast, or declaration about who the speaker is built to help is context, never a character, event, result, or conclusion. Do not repeat a distinctive phrase, audience description, governing noun, comparison, or decision after its story job is complete. Do not repeat Video 3, validate the complete philosophy, or convert the result into a lesson, method, case study, expertise claim, or professional proof. The CTA must deliberately drop the emotional temperature: identify this as Video 4 of 7 and use exactly one "because" to foreshadow that the next chapter contains the devastating event that nearly destroyed what had begun to feel possible and that the speaker must own their role. Reveal the magnitude and responsibility, but withhold the event, exact loss, causal choices, recovery, and later truth. Never frame Video 5 as the Video 4 approach merely becoming insufficient, and never use generic promises about the next challenge, real test, or what happens next.'
  ].join('\n');
}

export async function prepareLevelTwoVideoFiveMaterial(userContext) {
  const headings = [
    'ORDEAL NUCLEUS',
    'WHAT BECAME REAL ENOUGH TO LOSE',
    'COLLAPSE EVIDENCE',
    'OWNED CHOICE',
    'IGNORED WARNING AND ESCALATION',
    'FAILED RECOVERY',
    'SYMBOLIC DEATH',
    'LOWEST-POINT THOUGHT',
    'VOICE SIGNALS'
  ];
  const source = videoFiveRouterSource(userContext);
  let malformed = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const correction = attempt
      ? [
          'Your previous packet omitted or renamed a required heading.',
          'Return every heading below exactly once and in this order, even when a heading must say "Not supplied."',
          headings.map(heading => heading + ':').join('\n'),
          '',
          'MALFORMED PACKET TO CORRECT:',
          malformed,
          '',
          'AUTHORITATIVE SOURCE MATERIAL:',
          source
        ].join('\n')
      : source;
    const routed = await callModel(L2V5_MATERIAL_ROUTER_SYSTEM, correction, attempt ? 0.05 : 0.15, 1300);
    const packet = cleanPacketOutput(routed);
    if (packet && hasRouterHeadings(packet, headings)) {
      return [
        'Generate Video 5 script.',
        '',
        'LEVEL: 2',
        'VIDEO: 5',
        '',
        'CURATED ORDEAL MATERIAL:',
        packet,
        '',
        'The raw answers have already been sorted for this chapter. Use only this packet as story material. Choose one emotional destination from SYMBOLIC DEATH and LOWEST-POINT THOUGHT before drafting. Build one causal descent rather than a list of hardships. Facts about money, clients, offers, services, attention, or public response are evidence only; they cannot become the thesis or lesson.',
        '',
        'FINAL VIDEO 5 WRITING CONSTRAINTS: Design the CONCLUSION first and reserve the owned lowest-point belief for it. Build the MEAT as one chronological descent through what mattered, the consequential choice, ignored warning or escalation, collapse, and failed recovery. Stop before explaining what any of it eventually meant. Design the OPEN LOOP after the Conclusion and Meat as one independent pressing unfinished meaning, contradiction, cause, or question that the Conclusion will finally close or transform. It exists only to retain attention, does not explain or continue the Hook, and cannot state the speaker\'s mistake, summarize the stakes, or imply the answer. Supply a provisional HOOK label for formatting; the global Hook Studio will replace its text after the story is settled. Reveal the lowest-point belief for the first time in the CONCLUSION and leave the speaker inside the apparent loss with no recovery, diagnosis, authority, reassurance, or silver lining. Continue that exact emotional state into the CTA. Ask the viewer to follow, identify this as Video 5 of the seven-part journey, and promise that Video 6 reveals the more significant counterintuitive truth the speaker now carries. Do not claim Video 5 caused that truth unless the supplied story supports the relationship. Do not say the confusion lifted, something cracked open, recovery began, the answer appeared, or the speaker found a way back.'
      ].join('\n');
    }
    malformed = packet;
  }

  throw new Error('The Video 5 story material could not be prepared cleanly. Please try again.');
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
      const retentionContent = await measureStage(timings, 'open-loop' + stageSuffix, () => finalizeScriptOpenLoop({
        script: content,
        systemPrompt,
        userMessage: userMessage + retryNote,
        level: input.level,
        video: input.video,
        callModel
      }));
      const finalContent = await measureStage(timings, 'hook' + stageSuffix, () => finalizeScriptHook({
        script: retentionContent,
        systemPrompt,
        userMessage: userMessage + retryNote,
        level: input.level,
        video: input.video,
        callModel
      }));
      // David, 2026-11-16: no length trim for now. He would rather a script run long than lose its connections.
      const deliveredContent = finalContent;
      return { content: deliveredContent, promptVersion: prompt.version, generationAttempts: attempt + 1 };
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
