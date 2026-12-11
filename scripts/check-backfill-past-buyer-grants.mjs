#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reconcile, parseCSV, normalizeProviderCSV, privateRollbackKey } from './backfill-past-buyer-grants.mjs';

const asOf = '2026-12-10T12:00:00.000Z';
const email = 'Reader+keep@example.invalid';
const source = { status: 'paid', email, offer_id: 'pack-a', paid_at: '2026-12-09T12:00:00Z', livemode: true };
const accounts = [{ id: 'fixture-reader-private', email: ' reader+keep@EXAMPLE.INVALID ' }];
const mappings = ['stripe', 'systeme', 'och'].map(provider => ({ provider, offer_id: 'pack-a', kind: 'book', resource: 'content-toolkit' }));
const stripe = { ...source, transaction_id: 'pi_private_candidate' };
const mirror = { ...source, transaction_id: 'private-systeme-order', payment_intent_id: stripe.transaction_id };
const state = { asOf, accounts, mappings, grants: [], exports: { stripe: [stripe], systeme: [mirror] } };
const report = reconcile(state);
assert.deepEqual(report, reconcile(state), 'same fixed snapshot returns identical aggregate');
assert.equal(report.counts.proposed, 1);
assert.equal(report.counts.groups, 1);
assert.equal(report.counts.duplicateRows, 1);
assert.deepEqual(report.coverage, { stripe: 'supplied', systeme: 'supplied', och: 'unknown' });
assert.deepEqual(reconcile({ ...state, exports: { stripe: [stripe, stripe], systeme: [mirror] } }).counts.proposed, 1);
assert.equal(reconcile({ ...state, exports: { stripe: [stripe], systeme: [{ ...mirror, status: 'refunded' }] } }).counts.excludedGroups, 1);
assert.equal(reconcile({ ...state, exports: { stripe: [stripe], systeme: [{ ...mirror, amount_refunded: '2.50' }] } }).counts.proposed, 0);
assert.equal(reconcile({ ...state, exports: { stripe: [{ ...stripe, disputed: true }] } }).counts.proposed, 0);
assert.equal(reconcile({ ...state, exports: { stripe: [{ ...stripe, livemode: false }] } }).counts.proposed, 0);
assert.equal(reconcile({ ...state, exports: { stripe: [{ ...stripe, offer_id: 'unapproved' }] } }).counts.unmappedRows, 1);
assert.equal(reconcile({ ...state, accounts: [{ id: 'other', email: 'reader@example.invalid' }] }).counts.unmatchedGroups, 1);
assert.equal(reconcile({ ...state, accounts: [...accounts, { id: 'other', email }] }).counts.ambiguousGroups, 1);
assert.equal(reconcile({ ...state, exports: { stripe: [stripe], systeme: [{ ...mirror, email: 'changed@example.invalid' }] } }).counts.ambiguousGroups, 1);
const manual = { user_id: accounts[0].id, kind: 'book', resource: 'content-toolkit', status: 'active', source_kind: 'admin', source_ref: 'admin:manual' };
const grants = Object.freeze([Object.freeze(manual)]);
const existing = reconcile({ ...state, grants });
assert.equal(existing.counts.proposed, 0);
assert.equal(existing.counts.alreadyCovered, 1);
assert.equal(grants[0].source_ref, 'admin:manual');
assert.equal(reconcile({ ...state, grants: [{ ...manual, expires_at: '2026-12-09T10:00:00Z' }] }).counts.proposed, 1);
assert.deepEqual(parseCSV('\uFEFFOffer ID,Email,Note\r\npack-a,"someone@example.invalid","Quoted, really ""quoted""\nnext line"'), [
  { offer_id: 'pack-a', email: 'someone@example.invalid', note: 'Quoted, really "quoted"\nnext line' },
]);
assert.throws(() => parseCSV('x,x\n1,2'), /duplicate/);
const rawStripe = '\uFEFF Customer Email , Created date (UTC) , PaymentIntent ID , Price ID , Status , Amount Refunded\r\n' +
  [email, '2026-12-09 12:00:00', stripe.transaction_id, 'pack-a', 'Paid', '0.00'].join(',');
const rawSysteme = 'Contact email,Payment Date (UTC),Order Number,Pricing Plan ID,Payment Status,PaymentIntent ID,Is Disputed\n' +
  [email, '2026-12-09 12:00:00', mirror.transaction_id, 'pack-a', 'Settled', stripe.transaction_id, 'false'].join(',');
const rawOCH = 'Student Email,Payment Date (UTC),Order ID,Course ID,Order Status,Refunded Amount\n' +
  [email, '2026-12-09 12:00:00', 'och-private-id', 'pack-a', 'Paid', '0'].join(',');
assert.throws(() => normalizeProviderCSV('stripe', rawStripe), /live mode/);
assert.throws(() => normalizeProviderCSV('stripe', rawStripe.replace('Price ID', 'Amount'), { stripeLiveExport: true }), /exact offer ID/);
assert.throws(() => normalizeProviderCSV('och', 'Mystery,Lots\n'), /incomplete och CSV headers/);
assert.throws(() => normalizeProviderCSV('och', rawOCH.replace('Course ID', 'Course ID,Product ID').replace('pack-a,Paid', 'pack-a,pack-b,Paid')), /Conflicting aliases/);
const rows = {
  stripe: normalizeProviderCSV('stripe', rawStripe, { stripeLiveExport: true }),
  systeme: normalizeProviderCSV('systeme', rawSysteme),
  och: normalizeProviderCSV('och', rawOCH),
};
assert.equal(rows.stripe[0].created_at, '2026-12-09T12:00:00Z');
assert.equal(rows.och[0].offer_id, 'pack-a');
assert.equal(reconcile({ ...state, exports: rows }).counts.proposed, 1);
assert.equal(reconcile({ ...state, exports: rows }).counts.groups, 2);
const disputedSysteme = normalizeProviderCSV('systeme', rawSysteme.replace(/false$/, 'true'));
assert.equal(reconcile({ ...state, exports: { stripe: rows.stripe, systeme: disputedSysteme } }).counts.proposed, 0);
const refundedOCH = normalizeProviderCSV('och', rawOCH.replace(/Paid,0$/, 'Paid,7.25'));
assert.equal(reconcile({ ...state, exports: { och: refundedOCH } }).counts.proposed, 0);
const explicitTestMode = normalizeProviderCSV('stripe', rawStripe.replace('Amount Refunded', 'Amount Refunded,Live Mode') + ',false', { stripeLiveExport: true });
assert.equal(reconcile({ ...state, exports: { stripe: explicitTestMode } }).counts.proposed, 0);
assert.match(privateRollbackKey('fixture-batch', 'private-grant'), /^past-buyer:fixture-batch:[a-f0-9]{64}$/);
assert.throws(() => privateRollbackKey('bad key', 'private-grant'));

const tmp = mkdtempSync(join(tmpdir(), 'buyer-grant-fixtures-'));
try {
  const cli = new URL('./backfill-past-buyer-grants.mjs', import.meta.url).pathname;
  const fixture = (name, data) => { const file = join(tmp, name); writeFileSync(file, data, { mode: 0o600 }); return file; };
  const args = ['--as-of', asOf,
    '--accounts', fixture('accounts.json', JSON.stringify(accounts)),
    '--grants', fixture('grants.json', '[]'),
    '--map', fixture('map.json', JSON.stringify(mappings)),
    '--stripe', fixture('stripe.json', JSON.stringify([stripe])),
    '--systeme', fixture('systeme.csv', 'Status,Email,Offer ID,Paid At,Transaction ID,Payment Intent ID\n' +
      [mirror.status, mirror.email, mirror.offer_id, mirror.paid_at, mirror.transaction_id, mirror.payment_intent_id].join(','))];
  const stdout = execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout), report);
  for (const privateValue of [email, accounts[0].id, stripe.transaction_id, mirror.transaction_id]) assert(!stdout.includes(privateValue));
  assert.throws(() => execFileSync(process.execPath, [cli, '--apply', ...args], { stdio: 'pipe' }), /Live apply is not enabled/);
  const rawArgs = [...args.slice(0, -4), '--stripe', fixture('stripe-headers.csv', rawStripe), '--stripe-live-export',
    '--systeme', fixture('systeme-headers.csv', rawSysteme), '--och', fixture('och-headers.csv', rawOCH)];
  const rawOutput = execFileSync(process.execPath, [cli, ...rawArgs], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(rawOutput), reconcile({ ...state, exports: rows }));
  for (const privateValue of [email, stripe.transaction_id, 'och-private-id']) assert(!rawOutput.includes(privateValue));
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log('Past-buyer dry run: cross-provider deduplication, fixed cutoff, refunds, disputes, exact matches, existing manual grant, no PII, and apply refusal verified.');
