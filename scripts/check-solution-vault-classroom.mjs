#!/usr/bin/env node
// Static verification for Solution Vault Classroom (WBR-491).
// Checks the inventory doc, additive SQL migration, RPC contract, Classroom UI,
// safe text rendering, and zero em dashes across all touched files.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const inventory = read('docs/library/inventory-2026-11-19.md');
const migration = read('supabase_migrations/2026-11-20-solution-vault-classroom.sql');
const vaultHtml = read('api/_hub/vault.html');
const vaultCss = read('css/vault.css');
const vaultJs = read('js/vault.js');
const indexHtml = read('index.html');
const studioJs = read('js/studio.js');

// 1. Inventory covers all required sources and includes draft refresh/redesign briefs
for (const expected of [
  'coloradomastermind.onlinecoursehost.com',
  'coloradomastermind.com/tools',
  'Solution Vault',
  'Welcome Package',
  'The EZ 8 Steps to Start Your Company',
  'IDKWTF Media Kit',
  'Mastermind Action Document',
  'until David reads and approves it'
]) {
  assert(inventory.toLowerCase().includes(expected.toLowerCase()), `Inventory missing: ${expected}`);
}

// 2. Migration defines Classroom tables, RLS, RPCs, and seeds
for (const pattern of [
  /create table if not exists public\.solution_vault_courses\b/i,
  /create table if not exists public\.solution_vault_course_grants\b/i,
  /create table if not exists public\.solution_vault_course_progress\b/i,
  /alter table public\.solution_vault_courses enable row level security/i,
  /alter table public\.solution_vault_course_grants enable row level security/i,
  /alter table public\.solution_vault_course_progress enable row level security/i,
  /create or replace function public\.has_vault_access\(\)/i,
  /create or replace function public\.has_any_classroom_access\(\)/i,
  /create or replace function public\.has_classroom_access\(target_course_slug text\)/i,
  /create or replace function public\.my_classroom_courses\(\)/i,
  /create or replace function public\.save_classroom_progress\(/i,
  /create or replace function public\.admin_grant_classroom_course\(/i,
  /create or replace function public\.admin_revoke_classroom_grant\(/i,
  /create or replace function public\.admin_set_classroom_status\(/i,
  /'welcome-package'/,
  /'ez-8-steps'/,
  /'idkwtf-media-kit'/,
  /'mastermind-action-document'/,
  /'idk-wtf-im-doing'/,
  /momentum-hub-test@ancientcosmic\.com/
]) {
  assert(pattern.test(migration), `Migration missing expected pattern: ${pattern}`);
}

// 3. Every classroom RPC called in client JS exists in the migration
const calledRpcs = new Set();
for (const src of [vaultJs, studioJs]) {
  for (const match of src.matchAll(/\.rpc\('([a-z_]+classroom[a-z_]*)'/g)) {
    calledRpcs.add(match[1]);
  }
}
assert(calledRpcs.size >= 3, `Expected at least 3 classroom RPC calls, found ${calledRpcs.size}`);
for (const rpc of calledRpcs) {
  assert(
    new RegExp(`create or replace function public\\.${rpc}\\b`, 'i').test(migration),
    `Client calls RPC "${rpc}" but migration does not define it`
  );
}

// 4. HTML & sidebar navigation match WBR-491 copy and structure
assert(vaultHtml.includes('id="tab-courses"'), 'vault.html missing tab-courses');
assert(vaultHtml.includes('<span>Classroom</span>'), 'vault.html missing Classroom tab label');
assert(vaultHtml.includes('<p>Your courses, one lesson at a time</p>'), 'vault.html missing exact Classroom subtitle');
assert(vaultHtml.includes('id="vault-courses-section"'), 'vault.html missing #vault-courses-section');
assert(vaultHtml.includes('id="vault-course-player"'), 'vault.html missing #vault-course-player');
assert(vaultHtml.includes('id="course-lesson-list"'), 'vault.html missing ordered lesson rail');
assert(indexHtml.includes('id="vault-nav-courses"'), 'index.html missing #vault-nav-courses');
assert(indexHtml.includes('/vault?section=classroom'), 'index.html missing /vault?section=classroom link');

// 5. JS renders Course-labeled tiles, resumes from last_lesson_id, no storefront/locked tiles
assert(vaultJs.includes("const badge = course.admin_preview ? 'Admin preview' : 'Course';"), 'js/vault.js must label tiles Course');
assert(vaultJs.includes('course.progress && course.progress.last_lesson_id'), 'js/vault.js must resume from progress.last_lesson_id');
assert(vaultJs.includes('bodyEl.textContent = \'\';'), 'js/vault.js must clear lesson body safely with textContent');
assert(!/locked|unlock now|buy now|upgrade to/i.test(vaultHtml + vaultJs), 'Classroom must never show locked tiles or storefront prompts');

// 6. CSS includes dark/light friendly layout rules & Vadoo embed container
assert(vaultCss.includes('.course-player-layout'), 'css/vault.css missing .course-player-layout');
assert(vaultCss.includes('.course-lesson-item.is-active'), 'css/vault.css missing .course-lesson-item.is-active');
assert(vaultCss.includes('.course-video-frame iframe'), 'css/vault.css missing .course-video-frame iframe');
assert(vaultJs.includes('function vadooEmbedUrl(rawUrl)'), 'js/vault.js missing vadooEmbedUrl helper');
assert(vaultJs.includes('https://api.vadoo.tv/iframe_test?id='), 'js/vault.js must embed Vadoo via iframe_test');
assert(vaultJs.includes('Open video in new tab'), 'js/vault.js must retain fallback link beside Vadoo embed');

// 6b. WBR-501 rebuilt VIP Vault sample & migration parity
const vipSample = JSON.parse(read('assets/vault/samples/vip-vault-course.json'));
const vipMigration = read('supabase_migrations/2026-11-29-classroom-vip-vault-sample.sql');
const ochCoursesDoc = read('docs/library/och-courses-2026-11-28.md');
const ochMigration = read('supabase_migrations/2026-11-29-classroom-och-courses.sql');
const ochPreview = JSON.parse(read('assets/vault/samples/och-courses-preview.json'));
assert.equal(vipSample.slug, 'vip-vault', 'vip-vault sample slug matches');
assert.equal(vipSample.lessons.length, 13, 'vip-vault sample has all 13 OCH lessons');
assert.equal(vipSample.lessons.filter(l => l.module === 'Events').length, 7, 'Events module has 7 lessons');
assert.equal(vipSample.lessons.filter(l => l.module === 'Curated interviews').length, 6, 'Curated interviews module has 6 lessons');
for (const lesson of vipSample.lessons) {
  assert(lesson.video_url.startsWith('https://api.vadoo.tv/landing_page?vid='), `Lesson ${lesson.id} missing Vadoo URL`);
  assert(vipMigration.includes(lesson.video_url), `Migration missing Vadoo URL for ${lesson.id}`);
}
assert(vipMigration.includes("'unpublished'"), 'VIP Vault sample remains unpublished until David approves');
assert(vipMigration.includes("member_has_app(u.id, 'vault')"), 'VIP Vault grants access to existing VIP holders');
assert(!/delete\s+from\s+public\.solution_vault_course_grants/i.test(vipMigration + ochMigration), 'Migrations never strip existing course grants');
assert(ochCoursesDoc.includes('XayswQDQtRToeS1dLX99wDS0ItKBC-q0'), 'Course inventory records blocked Aimee Part 1 Vadoo ID');

// 6c. WBR-499/WBR-501 rebuilt remaining OCH courses + polished Classroom UI
assert.equal(ochPreview.length, 10, 'All 10 remaining OCH courses are present in och-courses-preview.json');
for (const course of ochPreview) {
  assert(ochMigration.includes(`'${course.slug}'`), `OCH migration missing course ${course.slug}`);
  assert(course.lessons.length >= 1, `Course ${course.slug} must have at least one lesson`);
}
assert(vaultHtml.includes('course-shelf-grid'), 'vault.html uses grid layout for Classroom courses');
assert(vaultHtml.includes('id="course-rail-progress"'), 'vault.html includes Classroom rail progress');
assert(vaultJs.includes('Continue where you left off:'), 'js/vault.js renders continue-where-you-left-off line');
assert(vaultJs.includes('course-card-meta'), 'js/vault.js renders course card lesson/module/length metadata');
assert(vaultCss.includes('.course-card-cover'), 'css/vault.css styles 16:9 course card covers');
assert(vaultCss.includes('.course-continue-line'), 'css/vault.css styles continue-where-you-left-off line');


// 6d. WBR-501 (2026-12-08): settled Lesson 5, Book Shelf jumps, Course Player resource cards
const cleanupSql = read('supabase_migrations/2026-12-08-classroom-lesson5-and-bundle-cleanup.sql');
const cleanupCode = cleanupSql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const wpPatches = Object.fromEntries([...cleanupCode.matchAll(/\('(lesson-\d)', \$(\w+)\$(\{.*?\})\$\2\$::jsonb, array\[(.*?)\]::text\[\]\)/g)]
  .map(([, id, , json, drops]) => [id, { patch: JSON.parse(json), drops }]));
assert.deepEqual(Object.keys(wpPatches), ['lesson-3', 'lesson-4', 'lesson-5'], 'cleanup patches Welcome Package lessons 3, 4 and 5 only');
assert(/where c\.slug = 'welcome-package';/.test(cleanupCode), 'cleanup targets welcome-package');
const lesson5 = wpPatches['lesson-5'];
assert.match(lesson5.drops, /'draft_body', 'draft_body_note'/, 'Lesson 5 clears draft_body and draft_body_note');
assert(!('draft_body' in lesson5.patch) && !('draft_body_note' in lesson5.patch), 'Lesson 5 patch carries no draft fields');
const lesson5Body = lesson5.patch.body;
for (const phrase of ['Certainty Sessions', 'Once a week, every week', 'Every session is unlimited', 'Most people do not need more than two hours', 'until it is done']) {
  assert(lesson5Body.includes(phrase), `Lesson 5 body missing settled wording: ${phrase}`);
}
for (const stale of [/\$\s?1\b/, /\$800/, /\$99/, /\bVIP\b/i, /a week\b.*less than/i, /303-596-0511/, /email@DavidBee\.me/i, /retiring/i]) {
  assert(!stale.test(lesson5Body), `Lesson 5 body still carries stale offer text: ${stale}`);
}
assert.deepEqual(wpPatches['lesson-3'].patch.resources.map(r => r.url), ['https://studio.coloradomastermind.com/vault?book=idk-wtf-im-doing'], 'Lesson 3 links to idk-wtf-im-doing');
assert.deepEqual(wpPatches['lesson-4'].patch.resources.map(r => r.url), ['https://studio.coloradomastermind.com/vault?book=ez-8-steps'], 'Lesson 4 links to ez-8-steps');
assert(!/delete\s+from|insert\s+into|course_grants|book_grants|course_progress/i.test(cleanupCode), 'cleanup never inserts, deletes or touches grants or progress');
assert(!/\b(price|cover_url|sort_order)\s*=/.test(cleanupCode) && !/\bstatus\s*=/.test(cleanupCode), 'cleanup changes no status, price, cover or sort order');
assert(!/'vip-vault'/.test(cleanupCode), 'cleanup leaves the vip-vault course and its grants alone');

// Course Player renders Book Shelf links as in-Studio action cards, safely
const playerStart = vaultJs.indexOf('function bookShelfSlugFromUrl(');
const playerEnd = vaultJs.indexOf('function openCourse(');
assert(playerStart > 0 && playerEnd > playerStart, 'Course Player helpers present before openCourse');
const playerSrc = vaultJs.slice(playerStart, playerEnd);
assert(!/\.innerHTML\s*=/.test(playerSrc), 'Course Player code never assigns innerHTML');
assert(playerSrc.includes("linkLabel.textContent = 'Open in Book Shelf';"), 'Course Player renders Open in Book Shelf action');
assert(playerSrc.includes("link.href = '/vault?book=' + encodeURIComponent(item.bookSlug);"), 'Book Shelf action stays in Studio on /vault?book=');
assert(playerSrc.includes('const resources = lessonResourceList(lesson);'), 'showCourseLesson uses lessonResourceList');
assert(playerSrc.includes("'Mark complete and continue'"), 'Mark complete advances to the next lesson');
assert(playerSrc.includes('course-progress-track'), 'Course rail renders a progress bar');
assert(!/\$\s?\d|\bVIP\b|per week|a week/i.test(playerSrc), 'Course Player carries no VIP or pricing copy');
assert(vaultCss.includes('.course-resource-card') && vaultCss.includes('.course-progress-fill'), 'css/vault.css styles resource cards and progress bar');
assert(/@media \(max-width: 520px\)[\s\S]*\.course-resource-open[\s\S]*grid-column: 1 \/ -1/.test(vaultCss), 'resource action wraps full width at 375px');
// WBR-519 fixes stay intact
assert(vaultJs.includes('VAULT_RECOVERY_LINKS') && vaultJs.includes("link.href !== '/vault'"), 'WBR-519 recovery links and zero-book shelf guard preserved');

// Behavior: bookShelfSlugFromUrl accepts only Studio /vault?book= links with plain slugs
{
  const fnSrc = vaultJs.slice(vaultJs.indexOf('const BOOK_SHELF_HOSTS'), vaultJs.indexOf('function lessonResourceList('));
  const window = { location: { origin: 'https://studio.coloradomastermind.com' } };
  const fn = new Function('window', fnSrc + '\nreturn bookShelfSlugFromUrl;')(window);
  assert.equal(fn('https://studio.coloradomastermind.com/vault?book=ez-8-steps'), 'ez-8-steps');
  assert.equal(fn('/vault?book=IDK-WTF-IM-DOING'), 'idk-wtf-im-doing');
  assert.equal(fn('https://evil.example.com/vault?book=ez-8-steps'), null);
  assert.equal(fn('https://studio.coloradomastermind.com/admin?book=ez-8-steps'), null);
  assert.equal(fn('https://studio.coloradomastermind.com/vault?book=../x'), null);
  assert.equal(fn('https://designrr.s3.amazonaws.com/a.pdf'), null);
}

// 6e. WBR-509: broken course and book covers fall back once to Studio artwork
{
  const start = vaultJs.indexOf('const VAULT_COURSE_COVER_FALLBACK');
  const end = vaultJs.indexOf('function renderBookShelf(');
  assert(start > 0 && end > start, 'cover fallback helpers present before renderBookShelf');
  const src = vaultJs.slice(start, end);
  assert(!/\.innerHTML\s*=/.test(src), 'cover fallback never assigns innerHTML');
  assert(!/onerror\s*=/i.test(src + vaultJs.replace(/addEventListener\('error'/g, '')), 'no inline onerror attributes anywhere in js/vault.js');
  assert(src.includes("img.addEventListener('error', handleVaultCoverError);"), 'cover fallback uses addEventListener');
  assert(src.includes("'/assets/eee/vault.png'") && src.includes("'/assets/covers/library-book-cover.png'"), 'fallback artwork paths');
  const renderBooks = vaultJs.slice(vaultJs.indexOf('function renderBookShelf('), vaultJs.indexOf('function usesWebFallback('));
  const renderCourses = vaultJs.slice(vaultJs.indexOf('function renderClassroom('), vaultJs.indexOf('async function loadCourses('));
  assert(renderBooks.includes('attachVaultCoverFallbacks(grid);'), 'Book Shelf attaches cover fallbacks after render');
  assert(renderCourses.includes('attachVaultCoverFallbacks(grid);'), 'Classroom attaches cover fallbacks after render');
  for (const asset of ['assets/eee/vault.png', 'assets/covers/library-book-cover.png']) {
    assert(fs.existsSync(path.join(root, asset)), `fallback artwork exists: ${asset}`);
  }

  // Behaviour with a minimal fake DOM: a 404 cover swaps once, never loops.
  const makeImg = (src, inCourse, opts = {}) => {
    const listeners = new Set();
    const attrs = { src };
    const img = {
      dataset: {},
      complete: Boolean(opts.complete),
      naturalWidth: opts.naturalWidth ?? 0,
      sets: 0,
      getAttribute: name => attrs[name],
      setAttribute: (name, value) => { attrs[name] = value; img.sets += 1; },
      closest: sel => (sel === '.course-card-cover' && inCourse ? {} : null),
      addEventListener: (type, fn) => { if (type === 'error') listeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === 'error') listeners.delete(fn); },
      fail: () => [...listeners].forEach(fn => fn({ currentTarget: img })),
      listenerCount: () => listeners.size,
    };
    return img;
  };
  const attach = new Function(src + '\nreturn attachVaultCoverFallbacks;')();
  const course = makeImg('https://cdn.example.com/missing-course.png', true);
  const book = makeImg('https://cdn.example.com/missing-book.png', false);
  const healthy = makeImg('/assets/covers/ok.png', false, { complete: true, naturalWidth: 640 });
  const alreadyBroken = makeImg('https://cdn.example.com/gone.png', true, { complete: true, naturalWidth: 0 });
  let selector = '';
  const container = { querySelectorAll: sel => { selector = sel; return [course, book, healthy, alreadyBroken]; } };
  attach(container);
  assert.equal(selector, '.book-card-cover img, .course-card-cover img', 'targets book and course card covers');
  assert.equal(healthy.getAttribute('src'), '/assets/covers/ok.png', 'healthy cover untouched');
  assert.equal(alreadyBroken.getAttribute('src'), '/assets/eee/vault.png', 'cover that failed before attach still recovers');
  course.fail();
  book.fail();
  assert.equal(course.getAttribute('src'), '/assets/eee/vault.png', 'broken course cover falls back to vault artwork');
  assert.equal(book.getAttribute('src'), '/assets/covers/library-book-cover.png', 'broken book cover falls back to library artwork');
  course.fail();
  book.fail();
  assert.equal(course.sets, 1, 'course fallback applied exactly once even if fallback also fails');
  assert.equal(book.sets, 1, 'book fallback applied exactly once even if fallback also fails');
  assert.equal(course.listenerCount(), 0, 'error listener removed after fallback');
  attach(container);
  assert.equal(course.listenerCount(), 0, 're-attaching does not rewatch a recovered cover');
  const fallbackFails = makeImg('/assets/eee/vault.png', true);
  attach({ querySelectorAll: () => [fallbackFails] });
  fallbackFails.fail();
  assert.equal(fallbackFails.sets, 0, 'a failing fallback is not reassigned to itself');
}

// 7. Zero em dashes across all touched files
for (const [name, content] of [
  ['docs/library/inventory-2026-11-19.md', inventory],
  ['docs/library/och-courses-2026-11-28.md', ochCoursesDoc],
  ['supabase_migrations/2026-11-20-solution-vault-classroom.sql', migration],
  ['supabase_migrations/2026-11-29-classroom-vip-vault-sample.sql', vipMigration],
  ['supabase_migrations/2026-11-29-classroom-och-courses.sql', ochMigration],
  ['supabase_migrations/2026-12-08-classroom-lesson5-and-bundle-cleanup.sql', cleanupSql],
  ['assets/vault/samples/vip-vault-course.json', JSON.stringify(vipSample)],
  ['assets/vault/samples/och-courses-preview.json', JSON.stringify(ochPreview)],
  ['api/_hub/vault.html', vaultHtml],
  ['css/vault.css', vaultCss],
  ['js/vault.js', vaultJs],
  ['index.html', indexHtml],
  ['js/studio.js', studioJs]
]) {
  assert(!content.includes('\u2014'), `Em dash found in ${name}`);
}

console.log('Solution Vault Classroom checks passed.');
