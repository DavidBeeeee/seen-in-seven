// WBR-500 WBR-502: every OnlineCourseHost-served book on the Library shelf is
// its original PDF, read page by page, with a cover, and the reader turns
// pages by swipe as well as by button and arrow key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

const sql = read('supabase_migrations', '2026-11-29-library-pdf-books.sql');
const books = {
  'idk-wtf-im-doing': 29, 'mastermind-action-document': 4, 'ez-8-steps': 11,
  'goal-setting-workbook': 10, 'evening-reflection-guide': 1, 'content-toolkit': 30, 'six-fix': 9,
};
for (const [slug, pages] of Object.entries(books)) {
  assert.ok(sql.includes("'" + slug + '/v'), slug + ' points at a stored PDF under its own slug folder');
  assert.ok(new RegExp(slug + "/v\\d/[^']+\\.pdf', \\d, " + pages + ',|page_count = ' + pages + ',').test(sql), slug + ' records ' + pages + ' pages');
  if (slug !== 'idk-wtf-im-doing') assert.ok(fs.existsSync(path.join(root, 'assets', 'vault', slug + '-cover.jpg')), slug + ' has a committed cover');
}
const cleanup = read('supabase_migrations', '2026-11-29-library-shelf-cleanup.sql');
for (const cover of ['ez-8-steps-cover-3d.png', 'six-fix-cover-3d.png', 'content-toolkit-cover-3d.jpg']) {
  assert.ok(cleanup.includes('/assets/vault/' + cover) && fs.existsSync(path.join(root, 'assets', 'vault', cover)), cover + ' is committed and used');
}
assert.ok(!/delete from|revoked/i.test(cleanup), 'cleanup retires rows and never strips a grant');
for (const slug of ['ez-8-steps', 'idkwtf-media-kit', 'vip-vault', '7-videos-in-7-days', 'exit-escalator-engine', 'one-month-unlimited-teamwork', 'evening-reflection-guide', 'what-to-post', 'content-strategy-worksheet', 'sample-web-book', 'filming-video-shorts-guide', 'hooks-and-cta-scripts']) {
  assert.ok(cleanup.includes("'" + slug + "'"), slug + ' is taken out');
}
assert.ok(!/download_enabled = true|, true, \d+, '\[\]'/.test(sql), 'no new book offers a download');
for (const rejected of ['what-to-post', 'content-strategy-worksheet', 'social-media-reply-strategy', 'filming-video-shorts-guide', 'hooks-and-cta-scripts']) {
  assert.ok(!sql.includes("'" + rejected + "'"), rejected + ' stays untouched and unpublished');
}
assert.ok(!/delete from|status = 'revoked'|revoked_at =/i.test(sql), 'the migration never strips a grant');
assert.ok(/source_ref\)\s*select[\s\S]*momentum-hub-test@ancientcosmic\.com/.test(sql), 'new grants go to the test member only');

const js = read('js', 'vault.js');
assert.ok(/addEventListener\('touchend'[\s\S]{0,900}goToPdfPage\(currentPdfPage \+ \(dx < 0 \? 1 : -1\)\)/.test(js), 'a sideways swipe turns the page');
assert.ok(/pansSideways/.test(js), 'a zoomed page pans instead of turning');
assert.ok(/prevBtn\.disabled = num <= 1/.test(js) && /nextBtn\.disabled = num >= pdfDoc\.numPages/.test(js), 'turn buttons stop at the first and last page');
assert.ok(/pdfScale = Math\.max\(0\.4, Math\.min\(PDF_MAX_SCALE, width \/ page\.getViewport/.test(js) && !/availableHeight/.test(js), 'Fit fills the width, never shrinks a page to the window height (WBR-567)');
assert.ok(/pdfFit\.addEventListener\('click', \(\) => applyPdfFit\('width'\)\)/.test(js), 'the Fit button uses the full width');
const html = read('api', '_hub', 'vault.html');
for (const id of ['pdf-side-prev', 'pdf-side-next', 'pdf-foot-prev', 'pdf-foot-next']) assert.ok(html.includes('id="' + id + '"') && js.includes("'" + id + "'"), id + ' turns the page');
assert.ok(!/\.pdf-page \{[^}]*max-width/.test(read('css', 'vault.css')), 'zoom can go wider than the screen');
assert.ok(/getDocument\(\{ url \}\)/.test(js) && /signedBookUrl\(book, false\)/.test(js), 'reading uses a short-lived signed URL, never a download');

console.log('PASS check-library-pdf-books: 7 OCH books as original PDFs with covers and page counts, no downloads, grants kept, swipe and bounded page turns.');

// David, 2026-11-29: the 2024 Canva workbook is the correct Goal Setting version.
const goal = read('supabase_migrations', '2026-11-29-goal-setting-workbook-2024.sql');
assert.ok(/page_count = 11/.test(goal) && /previous_content_path = content_path/.test(goal), 'Goal Setting moves to the 11-page 2024 workbook and keeps the old file restorable');
assert.ok(fs.existsSync(path.join(root, 'assets', 'vault', 'goal-setting-workbook-2024-cover.jpg')), 'the 2024 workbook has its cover');

// David, 2026-11-29: a Worksheets shelf below the Books, holding the Goal
// Setting Workbook and the Social Media Reply Strategy.
const sheets = read('supabase_migrations', '2026-11-29-library-worksheets-shelf.sql');
assert.ok(/shelf in \('books', 'worksheets'\)/.test(sheets) && /'shelf', b\.shelf/.test(sheets), 'books carry a shelf and the shelf RPC returns it');
assert.ok(/'goal-setting-workbook', 'social-media-reply-strategy'/.test(sheets), 'Goal Setting and Reply Strategy move to Worksheets');
assert.ok(/book\.shelf === 'worksheets'/.test(js) && /shelfHeading\('Worksheets'\)/.test(js), 'the shelf renders a Worksheets section');
assert.ok(/isWorksheet \? 'Worksheet'/.test(js), 'worksheet cards say Worksheet');

// WBR-464: each free guide closes with its own box under the page buttons, on its last page only.
const guides = ['ez-8-steps', 'six-fix', 'content-toolkit'];
assert.deepEqual([...html.matchAll(/data-end-of-book="([^"]+)"/g)].map(m => m[1]), guides, 'the three free guides carry a closing box, and no other book does');
for (const slug of guides) {
  const end = html.match(new RegExp(`<aside[^>]*data-end-of-book="${slug}"[^>]*hidden>[\\s\\S]*?</aside>`))?.[0];
  assert.ok(end && html.indexOf(end) > html.indexOf('id="pdf-foot-next"'), `${slug}: the box starts hidden and sits after the page buttons`);
  assert.ok(/href="https:\/\/content\.coloradomastermind\.com\/goatedspecial" target="_blank" rel="noopener"/.test(end) && !/\$|\u2014/.test(end), `${slug}: it opens GOATED in a new tab and names no price`);
}
// GOATED is a paid offer, so this box never offers to do the reader's credit work for them.
assert.ok(!/credit task|money task/i.test(html), 'the credit guide box points at a project, not at credit work');
// EZ 8 Steps already invites readers to Book a Call on its last page, so the box under it never offers a call too.
assert.ok(!/private call/i.test(html.match(/<aside[^>]*data-end-of-book="ez-8-steps"[\s\S]*?<\/aside>/)[0]), 'the EZ 8 Steps box offers to finish a task, not a second call');
assert.ok(/endOfBook === activeBook\.slug && num >= pdfDoc\.numPages/.test(js), 'it shows on that book\'s last page only');
assert.ok(/\.pdf-end\[hidden\] \{ display: none; \}/.test(read('css', 'vault.css')), 'hidden really hides it');
