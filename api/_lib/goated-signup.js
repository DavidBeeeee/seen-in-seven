// GOATED page signup (content.coloradomastermind.com/goatedspecial), reached at
// /api/goated-signup through the systeme-webhook dispatcher.
//
// The page posts the email here at the same moment it hands it to Systeme's own
// form, so the book does not depend on Systeme's "Contact tag added" webhook.
// If that event is ever switched on too, receive_book_gift still gives one book
// per person per source.
//
// This route is public and cannot confirm the address with Systeme, so it is
// limited to the least it can do: one free book on an unclaimed profile that
// opens only for whoever signs in with that email, and one email saying so, ever.
// It stores no name, is rate limited per address and per IP, and answers a bare
// yes or no.
//
// The email is David's approved Studio book email. Studio sends it because his
// Systeme account has no verified sender address.
import { createHash } from 'node:crypto';
import { consumeQuota } from './security.js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY
  || process.env.SUPABASE_ANON_KEY
  || 'sb_publishable_v7gCCrxgx2854Q3x-JIptw_66DcZhnH';
const ORIGIN = 'https://content.coloradomastermind.com';
const SOURCE = 'goated_optin';
const MAX_BODY_BYTES = 2048;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new Error('too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function rpc(name, args) {
  const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_secret: process.env.SYSTEME_WEBHOOK_SECRET || '', ...args })
  });
  if (!response.ok) throw new Error(name + ' returned ' + response.status);
  return response.json();
}

async function giveBook(email, eventId) {
  const data = await rpc('receive_book_gift', { p_source_key: SOURCE, p_event_id: eventId, p_email: email });
  if (!data || !data.ok) console.error('GOATED signup: book refused,', data && data.error);
  return data;
}

// The link tags, counted without the address. Anything that isn't a plain short
// label is dropped, so nobody can pass an email or a message through here.
const LABEL = /^[a-z0-9_]{1,40}$/;
export function linkTags(tags) {
  const label = key => {
    const value = String((tags && typeof tags === 'object' && tags[key]) || '').trim().toLowerCase();
    return !value ? 'none' : LABEL.test(value) ? value : 'other';
  };
  return { p_utm_source: label('source'), p_utm_medium: label('medium'), p_utm_campaign: label('campaign'), p_utm_content: label('content') };
}

async function countSource(tags) {
  await rpc('count_book_gift_source', { p_source_key: SOURCE, ...tags });
}

const BOOK_LINK = 'https://studio.coloradomastermind.com/vault?book=idk-wtf-im-doing';
const START_LINK = 'https://content.coloradomastermind.com/goatedstart?from=welcome';
const LINES = [
  "Hey, it's David Bee.",
  'Thanks for taking a look at the GOATED Tiny Challenge. I made you a free profile in my Studio, and your copy of IDK WTF I\'m Doing is already unlocked inside it.',
  ['Open my book', BOOK_LINK],
  "Sign in with this same email address, and it'll open right up.",
  "If an annoying thing is still stuck on your wall, answer five quick questions, and I'll show you how we can get it done:",
  ['Get it off my todo list', START_LINK],
  "And if you have a question, just reply. You'll be talking to me.",
  'David Bee'
];
export const bookEmail = {
  subject: "Your book's waiting for you \u{1F60A}",
  text: LINES.map(line => Array.isArray(line) ? line[0] + ': ' + line[1] : line).join('\n\n'),
  html: '<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#1c2b2d;max-width:560px">' +
    LINES.map(line => Array.isArray(line)
      ? '<p style="margin:0 0 20px"><a href="' + line[1] + '" style="display:inline-block;background:#0b7a78;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px">' + line[0] + '</a></p>'
      : '<p style="margin:0 0 16px">' + line + '</p>').join('') + '</div>'
};

async function sendBookEmail(email, deliveryId) {
  const key = process.env.RESEND_API_KEY || '';
  if (!key) return;
  let status = 'sent', error = null;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': 'goated-book-' + deliveryId },
      body: JSON.stringify({ from: 'David Bee <email@coloradomastermind.com>', reply_to: 'email@davidbee.me', to: [email], ...bookEmail })
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      status = 'failed'; error = data.message || 'Mail route returned ' + response.status;
    }
  } catch (cause) { status = 'failed'; error = cause.message || 'Mail route unreachable.'; }
  if (error) console.error('GOATED book email failed:', error);
  await rpc('record_book_gift_notification', { p_delivery_id: deliveryId, p_status: status, p_error: error });
}

export function createGoatedSignupHandler({ quota = consumeQuota, give = giveBook, notify = sendBookEmail, count = countSource } = {}) {
  return async function goatedSignupHandler(req, res) {
    res.setHeader('Vary', 'Origin');
    if (String(req.headers.origin || '') !== ORIGIN) return sendJson(res, 403, { ok: false });
    res.setHeader('Access-Control-Allow-Origin', ORIGIN);
    // sendBeacon always sends credentials, so the browser wants this too.
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false });
    }

    let email, tags;
    try {
      const body = await readBody(req);
      email = String((body && body.email) || '').trim().toLowerCase();
      tags = linkTags(body && body.tags);
    } catch (error) {
      return sendJson(res, 400, { ok: false });
    }
    if (email.length > 320 || !EMAIL.test(email)) return sendJson(res, 400, { ok: false });

    try {
      const hash = createHash('sha256').update(email).digest('hex');
      // Shares the comm-signup quota bucket name, which the database already allows.
      if (!await quota({ subject: 'goated:' + hash, endpoint: 'comm-signup', limit: 20, req })) return sendJson(res, 429, { ok: false });
      const gift = await give(email, 'page:' + hash);
      if (!gift || !gift.ok) return sendJson(res, 200, { ok: false });
      // Anything already sent stays sent. A failed or pending one gets another try,
      // and a mail problem never undoes the book.
      if (gift.notification_status !== 'sent') {
        try { await notify(email, gift.delivery_id); } catch (error) { console.error('GOATED book email:', error.message); }
      }
      // Once per person, and only after the book and email are done.
      if (gift.duplicate === false) {
        try { await count(tags); } catch (error) { console.error('GOATED source count:', error.message); }
      }
      return sendJson(res, 200, { ok: true });
    } catch (error) {
      console.error('GOATED signup failed:', error.message);
      return sendJson(res, 500, { ok: false });
    }
  };
}

export default createGoatedSignupHandler();
