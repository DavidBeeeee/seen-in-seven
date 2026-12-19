#!/usr/bin/env node
// WBR-544: use the served home and Vault pages against member-scoped fixtures.
// All network requests are isolated; no production account or grant is written.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const modules = process.env.WALK_NODE_MODULES || join(root, 'node_modules');
const { chromium } = createRequire(join(modules, 'noop.js'))('playwright-core');
const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
const origin = 'http://vault-home.fixture.test';
const files = { '/': '/index.html', '/vault': '/api/_hub/vault.html' };
const mime = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.jpg':'image/jpeg' };
const book = slug => ({ slug, title: slug, format: 'web', chapters: [{ id:'one', title:'One', body:'Text' }] });
const course = slug => ({ slug, title: slug, lessons: [{ id:'one', title:'One', body:'Text' }] });
const recording = id => ({ id, title:id, topic:'Fixtures', video_url:origin+'/example-video' });

function supabase({ kind, added, empty, bundle, badBooks, signOut }) {
  const lists = {
    book: [...(empty ? [] : [book('old-book')]), ...(added && kind==='book' ? [book('new-book')] : []), { ...book('admin-preview'), admin_preview:true }],
    course: [...(empty ? [] : [course('old-course')]), ...(added && kind==='course' ? [course('new-course')] : [])],
    recording: [...(empty ? [] : [recording('old-recording')]), ...(added && kind==='recording' ? [recording('new-recording')] : [])],
  };
  const session = signOut ? null : { access_token:'fixture', user:{ id:'auth-fixture', email:'member@example.test' } };
  return `window.supabase = { createClient: () => {
    const d=${JSON.stringify(lists)}, s=${JSON.stringify(session)}, profile={id:'member-fixture',name:'Fixture'}, bundle=${bundle};
    const table={ users:profile, solution_vault_items:d.recording, solution_vault_progress:[], studio_catalog_settings:{catalog_mode:'automatic'}, studio_entitlements:bundle?[{app_key:'eee',status:'active'}]:[] };
    const rpc={claim_studio_profile:profile,has_any_book_access:d.book.some(b=>!b.admin_preview),has_any_classroom_access:!!d.course.length,
      has_vault_access:bundle||d.book.some(b=>!b.admin_preview)||!!d.course.length,
      has_studio_app_access:bundle,my_solution_vault_books:d.book,my_classroom_courses:d.course,my_hub_apps:bundle?['vault']:[],my_solution_vault_progress:[]};
    return { auth:{getSession:async()=>({data:{session:s}}),onAuthStateChange:cb=>{queueMicrotask(()=>cb('INITIAL_SESSION',s));return{data:{subscription:{unsubscribe(){}}}};}},
      rpc:async n=>({data:rpc[n]??null,error:n==='my_solution_vault_books'&&${badBooks}?{message:'fixture read failure'}:null}),
      from:n=>{const r={data:table[n]??[],error:null};const q=new Proxy({},{get:(_,p)=>p==='then'?(f,g)=>Promise.resolve(r).then(f,g):()=>q});return q;} };
  }};`;
}

// WBR-552: the home Vault card shows the dedicated Solution Vault art, never
// the 5E Framework book cover, and crops around the centered tablet.
const homeHtml=readFileSync(join(root,'index.html'),'utf8');
const vaultCardHtml=homeHtml.slice(homeHtml.indexOf('id="vault-card"'),homeHtml.indexOf('</article>',homeHtml.indexOf('id="vault-card"')));
assert.match(vaultCardHtml,/<img [^>]*src="\/assets\/eee\/vault\.png"/,'vault card uses dedicated Vault art');
assert.doesNotMatch(vaultCardHtml,/the-5e-framework-cover/,'vault card no longer shows the 5E cover');
assert.ok(existsSync(join(root,'assets/eee/vault.png')),'dedicated Vault art is committed');

async function checkVaultCardArt(page,label) {
  await page.waitForSelector('#vault-card:not([hidden])');
  const art=page.locator('#vault-card .app-preview img');
  await page.waitForFunction(()=>{const i=document.querySelector('#vault-card .app-preview img');return i&&i.complete&&i.naturalWidth>0;});
  const facts=await art.evaluate(i=>{const r=i.getBoundingClientRect(),c=getComputedStyle(i);
    return {src:new URL(i.src).pathname,natural:i.naturalWidth+'x'+i.naturalHeight,w:r.width,h:r.height,fit:c.objectFit,pos:c.objectPosition};});
  assert.equal(facts.src,'/assets/eee/vault.png',label+' vault art src');
  assert.equal(facts.natural,'640x640',label+' vault art decoded');
  assert.ok(facts.w>100&&facts.h>100,label+' vault art has a real box '+facts.w+'x'+facts.h);
  assert.equal(facts.fit,'cover',label+' vault art fills the preview');
  assert.equal(facts.pos,'50% 50%',label+' vault art centered on the tablet');
  if (process.env.VAULT_CARD_SHOT_DIR) await page.locator('#vault-card').screenshot({path:join(process.env.VAULT_CARD_SHOT_DIR,label.replace(/\W+/g,'-')+'.png')});
  console.log(label+': home Vault card shows /assets/eee/vault.png '+Math.round(facts.w)+'x'+Math.round(facts.h)+' centered');
}

async function walk(width,height,scheme,kind,{empty=false,bundle=true}={}) {
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:scheme,isMobile:width<500,hasTouch:width<500});
  const faults=[];
  let added=false, badBooks=false, signOut=false;
  await ctx.addInitScript(theme=>localStorage.setItem('sis_theme_v1',theme),scheme);
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if (u.href.includes('supabase-js')) return route.fulfill({contentType:'application/javascript',body:supabase({kind,added,empty,bundle,badBooks,signOut})});
    if (u.origin!==origin) return route.fulfill({status:200,body:''});
    const file=join(root,files[u.pathname]||u.pathname);
    if (existsSync(file)) return route.fulfill({contentType:mime[extname(file)]||'application/octet-stream',body:readFileSync(file)});
    return route.fulfill(u.pathname.startsWith('/api/')?{json:{ok:true}}:{status:200,body:''});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>faults.push(e.message));
  page.on('console',m=>{if(m.type()==='error') faults.push(m.text());});
  const dot=page.locator('#vault-home-new-dot');
  const getSaved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vault_new_access_v1_member-fixture')||'null'));
  const readHome=async()=>{
    await page.goto(origin+'/');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vault_new_access_v1_member-fixture')||'null')?.baseline?.recording===true);
    await page.waitForFunction(()=>studioVaultLists!==null);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'home horizontal overflow');
  };
  try{
    await readHome();
    if (kind==='book' && !empty) await checkVaultCardArt(page,`${width}x${height} ${scheme}`);
    assert.equal(await dot.isVisible(),false,'no dot first load');
    assert.equal((await getSaved()).seen.book['admin-preview'],undefined,'no admin preview in member baseline');
    added=true;
    await readHome();
    assert.equal(await dot.isVisible(),true,'new '+kind+' lights home');
    if (kind==='book') {
      badBooks=true;await readHome();
      assert.equal((await getSaved()).seen.book['new-book'],undefined,'failed read did not mark new grant seen');
      badBooks=false;await readHome();
      assert.equal(await dot.isVisible(),true,'successful retry restores unread dot');
    }
    if (empty && !bundle) {
      // Prove a first standalone grant after an empty signed-in baseline lights
      // the home card. The guarded live Vault access path is a separate review;
      // this fixture does not replace or relax the existing app access check.
      assert.deepEqual(faults,[],'console and page errors');
      console.log(`${width}x${height} ${scheme}: first standalone book grant lights after an empty home baseline`);
      return;
    }
    await page.locator('#vault-open-button').click();
    const section=kind==='book'?'books':kind==='course'?'classroom':'video';
    await page.goto(origin+'/vault?section='+section);
    const action=kind==='book'?'[data-read-slug="new-book"]':kind==='course'?'button[data-course-slug="new-course"]':'[data-recording-id="new-recording"] [data-watch-recording]';
    await page.locator(action).click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem('vault_new_access_v1_member-fixture')).seen[k]['new-'+k]===1,kind);
    await readHome();
    assert.equal(await dot.isVisible(),false,'read in Vault clears home dot');
    signOut=true;await page.goto(origin+'/');
    assert.equal(await dot.isVisible(),false,'signed out cannot see member dot');
    assert.deepEqual(faults,[],'console and page errors');
    console.log(`${width}x${height} ${scheme} ${kind}: baseline, grant, Vault open, home clear; no overflow/errors`);
  } finally { await ctx.close(); }
}

async function verifyBookOnlyMemberOpensVault() {
  const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark',isMobile:true,hasTouch:true});
  const faults=[];
  const emptyLists={book:[book('content-lies')],course:[],recording:[]};
  const session={access_token:'fixture',user:{id:'auth-fixture',email:'bookonly@example.test'}};
  const bookOnlySb=`window.supabase={createClient:()=>{
    const d=${JSON.stringify(emptyLists)},s=${JSON.stringify(session)},profile={id:'member-bookonly',name:'BookOnly'};
    const table={users:profile,solution_vault_items:[],solution_vault_progress:[],studio_catalog_settings:{catalog_mode:'automatic'},studio_entitlements:[]};
    const rpc={claim_studio_profile:profile,has_any_book_access:true,has_any_classroom_access:false,has_vault_access:true,
      has_studio_app_access:false,my_solution_vault_books:d.book,my_classroom_courses:[],my_hub_apps:[],my_solution_vault_progress:[]};
    return{auth:{getSession:async()=>({data:{session:s}}),onAuthStateChange:cb=>{queueMicrotask(()=>cb('INITIAL_SESSION',s));return{data:{subscription:{unsubscribe(){}}}};}},
      rpc:async n=>({data:rpc[n]??null,error:null}),
      from:n=>{const r={data:table[n]??[],error:null};const q=new Proxy({},{get:(_,p)=>p==='then'?(f,g)=>Promise.resolve(r).then(f,g):()=>q});return q;}};
  }};`;
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if (u.href.includes('supabase-js')) return route.fulfill({contentType:'application/javascript',body:bookOnlySb});
    if (u.origin!==origin) return route.fulfill({status:200,body:''});
    const file=join(root,files[u.pathname]||u.pathname);
    if (existsSync(file)) return route.fulfill({contentType:mime[extname(file)]||'application/octet-stream',body:readFileSync(file)});
    return route.fulfill(u.pathname.startsWith('/api/')?{json:{ok:true}}:{status:200,body:''});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>faults.push(e.message));
  page.on('console',m=>{if(m.type()==='error') faults.push(m.text());});
  try{
    await page.goto(origin+'/vault');
    await page.waitForSelector('#eee-app:not([hidden])');
    await page.waitForSelector('[data-book-slug="content-lies"]');
    assert.equal(await page.locator('#eee-access-gate').isVisible(),false,'book-only member clears #eee-access-gate');
    assert.equal(await page.locator('[data-book-slug="content-lies"]').isVisible(),true,'book-only member sees granted book card');
    assert.deepEqual(faults,[],'book-only /vault console and page errors');
    console.log('390x844 dark book-only: clears #eee-access-gate and renders granted book card');
  }finally{await ctx.close();}
}

try {
  for(const [width,height] of [[375,812],[1440,900]]) for(const theme of ['dark','light']) {
    for(const kind of ['book','course','recording']) await walk(width,height,theme,kind);
  }
  await walk(375,812,'dark','book',{empty:true,bundle:false});
  await verifyBookOnlyMemberOpensVault();
} finally { await browser.close(); }
