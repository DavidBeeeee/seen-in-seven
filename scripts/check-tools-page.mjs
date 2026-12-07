import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('tools.html'),source=JSON.parse(read('docs/tools/carrd-tools-source-2026-11-29.json'));
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
assert.equal(source.cards.length,24);
assert.equal((html.match(/class="tool-card"/g)||[]).length,24);
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'All category/card anchors unique, including Starter+');
const librarySwaps = new Map([
  ['8 Step EZ Start For Your Business', 'ez-8-steps'],
  ['6 Steps to Increase Your Credit Score', 'six-fix'],
]);
// WBR-519 (David, 2026-12-07: "make the best choice and fix it"): the Studio
// copy keeps the Carrd snapshot word for word except these five spelling
// fixes. The snapshot JSON stays as the untouched record of what Carrd showed.
const SPELLING_FIXES = [
  ['turn into into a real', 'turn it into a real'],
  ['experience you&#x27;ve<br> `been through', 'experience you&#x27;ve<br> been through'],
  ['cheap telepromptor', 'cheap teleprompter'],
  ['away on vcation', 'away on vacation'],
  ['up with whats happening', 'up with what&#x27;s happening'],
];
const studioCopy = (text) => SPELLING_FIXES.reduce((t, [from, to]) => t.replace(from, to), text);
for (const [from, to] of SPELLING_FIXES) {
  assert.ok(source.cards.some(c => c.description.includes(from)), 'spelling fix still matches the Carrd snapshot: ' + from);
  assert.ok(!html.includes(from) && html.includes(to), 'tools page carries the spelling fix: ' + to);
}
const cards = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)].map(m=>m[0]);
for(const c of source.cards){
  assert.ok(html.includes(esc(c.title)),c.title);
  const card = cards.find(article=>article.includes('>'+esc(c.title)+'</a>'));
  assert.ok(card, c.title + ' card exists');
  const slug = librarySwaps.get(c.title);
  if(slug){
    assert.equal(card.split('href="/free-guides/' + slug + '"').length, 3, c.title + ' title and CTA point to the same claim entry');
    assert.ok(card.includes('If you land on the original course site, use code MASTERMIND.'), 'Legacy fallback instructions');
  } else {
    assert.ok(card.includes(studioCopy(c.description)),c.title+' exact description');
    if(c.title!=='Unlimited Teamwork With Bee'&&c.title!=='Mastermind VIP Access')for(const link of c.links)assert.ok(card.includes('href="'+esc(link)+'"'),c.title+' retains '+link);
  }
}
for(const g of source.groups)assert.ok(html.includes(esc(g)),g);
for(const code of ['inc605908','alg298454','MASTERMIND','lmref=z66CjQ','source=2373','lmref=FdvH0Q'])assert.ok(html.includes(code),code);
assert.ok(html.includes('https://coloradomastermind.onlinecoursehost.com/subscription') && html.includes('https://coloradomastermind.com/#buildwithbee'), 'Unlimited Teamwork keeps its original Carrd links (David 2026-11-29)');
assert.ok(html.includes('$800 Monthly') && !html.includes('link-note'), 'original card copy, no public link warnings (David 2026-11-29)');
assert.doesNotMatch(html,/TimeToThrive|Time To Thrive|onAuthStateChange|supabase\.auth|signInWith|\*\*\* End Patch/);
const routes=JSON.parse(read('vercel.json')).rewrites;
assert.ok(routes.some(r=>r.source==='/tools'&&r.destination==='/tools.html'));
assert.ok(routes.some(r=>r.source==='/tools/'&&r.destination==='/tools.html'));
assert.ok(read('docs/tools/tools-map-2026-11-29.md').includes('Exact outbound checks'));
for(const u of source.cards.flatMap(c=>c.links))assert.ok(source.linkChecks[u],u+' checked');
console.log('PASS: 24 original tools cards, all categories, exact copy/referrals, public route, BFCM and per-link map.');
