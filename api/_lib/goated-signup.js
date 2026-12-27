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
// opens only for whoever signs in with that email. It sends no mail, stores no
// name, is rate limited per address and per IP, and answers a bare yes or no.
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

async function giveBook(email, eventId) {
  const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/receive_book_gift', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_secret: process.env.SYSTEME_WEBHOOK_SECRET || '', p_source_key: SOURCE, p_event_id: eventId, p_email: email
    })
  });
  if (!response.ok) throw new Error('receive_book_gift returned ' + response.status);
  const data = await response.json();
  if (!data || !data.ok) console.error('GOATED signup: book refused,', data && data.error);
  return Boolean(data && data.ok);
}

export function createGoatedSignupHandler({ quota = consumeQuota, give = giveBook } = {}) {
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

    let email;
    try {
      const body = await readBody(req);
      email = String((body && body.email) || '').trim().toLowerCase();
    } catch (error) {
      return sendJson(res, 400, { ok: false });
    }
    if (email.length > 320 || !EMAIL.test(email)) return sendJson(res, 400, { ok: false });

    try {
      const hash = createHash('sha256').update(email).digest('hex');
      // Shares the comm-signup quota bucket name, which the database already allows.
      if (!await quota({ subject: 'goated:' + hash, endpoint: 'comm-signup', limit: 20, req })) return sendJson(res, 429, { ok: false });
      return sendJson(res, 200, { ok: await give(email, 'page:' + hash) });
    } catch (error) {
      console.error('GOATED signup failed:', error.message);
      return sendJson(res, 500, { ok: false });
    }
  };
}

export default createGoatedSignupHandler();
