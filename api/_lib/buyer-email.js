// One email to someone who just ordered, so the link they need next is in their
// inbox even if they close the thank-you page. Sent by the Studio since David's
// Systeme account has no verified sender address.
//
// A mail problem is logged and never fails the webhook, which has already
// recorded the sale and opened any apps.
const BUTTON = 'display:inline-block;background:#0b7a78;color:#ffffff;font-weight:bold;text-decoration:none;padding:12px 22px;border-radius:8px';

const GOATED = {
  key: 'goated',
  subject: "You're in! Let's choose a time for our first call \u{1F60A}",
  lines: [
    "Hey, it's David Bee.",
    "Your spot in the GOATED Tiny Challenge is saved, and I'm pretty excited to find out what's been annoying you. \u{1F60A}",
    "If you haven't chosen a time for our first call yet, you can do that right here:",
    ['Choose my first call', 'https://calendly.com/davidbee/free'],
    "Give yourself a full hour if you can, and come with your project exactly how it is, mess and all. If you already know which logins we'll need, keep them handy, since you'll be the one signing in. (Please don't send me any passwords.)",
    "And if none of those times work, just reply to this email, or call or text me at 303-596-0511, and we'll find one that does.",
    'Talk soon,',
    'David Bee'
  ]
};
const HUB = {
  key: 'hub',
  subject: 'Welcome to the Momentum Hub \u{1F60A}',
  lines: [
    "Hey, it's David Bee.",
    "Your Momentum Hub membership is active, and I'm excited to get to work with you. \u{1F60A}",
    "Everything's waiting for you in the Studio. Sign in with this same email address, and it'll all be there:",
    ['Open my Momentum Hub', 'https://studio.coloradomastermind.com/eee'],
    "Start by booking your first Certainty Session, and bring me whatever your business needs next. We'll open it up and work on it together.",
    "If anything gives you trouble, just reply to this email, or call or text me at 303-596-0511.",
    'Talk soon,',
    'David Bee'
  ]
};
// Systeme price plan id to email. Plan ids are permanent, names and prices are not.
const BY_PLAN = { 3681682: GOATED, 3688932: HUB, 3688928: HUB };

export function buyerEmailFor(eventType, payload, result) {
  if (String(eventType).toUpperCase() !== 'SALE_NEW' || (result && result.duplicate)) return null;
  const mail = BY_PLAN[payload && payload.pricePlan && payload.pricePlan.id];
  const to = String((payload && payload.customer && payload.customer.email) || '').trim().toLowerCase();
  if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return null;
  return {
    to,
    subject: mail.subject,
    text: mail.lines.map(line => Array.isArray(line) ? line[0] + ': ' + line[1] : line).join('\n\n'),
    html: '<div style="font-family:Arial,sans-serif;font-size:17px;line-height:1.6;color:#1c2b2d;max-width:560px">' +
      mail.lines.map(line => Array.isArray(line)
        ? '<p style="margin:0 0 20px"><a href="' + line[1] + '" style="' + BUTTON + '">' + line[0] + '</a></p>'
        : '<p style="margin:0 0 16px">' + line + '</p>').join('') + '</div>',
    // The same order never mails twice, even if Systeme repeats the event.
    once: 'buyer-' + mail.key + '-' + ((payload.order && payload.order.id) || to)
  };
}

export async function sendBuyerEmail({ eventType, payload, result, key = process.env.RESEND_API_KEY || '', send = fetch }) {
  const mail = buyerEmailFor(eventType, payload, result);
  if (!mail) return 'none';
  if (!key) { console.error('Buyer email not sent: no mail key.'); return 'failed'; }
  try {
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': mail.once },
      body: JSON.stringify({ from: 'David Bee <email@coloradomastermind.com>', reply_to: 'email@davidbee.me', to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html })
    });
    if (!response.ok) throw new Error('mail route returned ' + response.status);
    return 'sent';
  } catch (error) { console.error('Buyer email failed:', error.message); return 'failed'; }
}
