// WBR-560: the open Content Toolkit page, previewed at /tools-preview until David
// says yes. Live /tools and its own checks stay untouched by this branch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('tools-toolkit.html');
const cards = [...html.matchAll(/<li class="it" id="([^"]+)">([\s\S]*?)<\/li>/g)];
assert.equal(cards.length, 37, 'every card is on the page');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length, 'ids are unique, so every shared link lands on one tool');
for (const [, id, body] of cards) {
  assert.ok(body.includes(`data-copy="${id}"`), id + ' copies its own link');
  assert.ok(body.includes(`src="/assets/tools/thumbs/${id}.webp"`) && fs.existsSync(new URL(`../assets/tools/thumbs/${id}.webp`, import.meta.url)), id + ' has its picture');
  assert.equal((body.match(/<a class="go" href="[^"]+"/g) || []).length, 1, id + ' has one way out');
}
for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), 'jump link lands: ' + id);

// David's referral codes, from his Content Toolkit doc and the live page.
for (const code of ['galaxy.ai/?ref=davidpl', 'ancientcosmic-ws', 'hypernatural.ai/?via=david-bee', 'lmref=z66CjQ', 'pxf.io/jejzLv',
  'vubli.ai/?via=david', 'repostify.io/?ref=david', 'try.carrd.co/comm', 'eepurl.com/iTM75g', 'sa=sa0150282671fe10aeb13aeea2fd3ed80712c79089',
  'ref=d6da55ab74514c90860351e2fc0e746a', 'onlinecoursehost.com/?via=david', 'voicenotes.com/?via=david-bee', 'rc=Y73GQ', '0ofimsabk6ng-avsrfm',
  'blotato.com/?ref=davidjj', 'ref=MNxoNm', 'vcinc.ai?ref=davidbee', 'lmref=FdvH0Q', 'inc605908', 'alg298454', 'davidk957',
  '5ea4e0975dac385b31d9e7bd']) assert.ok(html.includes(code), 'keeps ' + code);

// Removed by David on 2026-12-24, expired (Mint), or answering 404 on 2026-12-30 (OfferLab).
// Coinbase's referral page says "Can't find this promotion", and the service menu PDF is
// retired: David's December 9 list sends that card to davidbee.me/#teamwork.
assert.doesNotMatch(html, /hellowoofy|answerpass|rover\.com|fbuy\.me|offerlab|join\/kamau_h|free Bitcoin|designrr|coloradomastermind\.onlinecoursehost/i);
assert.ok(html.includes('href="https://www.coinbase.com/"') && html.includes('href="https://davidbee.me/#teamwork"'));
assert.doesNotMatch(html, /href="http:/, 'no plain http links');
assert.doesNotMatch(html, /\u2014/, 'no em dashes');

// Open to anyone: no form, no sign-in script. The book is one optional offer, then GOATED, then Colorado Mastermind.
assert.doesNotMatch(html, /<form|<input|supabase/i);
assert.equal(html.split('href="/free-guides/content-toolkit"').length, 2);
const order = ['/free-guides/content-toolkit', '/goatedspecial?', 'https://www.coloradomastermind.com/?utm'].map((x) => html.indexOf(x));
assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'book, then GOATED, then Colorado Mastermind');

const routes = JSON.parse(read('vercel.json')).rewrites;
const to = (source) => routes.find((r) => r.source === source)?.destination;
assert.equal(to('/tools-preview'), '/tools-toolkit.html');
assert.equal(html.includes('name="robots" content="noindex"'), to('/tools') !== '/tools-toolkit.html', 'hidden from search only while it is a preview');
for (const file of ['css/tools-toolkit.css', 'js/tools-toolkit.js']) assert.ok(html.includes('/' + file) && read(file).length);
console.log('PASS check-tools-toolkit: 37 cards, own links, referral codes, open page, one book offer.');
