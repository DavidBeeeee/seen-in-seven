import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const admin = read('js/admin-studio.js');
const viewer = read('js/vault.js');
const method = (source, name, next) => source.slice(source.indexOf('function ' + name + '('), source.indexOf('function ' + next + '('));
const state = { errors: {}, courses: [
  { id: 'one', slug: 'welcome-package', title: 'Welcome <Pack>', status: 'published' },
  { id: 'two', slug: 'draft', title: 'Private draft', status: 'draft' },
], courseGrants: [] };
const user = { user: { id: 'fixture', email: 'fixture@example.test' } };
const context = { studioAdminState: state, Date, escapeHtml: s => s.replaceAll('<', '&lt;').replaceAll('>', '&gt;') };
vm.runInNewContext(method(admin, 'customerCourseSection', 'openCustomer') + '\nthis.section = customerCourseSection;', context);
assert.match(context.section(user), /data-course-gift="welcome-package"/);
assert.match(context.section(user), /Welcome &lt;Pack&gt;/);
assert.doesNotMatch(context.section(user), /Private draft/);
state.courseGrants.push({ user_id: 'someone-else', course_id: 'one', status: 'active', source_kind: 'admin', source_ref: 'admin:manual' });
assert.match(context.section(user), /Give course access/);
state.courseGrants.push({ user_id: 'fixture', course_id: 'one', status: 'active', source_kind: 'admin', source_ref: 'admin:manual' });
assert.match(context.section(user), /Has this course/);
assert.doesNotMatch(context.section(user), /Give course access/);
state.errors.courseGrants = 'Fixture timeout';
assert.doesNotMatch(context.section(user), /Give course access/);
assert.match(admin, /rpc\('admin_grant_classroom_course'/);
assert.match(admin, /p_grant_kind: 'gift', p_source_ref: 'admin:manual'/);
assert.match(read('supabase_migrations/2026-11-20-solution-vault-classroom.sql'),
  /on conflict \(user_id, course_id, source_kind, source_ref\) do update/i);

const V = { URL, URLSearchParams };
vm.runInNewContext(method(viewer, 'interactiveBookExit', 'renderInteractiveBook') + '\nthis.exit = interactiveBookExit;', V);
const close = { button_label: 'Back to the challenge', button_url: 'https://content.coloradomastermind.com/day1' };
const choose = (search, referrer = '') => V.exit('content-lies', close, { search }, referrer).url;
assert.equal(choose(''), '/vault?tab=books');
assert.equal(choose('?book=content-lies'), '/vault?tab=books');
assert.equal(choose('?book=content-lies', 'https://unrelated.example/day1'), '/vault?tab=books');
assert.equal(choose('?book=content-lies&from=challenge'), close.button_url);
assert.equal(choose('?book=content-lies', 'https://content.coloradomastermind.com/day1'), close.button_url);
assert.equal(V.exit('5e-framework', close, { search: '' }, '').url, close.button_url);
console.log('PASS: Classroom grant display, manual source de-duplication, correct RPC and Library/challenge return fixtures.');
