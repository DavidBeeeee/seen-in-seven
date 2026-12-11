#!/usr/bin/env node
// WBR-503: offline reconciliation only. Keep source exports out of the repository.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const providers = ['stripe', 'systeme', 'och'];
const permitted = {
  stripe: new Set(['paid', 'succeeded']),
  systeme: new Set(['paid', 'succeeded', 'settled']),
  och: new Set(['paid', 'succeeded', 'settled']),
};
const excluded = new Set(['failed', 'disputed', 'chargeback', 'refunded', 'partially_refunded', 'reversed', 'canceled', 'cancelled', 'unpaid', 'void', 'test', 'free', 'trial']);
const clean = value => typeof value === 'string' ? value.trim() : '';
const emailKey = value => clean(value).toLowerCase();
const lower = value => clean(value).toLowerCase();
const isTrue = v => v === true || /^(?:true|yes|1)$/i.test(clean(v));
const isFalse = v => v === false || /^(?:false|no|0)$/i.test(clean(v));
const isEmail = v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const fields = (...values) => JSON.stringify(values);

function csvDocument(source) {
  const text = source.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false, closed = false;
  for (let i = 0; i <= text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === undefined) throw new Error('Unterminated quoted export field.');
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') { quoted = false; closed = true; }
      else cell += ch;
    } else if (ch === ',' || ch === '\n' || ch === '\r' || ch === undefined) {
      row.push(cell); cell = ''; closed = false;
      if (ch !== ',') {
        if (row.some(v => v !== '')) rows.push(row);
        row = [];
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
      }
    } else {
      if (closed || (ch === '"' && cell)) throw new Error('Malformed CSV quoting.');
      if (ch === '"') quoted = true;
      else cell += ch;
    }
  }
  const [header = [], ...data] = rows;
  const keys = header.map(v => v.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  if (keys.some(k => !k) || new Set(keys).size !== keys.length) throw new Error('Invalid or duplicate CSV columns.');
  const records = data.map(values => {
    if (values.length !== keys.length) throw new Error('An export row has a different field count from its header.');
    return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
  });
  return { keys, records };
}

export const parseCSV = source => csvDocument(source).records;

const commonHeaders = {
  email: ['customer_email', 'buyer_email', 'student_email', 'contact_email', 'email_address'],
  status: ['payment_status', 'order_status', 'transaction_status'],
  paid_at: ['payment_date_utc', 'paid_at_utc', 'payment_date'],
  created_at: ['created_date_utc', 'created_at_utc'],
  transaction_id: ['transaction_reference'],
  event_id: ['eventid'],
  order_id: ['order_number', 'orderid'],
  payment_intent_id: ['paymentintent_id', 'payment_intent'],
  charge_id: ['chargeid', 'stripe_charge_id'],
  processor_transaction_id: ['processor_transaction_reference'],
  processor_event_id: ['processor_event_reference'],
  refunded: ['is_refunded'], disputed: ['is_disputed', 'chargeback'],
  amount_refunded: ['refunded_amount'], livemode: ['live_mode', 'is_live'],
};
const providerHeaders = {
  stripe: { offer_id: ['price_id', 'stripe_price_id'] },
  systeme: { offer_id: ['price_plan_id', 'pricing_plan_id', 'systeme_price_plan_id'] },
  och: { offer_id: ['course_id', 'product_id', 'onlinecoursehost_course_id'] },
};
const identityHeaders = ['transaction_id', 'event_id', 'order_id', 'payment_intent_id', 'charge_id', 'processor_transaction_id', 'processor_event_id'];

export function normalizeProviderCSV(provider, source, { stripeLiveExport = false } = {}) {
  if (!providers.includes(provider)) throw new Error('Unrecognized export provider.');
  const { keys, records } = csvDocument(source);
  const selected = Object.fromEntries(Object.entries({ ...commonHeaders, ...providerHeaders[provider] })
    .map(([target, aliases]) => [target, [target, ...aliases].filter(key => keys.includes(key))]));
  const has = key => selected[key]?.length > 0;
  if (!['email', 'status', 'offer_id'].every(has) || !['paid_at', 'created_at'].some(has) || !identityHeaders.some(has)) {
    throw new Error(`Unrecognized or incomplete ${provider} CSV headers. Require buyer email, payment status, exact offer ID, dated payment, and a stable source ID. A payments export without an offer ID must be matched to exact line items privately first.`);
  }
  if (provider === 'stripe' && !has('livemode') && !stripeLiveExport) {
    throw new Error('Stripe CSV must specify live mode or be explicitly attested with --stripe-live-export.');
  }
  return records.map(row => {
    const normalized = {};
    for (const [field, matches] of Object.entries(selected)) {
      const values = matches.map(key => {
        let value = clean(row[key]);
        if (key.endsWith('_utc') && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value)) {
          value = value.replace(' ', 'T') + 'Z';
        }
        return value;
      }).filter(Boolean);
      if (new Set(values).size > 1) throw new Error(`Conflicting aliases for ${provider} ${field}; no counts produced.`);
      if (values.length) normalized[field] = values[0];
    }
    if (provider === 'stripe' && !has('livemode') && stripeLiveExport) normalized.livemode = true;
    return normalized;
  });
}

function input(file, provider, stripeLiveExport) {
  const text = readFileSync(file, 'utf8');
  const rows = /\.csv$/i.test(file)
    ? (provider ? normalizeProviderCSV(provider, text, { stripeLiveExport }) : parseCSV(text))
    : JSON.parse(text);
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('Each input must be an array of object rows or a CSV with a header.');
  }
  return rows;
}

function paymentKeys(row) {
  const result = [];
  for (const [kind, value] of [
    ['intent', row.payment_intent_id], ['charge', row.charge_id],
    ['processor-transaction', row.processor_transaction_id], ['processor-event', row.processor_event_id],
  ]) {
    if (clean(value)) result.push(fields(kind, clean(value)));
  }
  // Some normalized exports supply a Stripe identifier in the transaction column.
  const transaction = clean(row.transaction_id);
  if (/^pi_[a-zA-Z0-9_]+$/.test(transaction)) result.push(fields('intent', transaction));
  if (/^ch_[a-zA-Z0-9_]+$/.test(transaction)) result.push(fields('charge', transaction));
  for (const key of ['transaction_id', 'event_id', 'order_id']) {
    if (clean(row[key])) result.push(fields(row.provider, key, clean(row[key])));
  }
  return [...new Set(result)];
}
function unsafe(row) {
  return excluded.has(lower(row.status).replace(/[- ]/g, '_'))
    || isTrue(row.refunded) || isTrue(row.disputed)
    || (row.amount_refunded != null && clean(String(row.amount_refunded)) !== '' && Number(row.amount_refunded) !== 0);
}
function paid(row) {
  const live = row.livemode ?? row.live_mode;
  return permitted[row.provider].has(lower(row.status)) && !unsafe(row) && !isTrue(row.test)
    && !isFalse(live) && (row.provider !== 'stripe' || isTrue(live));
}
function targetKey(kind, resource) { return fields(kind, resource); }

export function reconcile({ exports = {}, accounts = [], grants = [], mappings = [], asOf }) {
  const cutoff = Date.parse(asOf);
  if (typeof asOf !== 'string' || !/^\d{4}-\d\d-\d\dT.*Z$/.test(asOf) || !Number.isFinite(cutoff)) {
    throw new Error('Provide a fixed UTC snapshot with --as-of.');
  }
  const counts = {
    sourceRows: 0, groups: 0, duplicateRows: 0, excludedGroups: 0, unverifiedRows: 0, unmappedRows: 0,
    missingSourceKeyRows: 0, unmatchedGroups: 0, ambiguousGroups: 0, alreadyCovered: 0, proposed: 0,
  };
  const coverage = Object.fromEntries(providers.map(p => [p, Array.isArray(exports[p]) ? 'supplied' : 'unknown']));
  const offerMap = new Map();
  for (const m of mappings) {
    const offer = clean(m.offer_id), kind = lower(m.kind), resource = clean(m.resource);
    if (!providers.includes(m.provider) || !offer || !['book', 'course', 'app'].includes(kind)
        || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(resource)) throw new Error('Invalid approved offer mapping.');
    const id = fields(m.provider, offer);
    if (!offerMap.has(id)) offerMap.set(id, new Map());
    offerMap.get(id).set(targetKey(kind, resource), { kind, resource });
  }
  const people = new Map();
  for (const row of accounts) {
    const key = emailKey(row.email), id = clean(row.id ?? row.user_id);
    if (!isEmail(key) || !id) continue;
    if (!people.has(key)) people.set(key, new Set());
    people.get(key).add(id);
  }
  const covered = new Set(grants.filter(g => lower(g.status) === 'active'
    && (g.expires_at == null || g.expires_at === '' || Date.parse(g.expires_at) > cutoff))
    .map(g => fields(clean(g.user_id), lower(g.kind), clean(g.resource))));
  const rows = providers.flatMap(provider => (exports[provider] ?? []).map(row => ({ ...row, provider })));
  const parent = rows.map((_, i) => i);
  const root = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const first = new Map();
  const keys = rows.map(paymentKeys);
  keys.forEach((group, i) => group.forEach(key => {
    if (!first.has(key)) first.set(key, i);
    else parent[root(i)] = root(first.get(key));
  }));
  const groups = new Map();
  counts.sourceRows = rows.length;
  rows.forEach((row, i) => {
    if (!keys[i].length) { counts.missingSourceKeyRows += 1; return; }
    const id = root(i);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  });
  counts.groups = groups.size;
  const proposals = new Set();
  for (const group of groups.values()) {
    if (group.some(unsafe)) { counts.excludedGroups += 1; continue; }
    const byTarget = new Map();
    const provenEmails = new Set();
    for (const row of group) {
      const timestamp = Date.parse(row.paid_at ?? row.created_at ?? '');
      if (!paid(row) || !Number.isFinite(timestamp) || timestamp > cutoff) { counts.unverifiedRows += 1; continue; }
      const mapped = offerMap.get(fields(row.provider, clean(row.offer_id)));
      if (!mapped) { counts.unmappedRows += 1; continue; }
      const email = emailKey(row.email);
      if (!isEmail(email)) { counts.unverifiedRows += 1; continue; }
      provenEmails.add(email);
      for (const [target, value] of mapped) {
        if (!byTarget.has(target)) byTarget.set(target, { ...value, sightings: 0 });
        byTarget.get(target).sightings += 1;
      }
    }
    if (!byTarget.size) continue;
    const emails = new Set(group.map(row => emailKey(row.email)).filter(isEmail));
    if (emails.size > 1) { counts.ambiguousGroups += 1; continue; }
    const ids = people.get([...provenEmails][0]);
    if (!ids?.size) { counts.unmatchedGroups += 1; continue; }
    if (ids.size !== 1) { counts.ambiguousGroups += 1; continue; }
    const user = [...ids][0];
    for (const { kind, resource, sightings } of byTarget.values()) {
      counts.duplicateRows += sightings - 1;
      const grant = fields(user, kind, resource);
      if (covered.has(grant)) { counts.alreadyCovered += 1; continue; }
      if (proposals.has(grant)) counts.duplicateRows += 1;
      proposals.add(grant);
    }
  }
  counts.proposed = proposals.size;
  return { mode: 'dry-run', asOf, coverage, counts, applied: 0, emailsSent: 0, webhooksReplayed: 0,
    rollbackKeyTemplate: 'past-buyer:<approved-batch-id>:<sha256-of-private-grant-key>' };
}

export function privateRollbackKey(batchId, grantKey) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(batchId)) throw new Error('Use an explicit approved batch identifier.');
  return 'past-buyer:' + batchId + ':' + createHash('sha256').update(String(grantKey)).digest('hex');
}

function main(args) {
  if (args.includes('--help')) {
    console.log('Usage: node scripts/backfill-past-buyer-grants.mjs --as-of <UTC ISO> --accounts <JSON|CSV> --grants <JSON|CSV> --map <JSON|CSV> [--stripe <JSON|CSV>] [--stripe-live-export] [--systeme <JSON|CSV>] [--och <JSON|CSV>]\nProvider CSV headers are mapped only by documented aliases. Include exact offer IDs and refunds/disputes. Use --stripe-live-export only for an independently confirmed live Stripe export with no mode column; it never overrides a supplied mode. The offer map is provider, offer_id, kind, resource. No writes; --apply refuses.');
    return;
  }
  if (args.includes('--apply')) throw new Error('Live apply is not enabled. Use the reviewed no-send transaction and confirm it against a disposable fixture before integration.');
  const options = new Map();
  const known = new Set(['as-of', 'accounts', 'grants', 'map', ...providers]);
  let stripeLiveExport = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--stripe-live-export') {
      if (stripeLiveExport) throw new Error('Duplicate --stripe-live-export option.');
      stripeLiveExport = true;
      continue;
    }
    const key = args[i].startsWith('--') ? args[i].slice(2) : '';
    if (!known.has(key) || options.has(key) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Invalid or duplicate option; see --help.');
    options.set(key, args[++i]);
  }
  if (!['as-of', 'accounts', 'grants', 'map'].every(k => options.has(k))) throw new Error('Require --as-of, --accounts, --grants and --map.');
  if (stripeLiveExport && !/\.csv$/i.test(options.get('stripe') ?? '')) throw new Error('--stripe-live-export requires a Stripe CSV file.');
  const exports = Object.fromEntries(providers.filter(p => options.has(p)).map(p => [p, input(options.get(p), p, stripeLiveExport)]));
  const report = reconcile({ exports, accounts: input(options.get('accounts')), grants: input(options.get('grants')), mappings: input(options.get('map')), asOf: options.get('as-of') });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    // Do not print input paths, raw rows, or underlying JSON parser excerpts.
    console.error(error instanceof SyntaxError || error.code ? 'Could not read a private import file.' : error.message);
    process.exitCode = 1;
  }
}
