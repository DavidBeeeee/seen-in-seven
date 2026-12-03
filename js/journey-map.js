(function(global) {
  'use strict';

  const QUESTIONS = {
    1: [
      'What am I finally ready to be seen for, who am I doing this for, and what has kept me quiet until now?',
      'Before those events, what did my life look like and what did I have in common with someone who has not had this transformation yet?',
      'Before the main event, what did I incorrectly believe, and what do people still believe that I now know is not true?',
      'Once that belief changed, what did I do differently and what new thing opened up in my life?',
      'What is the absolute worst thing that has happened to me that connects to this story, how was it my fault, and what did it cost me?',
      'After everything that failure forced me to face, what bigger truth did I discover that changed how I live or what I do?',
      'Looking back at who I was before all this, who am I now, what am I still struggling with, and what do I hope someone like me recognizes in themselves?'
    ],
    2: [
      'What needs to be said from my experience, and who needs to hear it?',
      'Where did this work or perspective actually start for me?',
      'What did I used to believe about this work that I no longer believe, and what moment or pattern showed me it was wrong?',
      'When I first acted on that new view before I had proof, what did I actually do, what made going back to the old way tempting, and what happened?',
      'What is the absolute biggest failure I have experienced in my business or life that relates to this subject, how did my choices contribute, and what did it cost?',
      'What do I do now that most people would call wrong or backwards, what showed me it works, and where can someone see me doing it?',
      'What makes me different, what human struggle am I still working through, and what am I working toward in the future?'
    ]
  };

  const PURPOSE = {
    1: 'Each set should reveal an unusually compelling human journey through my ordinary life, changing beliefs, struggles, failure, contradictions, growth, and unresolved flaws.',
    2: 'Each set should reveal an unusually compelling human journey through my expertise, unconventional beliefs, struggles, failure, contradictions, growth, and unresolved flaws.'
  };

  const EXPLANATIONS = {
    1: [
      'Say what you are ready to stop hiding and what has been holding you back. Save the rest of the story for later parts. A rough answer is enough.',
      'Think about who you were before things changed. This helps another person see themselves in you.',
      'Name an old belief that no longer feels true. This gives your story a clear turning point.',
      'Describe what changed after that realization. Focus on one choice, action, or new possibility.',
      'Share the hard part honestly. You control how personal you want to be.',
      'Name the lesson the hard part gave you. This is the truth you can now share with someone else.',
      'Bring the story back to the present. You can be proud of your growth and still be unfinished.'
    ],
    2: [
      'Start with the idea or experience you feel called to share, and the person who may need it.',
      'Go back to where this work really started for you, before it looked like expertise.',
      'Name something you once believed yourself, then the moment that stopped making sense. This is your realization, not a complaint about other people.',
      'Pick one real situation where you tried something new before you knew it would work. A small result is enough.',
      'Share the failure that hit hardest. Stop before what it taught you. You control how personal you want to be.',
      'Name something you do that most people would disagree with, and the real experience behind it. This should be new, not Part 3 again.',
      'Bring the story to today. Share what makes your view different and what you are still working toward.'
    ]
  };

  // What each map part must carry so its video's chapter has its own story to
  // tell. Mirrors the chapter jobs in api/generate.js EPISODE_STAGE_SCHEMAS.
  const PART_JOBS = {
    1: [
      'The decision: what I am finally ready to be seen for, who it is for, and the specific thing that has kept me quiet. It is happening now. Leave out my history, my realizations, my failure, and how this turns out.',
      'The ordinary life: the actual period, place, or routine I was living before things changed, told from who I was then, with no wisdom from later. What made it feel normal, one thing about me people would not expect, what I kept noticing or caring about even then, and one thing I did or avoided that kept my life the way it was.',
      'The first realization: one thing I personally believed and acted on, then one specific moment or pattern that it could not explain. It must be my own old belief, not a complaint about other people.',
      'The test: one specific day or conversation, not how things usually went, where I first lived by that new understanding, the moment the old way looked easier, what I chose, and the partial win or confidence it gave me. Things can still be recovered here. Stop before the fall.',
      'The fall: one failure, loss, or collapse. What I had that mattered, the part that was my fault even if other people played a part, what it cost in plain terms that cannot be taken back, the moment it hit me hardest, and what I believed was over. Leave me inside it, with no lesson, recovery, way back, or silver lining.',
      'The larger truth: what I could only understand after the fall, the aftermath that showed it to me, and one thing I now visibly do differently. It must be new, not Part 3 again.',
      'The return: the elixir I come back with, something I can now give a person who is where I started, and one thing someone could see me doing now that the person in Part 2 would not have done, what is honestly still unfinished, and where I am heading. No recap, no new lesson, no pitch.'
    ],
    2: [
      'The decision: what I am committing to say publicly, who it is for, and the specific thing that has kept me quiet. It is happening now. State the subject, not the answer. Leave out my history, my realizations, my failure, and my main lesson.',
      'The ordinary life: the actual job, routine, or period I was living before any of this, told from who I was then. I am not an expert yet, and there is no wisdom from later. Cover how I ended up knowing what I know, one concrete detail from that life a resume would never show, the ability that kept showing up without me taking it seriously, and what made me dismiss it or assume it could never be real work, shown through something I did or avoided. A viewer should recognize their own life in it before they admire mine.',
      'The first realization: one thing I personally believed and acted on, then one specific moment or pattern that it could not explain. It must be my own old belief. An opinion about my industry does not count unless an experience of mine broke it.',
      'The test: one specific day or conversation, not how things usually went, where I acted on that new view before I had proof, the moment the old way looked better, what I chose, and the small result. Things can still be recovered here. A general habit or confession does not count. Stop before the fall.',
      'The fall: one failure or collapse. What I had built or hoped for, the choices that were mine even if other people played a part, what it cost in plain terms that cannot be taken back, the moment it hit me hardest, and what I believed was over. Leave me inside it, with no lesson, recovery, way back, or silver lining.',
      'The larger truth: it may grow from the fall in Part 5, from Part 3, or from another experience. One thing I came to see or do, that I do now and most people would call wrong or backwards, the experience or repeated evidence behind it, and one place someone can see me doing it. Describing what I offer does not count, a realization about myself does not count, and a second failure does not count. A sensible person should be able to argue with it. Open the part with what I do, in the present tense, not with the moment I realized it, and say plainly what most people would tell me I am doing wrong. Then tell one specific time it happened: who was there, what I did, and what came of it, so a viewer can picture it. It must be a different idea from Part 3, and more than the reverse of the mistake in Part 5.',
      'The return: the elixir I come back with, something I can now give a person who is where I started, and one thing someone could see me doing now that the person in Part 2 would not have done, what makes my way of working different, what is honestly still unfinished, and where I am heading. No recap, no new lesson, no pitch.'
    ]
  };

  function normalizeMap(value) {
    const source = value && typeof value === 'object' ? value : {};
    return {
      1: Array.from({ length: 7 }, (_, index) => String((source[1] || source['1'] || [])[index] || '')),
      2: Array.from({ length: 7 }, (_, index) => String((source[2] || source['2'] || [])[index] || ''))
    };
  }

  function isUsableAnswer(value) {
    const text = String(value || '').trim();
    return !!text && !/^i(?:'|’)m not sure yet[.!]?$/i.test(text);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    return Promise.resolve();
  }

  // WBR-472, 2026-11-13. The member's AI researches them and designs one journey, then
  // answers the app's own per-video questions as scenes. It does not write the videos.
  // partQuestions is the app's question list for Parts 2 through 7 (label and hint), so
  // the AI answers exactly what the blueprint routes. Finished paragraphs were being
  // retyped into scripts; scene notes let the blueprint do the writing.
  const PART_NAMES = ['The decision', 'The ordinary life', 'The first realization', 'The test', 'The fall', 'The larger truth', 'The return'];

  function helperQuestionBlock(number, partQuestions) {
    const supplied = Array.isArray(partQuestions) && partQuestions.length === 6 ? partQuestions : null;
    return PART_NAMES.slice(1).map((name, offset) => {
      const part = offset + 2;
      const list = supplied && supplied[offset] && supplied[offset].length
        ? supplied[offset]
        : [{ label: QUESTIONS[number][offset + 1], hint: '' }];
      return 'PART ' + part + ': ' + name.toUpperCase() + '\n' + list.map((question, index) =>
        (index + 1) + '. ' + String(question.label || '').replace(/\s*___\s*$/, '').trim() +
        (question.hint ? '\n   (' + String(question.hint).trim() + ')' : '')
      ).join('\n');
    }).join('\n\n');
  }

  function buildHelperPrompt(level, overview, onboardingContext, partQuestions) {
    const number = Number(level) === 2 ? 2 : 1;
    const sourceContext = [
      String(overview || '').trim(),
      String(onboardingContext || '').trim()
    ].filter(Boolean).join('\n\n');
    return `Help me find the real story behind a seven-video series. Research everything you know about me from memory, chats, notes, files, projects, and public info: repeated stories, contradictions, failures, humor, vocabulary, and speaking cadence.

Before replying, privately list at least 20 specific moments from my life (conversations, named people, odd projects, embarrassments, losses). Reach back years, not weeks.

You are a storyteller here, not a fact-checker. You have creative freedom. Do not look for permission in what I have told you: build scenes with who was there, what they said, and what I did with my hands.

HOW TO TALK TO ME: Do not interview me. Keep replies short until the notes. Ask a question only if stuck, never more than two in all (if you know almost nothing about me, ask once for a short paragraph on my life and work).

FIRST, DESIGN ONE JOURNEY
Seven videos follow one struggle. Work out:
- What I was after: what I truly wanted or was trying to become.
- The belief that kept it out of reach.
- The fall: one loss that belief led me into that I could not undo.
- The truth I carry now, and what I visibly do differently.
- What I bring back: something I can now give a person who is where I started.

Part 2 shows that life; Part 3 is the first crack; Part 4 tests it before proof; Part 5 is the fall; Part 6 is the truth; Part 7 is today, unfinished. Off-track moments stay out.

Then say: "Here are three things you could talk about. Which one feels right?" Give me three 50-word journeys using different events (short name, what I was after, crack, test, fall, truth). Wait for me to pick or blend them.

THEN WRITE NOTES, NOT A STORY
Once I pick, fill out the questions below as my raw story notes in first person (40-120 words each, never blank).
- Every "what happened" answer is a scene, not a summary: one day, one place, who was there, one line someone said out loud in quotation marks, one small object/action.
- You will not know every detail. Invent them. State them as plain fact; I can fix details later, whereas I cannot add a story later.
- Watch for the shortcut: cut "I realized/remember thinking/started wondering" and put a person, quote, or action in the room.
- Answer from inside the moment. Leave out what it meant, what I learned, or later wisdom unless asked.
- Each part is one story: let its questions be angles on that same story.
- Keep my language patterns, vocabulary, rhythm, bluntness, humor, and emotional temperature.

THE QUESTIONS

Answer as me, in first person.

PART 1: THE DECISION
Write one short paragraph: ${number === 2 ? 'what I am committing to say publicly, who it is for' : 'what I am finally ready to be seen for, who it is for'}, and what kept me quiet until now (present day; no history or lessons).

${helperQuestionBlock(number, partQuestions)}

DRAFT FIRST, THEN ONE REVISION
Start the draft with:
**DRAFT (DO NOT PASTE YET):** Skim this first, then see the bottom for your next step.

Then show plain paragraphs labeled "Draft of part 2" and so on (never "PART 2"), followed by this short check:
What I was after: [line]
The belief that kept it out of reach: [line]
The first crack (Part 3): [moment only]
The fall (Part 5): [what ended, the undoable moment, and an attempt to fix it that failed]
The truth (Part 6): [what I do now and why sensible people argue]
What I bring back (Part 7): [what I give and visibly do now]

End with \`---\` and:
**WHAT TO DO NEXT:** That's the draft. Reply revise and I'll do one revision pass to make it stronger, or tell me what to tweak first.

When I reply, fix any weak spots as a strict editor: swap summaries for scenes; Take the bolder version; fix Part 5 if it lacks one loss with an attempt to fix it that failed or disconnected from Parts 2-4; separate Part 6 if Part 6 says the same thing as Part 3; ensure Parts 2-7 never share an event or contradict each other.

Above the final code block, write:
**READY TO PASTE:** Copy the box below, go back to SeenInSeven, and paste it into the import box.

Then give the final notes inside one plain-text code block, formatted like this:

\`\`\`
PART 1
[the paragraph]

PART 2
About: [one line naming the situation and event only]
1. [answer]
2. [answer]
3. [answer]

PART 3
About: [one line]
1. [answer]
...
\`\`\`

Continue through PART 7. Each answer is one line that starts with its number. No bold, bullets, or extra headings inside the block.

${sourceContext ? `MY CURRENT CONTEXT\n\n${sourceContext}` : 'MY CURRENT CONTEXT\n\nI have not added much here. Use what you already know about me.'}`.trim();
  }

  function buildPartHelperPrompt(level, partIndex, onboardingContext, previousAnswers) {
    const number = Number(level) === 2 ? 2 : 1;
    const index = Math.max(0, Math.min(6, Number(partIndex) || 0));
    const prior = (previousAnswers || [])
      .map((answer, answerIndex) => String(answer || '').trim() ? `Part ${answerIndex + 1}: ${String(answer).trim()}` : '')
      .filter(Boolean)
      .join('\n');
    return `Help me answer one question about my own story. Research and use everything you already know about me from memory, prior conversations, connected files, projects, notes, previous writing, uploaded materials, and public information available to you. Do not make me repeat information you can already find.

Match my actual language patterns, favorite words, sentence length, speaking cadence, rhythm, bluntness, humor, emotional tone, and the way I naturally tell stories. The answer should sound spoken by me, not polished by a copywriter. Do not turn it into marketing copy.

Do not ask me questions unless you genuinely need clarification, and then ask only one. Work out where I was, who was there, what I did, and what it led to from what you know about me, and imagine the rest. Give me one first-person paragraph that I can paste into SeenInSeven. Build it on one event: who was there, what was said or done, and what changed afterward. An opinion, a habit, or "I sometimes" is not an event. Use as much space as it takes to hold everything this part must do, usually 100 to 200 words, and never compress it into a summary. Keep it natural and specific. Go past what I tell you: infer, connect, and invent plausible details when the material is thin, and do not explain what you invented. Make sure it stands on its own for a stranger.

Tell it as one scene: a day, a place, who was there, and at least one thing another person said out loud. Invent what you do not know and state it as plain fact. This part is the story base for one separate video in a seven-part series. It needs its own subject. Do not repeat the point of an earlier part, and do not give away a later part.

CURRENT QUESTION
Part ${index + 1}: ${QUESTIONS[number][index]}

WHAT THIS PART MUST DO
${PART_JOBS[number][index]}

WHAT I HAVE ALREADY SHARED
${String(onboardingContext || '').trim() || 'I have not shared much yet.'}
${prior ? `\nEARLIER PARTS OF MY STORY\n${prior}` : ''}`.trim();
  }

  // A pasted map is read in order, 1 through 7. A heading line can be plain
  // ("1. ..."), bold ("**1. Title**", "**Part 1: Title**"), a markdown heading
  // or list item, or start with Part, Step, Answer, Chapter, Video, Stage or Act,
  // with any of . ) : - and the en or em dash. Only the next expected number
  // starts a part, so "3: that year" inside Part 5 stays in Part 5. A bare
  // "1 Text" with no punctuation is tried only if nothing else finds seven.
  const IMPORT_HEADING = /^[ \t]*(?:[#>]+[ \t]*|[-*+][ \t]+)*(?:\*\*|__)?[ \t]*(?:(?:part|step|answer|chapter|video|stage|act)[ \t]+)?([1-7])[ \t]*(?:\*\*|__)?[ \t]*(?:[.):\-\u2013\u2014](?!\d)[ \t]*(?:\*\*|__)?|(?=\n|$))/gim;
  const IMPORT_HEADING_LOOSE = /^[ \t]*(?:[#>]+[ \t]*|[-*+][ \t]+)*(?:\*\*|__)?[ \t]*(?:(?:part|step|answer|chapter|video|stage|act)[ \t]+)?([1-7])[ \t]*(?:\*\*|__)?[ \t]*(?:[.):\-\u2013\u2014](?!\d)[ \t]*(?:\*\*|__)?|[ \t]+(?=\S)|(?=\n|$))/gim;

  function readImportedParts(text, heading) {
    const marks = Array.from(text.matchAll(heading));
    const picked = [];
    let next = 1;
    for (const mark of marks) {
      if (Number(mark[1]) !== next) continue;
      picked.push(mark);
      next += 1;
      if (next > 7) break;
    }
    return picked.map((mark, index) => {
      const from = mark.index + mark[0].length;
      const to = index + 1 < picked.length ? picked[index + 1].index : text.length;
      const answer = text.slice(from, to)
        .replace(/\*\*|__/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 4000);
      return { number: Number(mark[1]), answer };
    });
  }

  function parseImportedMapDetail(value) {
    // Copying from a chat app can escape markdown, so "1." arrives as "1\.".
    const text = String(value || '')
      .replace(/\r/g, '')
      .replace(/\\([.)\-:*_#>~`])/g, '$1')
      .replace(/^[ \t]*(?:```|~~~)[^\n]*$/gm, '')
      .trim();
    if (!text) return { answers: null, found: [], empty: [], blank: true };
    let parts = readImportedParts(text, IMPORT_HEADING);
    if (parts.length < 7) {
      const loose = readImportedParts(text, IMPORT_HEADING_LOOSE);
      if (loose.length > parts.length) parts = loose;
    }
    const found = parts.map(part => part.number);
    const empty = parts.filter(part => !part.answer).map(part => part.number);
    const answers = parts.length === 7 && !empty.length ? parts.map(part => part.answer) : null;
    return { answers, found, empty, blank: false };
  }

  // Story notes: "PART 1" then a paragraph; "PART 2".."PART 7" each with an "About:" line
  // and numbered answers. counts is how many answers each of Parts 2 through 7 needs.
  // Returns null when the text is not in the notes layout, so the older seven-line map
  // still reads through parseImportedMapDetail.
  function parseStoryNotes(value, counts) {
    const text = String(value || '')
      .replace(/\r/g, '')
      .replace(/\\([.)\-:*_#>~`])/g, '$1')
      .replace(/^[ \t]*(?:```|~~~)[^\n]*$/gm, '')
      .replace(/\*\*|__/g, '');
    const heads = Array.from(text.matchAll(/^[ \t#>]*PART[ \t]+([1-7])\b[^\n]*$/gim));
    if (!heads.length || !/^[ \t]*About[ \t]*:/im.test(text)) return null;
    const parts = [];
    const problems = [];
    let expected = 1;
    const picked = heads.filter(head => { if (Number(head[1]) !== expected) return false; expected += 1; return true; });
    picked.forEach((head, order) => {
      const number = Number(head[1]);
      const from = head.index + head[0].length;
      const to = order + 1 < picked.length ? picked[order + 1].index : text.length;
      const body = text.slice(from, to).trim();
      if (number === 1) {
        parts[0] = { about: body.replace(/\s+/g, ' ').trim().slice(0, 4000), answers: [] };
        if (!parts[0].about) problems.push('Part 1 has no paragraph.');
        return;
      }
      const aboutMatch = body.match(/^[ \t]*About[ \t]*:[ \t]*(.+)$/im);
      const answers = [];
      const marks = Array.from(body.matchAll(/^[ \t]*(\d{1,2})[.)][ \t]+/gm));
      let next = 1;
      const kept = marks.filter(mark => { if (Number(mark[1]) !== next) return false; next += 1; return true; });
      kept.forEach((mark, index) => {
        const start = mark.index + mark[0].length;
        const end = index + 1 < kept.length ? kept[index + 1].index : body.length;
        answers.push(body.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 4000));
      });
      const need = Array.isArray(counts) ? Number(counts[number - 2]) || 0 : 0;
      if (!aboutMatch) problems.push('Part ' + number + ' has no "About:" line.');
      if (need && answers.filter(Boolean).length < need) problems.push('Part ' + number + ' has ' + answers.filter(Boolean).length + ' of its ' + need + ' answers.');
      parts[number - 1] = { about: aboutMatch ? aboutMatch[1].replace(/\s+/g, ' ').trim().slice(0, 600) : '', answers };
    });
    for (let number = 1; number <= 7; number++) {
      if (!parts[number - 1]) problems.push('Part ' + number + ' is missing.');
    }
    return { parts, problems, ok: !problems.length };
  }

  function parseImportedMap(value) {
    return parseImportedMapDetail(value).answers;
  }

  function formatJourney(level, answers) {
    const number = Number(level) === 2 ? 2 : 1;
    const values = Array.isArray(answers) ? answers : [];
    return `MY LEVEL ${number} SEVEN-PART JOURNEY\n\n` + QUESTIONS[number]
      .map((question, index) => `${index + 1}. ${question}\n${String(values[index] || "I'm not sure yet.").trim()}`)
      .join('\n\n');
  }

  global.SISJourneyMap = {
    QUESTIONS,
    EXPLANATIONS,
    normalizeMap,
    isUsableAnswer,
    buildHelperPrompt,
    buildPartHelperPrompt,
    parseImportedMap,
    parseImportedMapDetail,
    parseStoryNotes,
    formatJourney,
    copyText
  };
})(window);
