// Colorado Mastermind homepage signup (coloradomastermind.com), reached at
// /api/comm-signup through the systeme-webhook dispatcher.
//
// The homepage signs the visitor up in Mailchimp first, then posts the email
// here. This route is public, so it never trusts the caller: Mailchimp must
// already hold that address as a subscribed member of the Colorado Mastermind
// audience, and the name comes from Mailchimp, not from the request. Only then
// does enroll_comm_signup create the Studio profile and gift the bundle. The
// profile stays unclaimed until that person signs in with the same email.
//
// The answer is a bare yes or no. It never says why, or anything about a person.
import { createHash } from 'node:crypto';
import { mailchimpRequest } from './workerbee-mailchimp.js';
import { consumeQuota } from './security.js';

const LIST_ID = '2c6d0d0d49';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zdtkwpzdwnzzmdwrvmka.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY
  || process.env.SUPABASE_ANON_KEY
  || 'sb_publishable_v7gCCrxgx2854Q3x-JIptw_66DcZhnH';
const ORIGINS = new Set([
  'https://coloradomastermind.com',
  'https://www.coloradomastermind.com',
  'https://coloradomastermind.carrd.co'
]);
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

async function enroll(email, name) {
  const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/enroll_comm_signup', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_secret: process.env.SYSTEME_WEBHOOK_SECRET || '', p_email: email, p_name: name })
  });
  if (!response.ok) throw new Error('enroll returned ' + response.status);
  const data = await response.json();
  return Boolean(data && data.ok);
}

export function createCommSignupHandler({ mailchimp = mailchimpRequest, quota = consumeQuota, save = enroll, wait = 1500 } = {}) {
  return async function commSignupHandler(req, res) {
    const origin = String(req.headers.origin || '');
    res.setHeader('Vary', 'Origin');
    if (!ORIGINS.has(origin)) return sendJson(res, 403, { ok: false });
    res.setHeader('Access-Control-Allow-Origin', origin);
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
      const subject = 'comm:' + createHash('sha256').update(email).digest('hex');
      if (!await quota({ subject, endpoint: 'comm-signup', limit: 20, req })) return sendJson(res, 429, { ok: false });

      const lookup = {
        path: '/lists/' + LIST_ID + '/members/' + createHash('md5').update(email).digest('hex'),
        query: { fields: 'status,merge_fields.FNAME' }
      };
      let member = await mailchimp(lookup);
      // The signup form can answer a moment before the member is readable.
      if (member.status === 404) {
        await new Promise(resolve => setTimeout(resolve, wait));
        member = await mailchimp(lookup);
      }
      const found = member.status === 200 && member.body && member.body.result;
      if (!found || found.status !== 'subscribed') {
        if (member.status !== 200 && member.status !== 404) console.error('Comm signup: Mailchimp lookup returned', member.status);
        return sendJson(res, 200, { ok: false });
      }
      const name = String((found.merge_fields && found.merge_fields.FNAME) || '').trim() || null;
      return sendJson(res, 200, { ok: await save(email, name) });
    } catch (error) {
      console.error('Comm signup failed:', error.message);
      return sendJson(res, 500, { ok: false });
    }
  };
}

export default createCommSignupHandler();
