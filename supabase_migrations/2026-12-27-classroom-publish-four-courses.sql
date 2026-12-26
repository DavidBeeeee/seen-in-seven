-- WBR-499: publish David's four approved Classroom courses and give Lesson 8 its PTSI worksheet.
-- David, 2026-12-24 (state/DECISIONS.md, 10:09 a.m. ET): attach the verified Internet Archive copy of the
-- original Post Traumatic Stress Index, with full author credit, to science-based-mindset-toolkit lesson
-- smt-08, then publish content-clarity-gift-pack, digital-guide-bundle, 3-reasons-youve-failed and
-- science-based-mindset-toolkit. Nothing else changes: no price, cover, grant, video, sort order, body
-- or other course is touched, and no row or column is dropped.
-- Idempotent: the worksheet is appended only when smt-08 does not already link that exact URL, every other
-- key of every lesson is kept exactly, and the status update skips a course already published. A retired
-- course is never resurrected. A second run changes nothing.
-- NOT applied on 2026-12-25 (Supabase HTTP 402 until the 2026-12-27 reset). Apply after the reset, then
-- read back with the SELECT at the bottom.

begin;

with worksheet(url, title) as (
  values (
    'https://web.archive.org/web/20210509203706id_/https://traumatest.com/Original-Post-Tramatic-Stress-Index-PTSI-Test-by-Patrick-Carnes.pdf',
    'Post Traumatic Stress Index (PTSI) by Patrick J. Carnes, Ph.D. & David L. Delmonico, M.Ed. (Archived PDF)'
  )
),
edited as (
  select c.id, t.ord,
    case
      when t.elem->>'id' = 'smt-08'
        and not exists (
          select 1
          from jsonb_array_elements(case when jsonb_typeof(t.elem->'resources') = 'array' then t.elem->'resources' else '[]'::jsonb end) as r(res)
          cross join worksheet as w
          where r.res->>'url' = w.url
        )
      then t.elem || jsonb_build_object(
        'resources',
        (case when jsonb_typeof(t.elem->'resources') = 'array' then t.elem->'resources' else '[]'::jsonb end)
          || (select jsonb_build_array(jsonb_build_object('title', w.title, 'url', w.url)) from worksheet as w)
      )
      else t.elem
    end as elem
  from public.solution_vault_courses as c
  cross join lateral jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  where c.slug = 'science-based-mindset-toolkit'
    and jsonb_typeof(c.lessons) = 'array'
),
rebuilt as (
  select id, jsonb_agg(elem order by ord) as lessons from edited group by id
)
update public.solution_vault_courses as c
set lessons = r.lessons, updated_at = now()
from rebuilt as r
where c.id = r.id
  and c.lessons is distinct from r.lessons;

update public.solution_vault_courses
set status = 'published', updated_at = now()
where slug in ('content-clarity-gift-pack', 'digital-guide-bundle', '3-reasons-youve-failed', 'science-based-mindset-toolkit')
  and status not in ('published', 'retired');

commit;

-- Read back (expect four rows, status published, and smt08_ptsi = 1):
-- select slug, status,
--   (select count(*) from jsonb_array_elements(lessons) l, jsonb_array_elements(coalesce(l->'resources', '[]'::jsonb)) r
--     where l->>'id' = 'smt-08' and r->>'url' like 'https://web.archive.org/web/20210509203706id_/%PTSI%') as smt08_ptsi
-- from public.solution_vault_courses
-- where slug in ('content-clarity-gift-pack', 'digital-guide-bundle', '3-reasons-youve-failed', 'science-based-mindset-toolkit')
-- order by slug;
