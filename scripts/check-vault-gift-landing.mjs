// Solution Vault Device-Independent Gift Landing Verification Gate (WBR-445)
//
// Verifies:
// 1. Plain sign-in emailRedirectTo is origin + '/'; a waiting local page is added as ?next= (WBR-464)
// 2. Fast path: localStorage studio_next_v1 takes precedence when present
// 3. Device-independent path:
//    - Retired by WBR-535: a signed-in member is never auto-sent to a new
//      book; the Vault shows a gold dot on new access instead
// 4. Zero em dashes across all code and copy

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const studioJs = readFileSync(join(root, 'js', 'studio.js'), 'utf8');

console.log('--- Checking Solution Vault Device-Independent Gift Landing (WBR-445) ---');

// 1. Redirect URL safety
console.log('1. Verifying emailRedirectTo safety...');
assert.match(studioJs, /return window\.location\.origin \+ '\/' \+ \(path \? '\?next=' \+ encodeURIComponent\(path\) : ''\);/, 'plain sign-in returns to origin + /; only a saved local page is added');
assert.equal(studioJs.split('emailRedirectTo: ').length, studioJs.split('emailRedirectTo: emailReturnUrl()').length, 'every emailed link uses the one safe address builder');
assert.ok(!studioJs.includes('emailRedirectTo: window.location.origin + next'), 'does not construct redirect from unverified params');
console.log('PASS: emailRedirectTo verified.');

// 2-5. WBR-535 (David, 2026-12-12): sign-in no longer jumps a member into a
// newly gifted book. The fast ?next= path stays; the device-independent
// redirect is gone, and the Vault marks new access with a gold dot instead.
console.log('2. Verifying sign-in does not auto-navigate to new access (WBR-535)...');
assert.ok(studioJs.includes('followStudioNext()'), 'explicit ?next= fast path still exists');
assert.ok(!studioJs.includes('findNewestUnopenedGiftBook'), 'no device-independent gift redirect');
assert.ok(!/location\.replace\('\/vault\?book='/.test(studioJs), 'sign-in never replaces location with a new book');
const vaultJs = readFileSync(join(root, 'js', 'vault.js'), 'utf8');
assert.match(vaultJs, /if \(booksState === 'ready'\) refreshVaultNewAccess\(\)/, 'Vault computes new access after each successful Book Shelf load or retry');
assert.match(vaultJs, /if \(coursesState === 'ready'\) refreshVaultNewAccess\(\)/, 'Vault computes new access after each successful Classroom load');
assert.match(vaultJs, /function openBook\(book\) \{\n  markVaultItemOpened\('book'/, 'opening a book clears its dot');
assert.match(vaultJs, /function openCourse\(course\) \{\n  markVaultItemOpened\('course'/, 'opening a course clears its dot');
const vaultHtml = readFileSync(join(root, 'api', '_hub', 'vault.html'), 'utf8');
assert.ok(vaultHtml.indexOf('/js/vault-new-access.js') !== -1 && vaultHtml.indexOf('/js/vault-new-access.js') < vaultHtml.indexOf('/js/vault.js'), 'new-access helper loads before vault.js');
console.log('PASS: no auto-navigation; gold dot wired.');

// 6. Zero em dashes
console.log('6. Verifying zero em dashes in studio.js...');
const emDashCount = (studioJs.match(/\u2014/g) || []).length;
assert.equal(emDashCount, 0, 'zero em dashes in studio.js');
console.log('PASS: zero em dashes verified.');

console.log('\nALL VAULT GIFT LANDING CHECKS PASSED');
