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
for(const c of source.cards){
  assert.ok(html.includes(esc(c.title)),c.title);
  const slug = librarySwaps.get(c.title);
  if(slug){
    const card = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)].map(m=>m[0]).find(article=>article.includes(c.title));
    assert.ok(card, c.title + ' card exists');
    assert.ok(card.includes('https://studio.coloradomastermind.com/vault?book=' + slug), c.title + ' Studio destination');
    assert.ok(card.includes('Read it in your Studio Library using the email address that has access.'), 'No obsolete coupon promise');
  } else {
    assert.ok(html.includes(c.description),c.title+' exact description');
    if(c.title!=='Unlimited Teamwork With Bee'&&c.title!=='Mastermind VIP Access')for(const link of c.links)assert.ok(html.includes(esc(link)),link);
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
