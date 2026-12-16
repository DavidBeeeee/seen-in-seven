// WBR-526 (2026-12-14). Cover proposals for the four placeholder-only books and
// the live 5E cover in 3D. Checks the PNGs exist at the house proposal size,
// carry the exact brief titles in their source, are listed in Admin > Cover
// Mockups, and that every earlier proposal and the live 5E JPEG are untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const root = new URL('../', import.meta.url);
const read = rel => fs.readFileSync(new URL(rel, root));
const sha = rel => crypto.createHash('sha256').update(read(rel)).digest('hex');

const BRIEF = [
  { slug: 'content-strategy-worksheet', title: 'Content Strategy Worksheet', subtitle: '5-Stage Content System Workbook' },
  { slug: 'filming-video-shorts-guide', title: 'In-Depth Guide to Filming Effective Video Shorts with Hooks', subtitle: 'Hooks, Client Avatars, and Short-Form Filming Checklist' },
  { slug: 'hooks-and-cta-scripts', title: 'Hooks and CTA Scripts for 2026', subtitle: 'Hook Templates and Call-to-Action Swipe File' },
  { slug: 'what-to-post', title: "What to Post When You Don't Have Experience or Time", subtitle: 'The 30-Day Content Strategy Digital Book' }
];
const LIVE_5E = 'book-5e-framework-3d-live';
const LIVE_5E_JPEG = 'assets/vault/the-5e-framework-cover-751ce4e2.jpg';

// Proposals that existed before this batch (seen-in-seven 618b7d82). David may
// already be judging these, so this batch must not overwrite any of them.
const EARLIER_PROPOSALS = {
  '3-reasons-youve-failed.png': 'd4ca028d322d071ddf4d805bf54cdaf0805c641ad5b40b760f5b5a103ce57c71',
  'book-5e-framework-3d.png': 'ee75f6af74b66000466974c72dd256e1336d7deb3e196ec371f559b8e821b02b',
  'book-content-lies-3d.png': 'a076e97d72504dd41e68c53d2da799d18cd9e424cdbae03114c83b663348031e',
  'book-content-toolkit-3d.png': '48899455e9a776bb6bb53d9fac9d84cc59bc603b0bef0c43eca3a3d0860eab5a',
  'book-ez-8-steps-3d.png': '844ffdadd2f242baa3740acd6ef55f25d760850e7db2b92fb691ebeab61ef9ac',
  'book-goal-setting-workbook-3d.png': '9f2f910b8bbead40dc294a991b4ed6a88c50dd952a77f01e009ac17c733bd5fe',
  'book-idk-wtf-3d.png': 'd388c98b91ff6698e5347564d3716afdd9956f97d19f38d81c98e20a25bab0fe',
  'book-mastermind-action-document-3d.png': '2137fd9cb7894944423dbbe8bfcb5e658baef33e92bf37e70c16f12f33de48fb',
  'book-six-fix-3d.png': 'ae5ffb78ba878495f6a205d5f5b34e39540e6f5a54c7089f74122b540af7b380',
  'book-social-media-reply-strategy-3d.png': 'bfb11330137a8cb5d34f2553602ee73e70120d04ae4534d8cb966c64527278c2',
  'content-clarity-gift-pack.png': 'a8ade66d3ff19c2d1e0a8245dbea1adc3fc57c1b135e8b0fab1e7af8ead8c344',
  'digital-guide-bundle.png': '7a410ba7edcc571e4321778752d048a9f821636fc20f88bf7960603222a7ea2a',
  'science-based-mindset-toolkit.png': '27a8eb64a9807f52ddf16ce5ddf2f364c9a331020bce12688bdf868c9b109a50',
  'vip-aimee-social-media-1.png': 'fd861645ef1b1550b9f232e18f732106d35f63156e31834fd516ee98f85d7570',
  'vip-aimee-social-media-2.png': '709d2731ac093e1b91ca2872973f7e68a76819a9d66d1334bfaf55395d0a8f1e',
  'vip-amanda-metzger-mindset.png': 'd43599841a7a83de894e1b8c98a2f247475ab0ea2c8ba75ad94cd4331679482f',
  'vip-anastasia-button.png': 'd1d85c3eaf99e6fec56fc22262c82c883557ba021ae041c5fa1f16b127cc6c2e',
  'vip-chad-johnson-coworking.png': '00a76e927f3ca901a321cadf19794afac4f4c2f6fa7eb04e6e4cbcf24b84a70b',
  'vip-david-bee-goal-setting.png': '3339cbd718d5b61a86f062d7e2a9506752913191255ae26b2c6151ea694a17d4',
  'vip-elizabeth-suarez.png': '81bd9695a3ec61f82c4481aaf2fc75ad7e54bffaf0c5d9794c22dc84ffb2254a',
  'vip-jeremy-knauff-spartan.png': '4d8a56242fe72e77f90cd0dc866dcf22d67526283931c9e88ef1c5bf8d96df58',
  'vip-michelle-seiler-tucker-exit.png': '3d73d40a72a07cdb90fc63575f687088e55d2f7e6fe88889b0d110fe63d9267f',
  'vip-professor-nez-personal-brand.png': 'e525951e4a24653e34296e63f6ae762bd11629dbb278e035421cfaf38803abcb',
  'vip-randy-ferguson-fearless.png': '4a2d0189ce924af8762f6bd16e91ce6e7bbcc180919439a4b0824c49d525ab70',
  'vip-tayo-rockson-difference.png': '73c6d3f3bbc31d7e78e711135d57d03300c2c24ab7bfa10ebd751c35f9c1a1ba',
  'vip-trevor-mickelson-money.png': '4d92af2e3205bba0d5eb72f2043ec257043c17d923083c472c38514dd0810f20',
};

const html = read('assets/covers/proposals/proposals.html').toString();
const admin = read('js/admin-studio.js').toString();

function pngSize(rel) {
  const buf = read(rel);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', rel + ' is not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function section(id) {
  const at = html.indexOf('id="' + id + '"');
  assert.ok(at > 0, 'proposals.html has no section #' + id);
  return html.slice(at, html.indexOf('</section>', at));
}

// The HTML writes curly apostrophes and splits words with <em>; compare text only.
const text = s => s.replace(/<[^>]+>/g, ' ').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

test('five proposal PNGs exist at the 1200x1600 book size and are not blank', () => {
  for (const name of BRIEF.map(b => b.slug).concat(LIVE_5E)) {
    const { width, height, bytes } = pngSize('assets/covers/proposals/' + name + '.png');
    assert.deepEqual([width, height], [1200, 1600], name);
    assert.ok(bytes > 200000, name + ' looks empty (' + bytes + ' bytes)');
  }
});

test('each placeholder book uses the exact brief title and subtitle on its front face', () => {
  for (const b of BRIEF) {
    const front = text((section(b.slug).split('class="front">')[1] || ''));
    assert.ok(front.toLowerCase().includes(b.title.toLowerCase()), b.slug + ' title: ' + front);
    assert.ok(front.includes(b.subtitle), b.slug + ' subtitle: ' + front);
  }
});

test('the worksheet is styled apart from the three digital books', () => {
  assert.match(section('content-strategy-worksheet'), /class="vol slim pad"/);
  for (const b of BRIEF.slice(1)) assert.doesNotMatch(section(b.slug), /\bpad\b/, b.slug);
  assert.match(html, /\.pad \.front \{[^}]*background/);
});

test('the live 5E render uses the live JPEG as its whole front face, with nothing drawn over the type', () => {
  const s = section(LIVE_5E);
  assert.match(s, /<img src="\.\.\/\.\.\/vault\/the-5e-framework-cover-751ce4e2\.jpg"/);
  const front = s.split('class="front">')[1];
  assert.equal(text(front.replace(/<img[^>]*>/, '')), '', 'nothing but the image on the front face');
  assert.match(html, /\.vol\.live \{[^}]*width: 720px; height: 1080px/, 'front keeps the JPEG 2:3 proportions');
  assert.equal(sha(LIVE_5E_JPEG).slice(0, 8), '751ce4e2', 'live 5E JPEG unchanged');
});

test('earlier proposals, including the older 5E 3D redesign, are byte-for-byte untouched', () => {
  assert.ok(Object.keys(EARLIER_PROPOSALS).length >= 26);
  assert.ok('book-5e-framework-3d.png' in EARLIER_PROPOSALS);
  for (const [file, hash] of Object.entries(EARLIER_PROPOSALS)) {
    assert.equal(sha('assets/covers/proposals/' + file), hash, file + ' changed');
  }
});

test('Admin Cover Mockups shows 0 pending at top and tucks all 5 accepted book covers plus rejected course/decoration covers into the collapsed archive', () => {
  const start = admin.indexOf('const PROPOSED_PLACEHOLDER_BOOK_COVERS = [');
  assert.ok(start > 0, 'list missing');
  const list = admin.slice(start, admin.indexOf('];', start));
  for (const name of BRIEF.map(b => b.slug)) assert.match(list, new RegExp("file: '" + name + "', slug: '" + name + "'"));
  assert.match(list, new RegExp("file: '" + LIVE_5E + "', slug: '5e-framework'"));
  assert.equal((list.match(/status: 'accepted'/g) || []).length, 5);
  assert.equal((list.match(/status: 'pending'/g) || []).length, 0);
  const cStart = admin.indexOf('const PROPOSED_COURSE_COVERS = [');
  const cList = admin.slice(cStart, admin.indexOf('];', cStart));
  assert.equal((cList.match(/status: 'rejected'/g) || []).length, 4);
  assert.match(admin, /All caught up\. No covers are waiting for your pick right now\./);
  assert.match(admin, /Saved for decoration \(not used because these courses already have covers on OnlineCourseHost\)/);
  assert.match(admin, /className = 'cover-mockup-archive'/);
  assert.match(admin, /pendingTotal \+ ' to review'/);
});
