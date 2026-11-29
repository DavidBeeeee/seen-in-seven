-- WBR-500 WBR-502 (2026-11-29 evening): every OnlineCourseHost-served book on
-- the Library shelf as its original PDF, read page by page in the Solution
-- Vault reader. David: "just post the pdf book in a way that people can read
-- it page by page", "not text on a webpage".
--
-- Files were stored in the private solution-vault-books bucket and read back
-- (byte count and SHA-256 below) before this ran. Sources:
--   IDK WTF ........ Drive 1B8BUBo239n0GmZ5F12VfN9nXDWCEwwOl (Free Downloads)
--   Mastermind ..... Drive 1UzsHKdq352kKoTi7d_2EuKfXnYUYyWMW (Free Downloads)
--   Goal Setting ... Drive 1YZAIE8fi46SnmpqAIiSXWmPud5U2P5cb (Free Downloads)
--   Evening Refl. .. Drive 15eEzXKDX4iLmmBxyvoiPLvqdX6jDJM2D (Teresa Marick)
--   EZ 8 Steps ..... Downloads EZStart.pdf (no Drive original found)
--   Content Toolkit  Downloads "The Content Toolkit_ ... (Rev 12:2025).pdf"
--   Six Fix ........ Downloads thesixfix.pdf (no Drive original found)
--
-- Existing rows change format in place, so every grant, gift source and
-- delivery on them keeps working. The web chapters stay in `chapters` for a
-- rollback. New rows reuse the test-member seed grant pattern only; no
-- customer grant is created or removed. The five rejected imports stay
-- unpublished. Downloads stay off for the new books: reading is in Studio.

update public.solution_vault_books set
  format = 'pdf',
  content_path = 'idk-wtf-im-doing/v2/idk-wtf-im-doing.pdf',
  content_version = 2, page_count = 29, file_size_bytes = 1690589,
  sha256 = 'b97efc503c3b6b6b4d186546ef7f07753a4a8d5d698b3789c856f8818aac7616',
  subtitle = '4 Steps to Turn Overwhelm into Action (Even if you''ve tried everything before!)',
  download_enabled = false, sort_order = 10, updated_at = now()
where slug = 'idk-wtf-im-doing';

update public.solution_vault_books set
  format = 'pdf',
  content_path = 'mastermind-action-document/v2/mastermind-action-guide.pdf',
  content_version = 2, page_count = 4, file_size_bytes = 337448,
  sha256 = '064ed36738723be7c8b1b602800df778dc4979d6b941db133a7dcdef34db7417',
  cover_url = '/assets/vault/mastermind-action-document-cover.jpg',
  download_enabled = false, sort_order = 30, updated_at = now()
where slug = 'mastermind-action-document';

update public.solution_vault_books set sort_order = 70, updated_at = now() where slug = '5e-framework';
update public.solution_vault_books set sort_order = 80, updated_at = now() where slug = 'content-lies';

insert into public.solution_vault_books
  (slug, title, subtitle, description, format, status, cover_url, content_path, content_version,
   page_count, file_size_bytes, sha256, download_enabled, sort_order, chapters)
values
  ('ez-8-steps', 'The EZ 8 Steps To Start Your Company',
   'Birthing Your Business Baby',
   'An easy 8 step guide to launching your own legal business entity, so you don''t have to struggle or pay someone else to set it up.',
   'pdf', 'published', '/assets/vault/ez-8-steps-cover.jpg',
   'ez-8-steps/v1/the-ez-8-steps-to-start-your-company.pdf', 1, 11, 3693201,
   '204ebd31051f7ba17994d3f9f2016b718682a15980f5c1980f5bd607644d778f', false, 20, '[]'::jsonb),
  ('goal-setting-workbook', 'Ultimate Goal Setting Workbook',
   'Complete Your Year!',
   'Reflect on the year you just had, release what you don''t need, and set the goals for the one ahead.',
   'pdf', 'published', '/assets/vault/goal-setting-workbook-cover.jpg',
   'goal-setting-workbook/v1/ultimate-goal-setting-workbook.pdf', 1, 10, 671934,
   'aebc8c81efddb5e1029ad57ddd9f9fe4048379a84b146dd068045f6522ae2b9e', false, 40, '[]'::jsonb),
  ('evening-reflection-guide', 'Evening Reflection & Accountability Log',
   'By Teresa Marick',
   'A one-page end-of-day log: the best part of your day, what you are grateful for, and what you will carry into tomorrow.',
   'pdf', 'published', '/assets/vault/evening-reflection-guide-cover.jpg',
   'evening-reflection-guide/v1/evening-reflection-accountability-log.pdf', 1, 1, 63829,
   '0f04c4525165bbd8ef9249334d0df0a98385f7a3d1f438f27075f043fc555eaf', false, 50, '[]'::jsonb),
  ('content-toolkit', 'The Content Toolkit',
   'The complete list of the best apps, websites, tips, tricks, and hacks for social media content!',
   'Every app, site and shortcut for making social media content, with a full index on the last page.',
   'pdf', 'published', '/assets/vault/content-toolkit-cover.jpg',
   'content-toolkit/v1/the-content-toolkit.pdf', 1, 30, 702070,
   '083a4fde8d7bcab3eda07451ea79e346f1049d75cd8ca9e4b665df2df702248e', false, 60, '[]'::jsonb),
  ('six-fix', '6 Steps To Increase Your Credit Score',
   '(Even if it''s really really bad...)',
   'Hack the system using their own rules against them: the 6 steps to help you fight back.',
   'pdf', 'published', '/assets/vault/six-fix-cover.jpg',
   'six-fix/v1/6-steps-to-increase-your-credit-score.pdf', 1, 9, 1907718,
   '04bc636987c1ff83d6a1dd6fc7a4308feb8edaee1d36d1f971572dc1bb65360b', false, 90, '[]'::jsonb)
on conflict (slug) do nothing;

-- Test member only, same source as the existing Library seed grants.
insert into public.solution_vault_book_grants (user_id, book_id, grant_kind, status, source_kind, source_ref)
select u.id, b.id, 'gift', 'active', 'test', 'test:library-free-seed'
from public.users u
join public.solution_vault_books b on b.slug in ('ez-8-steps','goal-setting-workbook','evening-reflection-guide','content-toolkit','six-fix')
where lower(u.email) = 'momentum-hub-test@ancientcosmic.com'
  and not exists (
    select 1 from public.solution_vault_book_grants g
    where g.user_id = u.id and g.book_id = b.id and g.status = 'active'
  );
