-- WBR-499: point three Mindset Toolkit worksheets at Studio's own copies and fix four lesson typos.
-- 1. smt-04, smt-05 and smt-07 move from Designrr's S3 bucket to byte-identical PDFs served by Studio,
--    so the worksheets survive if the Designrr account closes.
-- 2. Copy fixes found in the 2026-12-18 read-only lesson audit: smt-02, smt-08, dgb-01 and dgb-03
--    (the book is titled Mastermind Action Document on the Book Shelf).
-- smt-08 still has no worksheet; only its sentence changes. No status, price, cover, grant, video or
-- sort order changes: all four unpublished courses stay unpublished.
-- Guarded: each value is replaced only while it still reads exactly as it did on 2026-12-19, so a later
-- edit by David is never overwritten and a second run changes nothing.
-- PREREQUISITE: all three Studio PDF URLs must answer HTTP 200 application/pdf first. .vercelignore
-- excludes *.pdf, so its assets/courses exception has to be live before this file is applied.
-- Not applied on 2026-12-19; branch wbr-499-evening-20261219 only. Agnight applies it after review.

with lesson_edit(slug, lesson_id, path, old_value, new_value) as (
  values
    ('science-based-mindset-toolkit', 'smt-04', array['resources', '0', 'url'], 'https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/greater-than-less-than-workbook_60f8af06.pdf', 'https://studio.coloradomastermind.com/assets/courses/science-based-mindset-toolkit/greater-than-less-than-workbook.pdf'),
    ('science-based-mindset-toolkit', 'smt-05', array['resources', '0', 'url'], 'https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/ego-states-worksheet_60f8f691.pdf', 'https://studio.coloradomastermind.com/assets/courses/science-based-mindset-toolkit/ego-states-worksheet.pdf'),
    ('science-based-mindset-toolkit', 'smt-07', array['resources', '0', 'url'], 'https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/accounting-1-03_60f90f36.pdf', 'https://studio.coloradomastermind.com/assets/courses/science-based-mindset-toolkit/family-dynamics-and-influence-exercise.pdf'),
    ('science-based-mindset-toolkit', 'smt-02', array['body'], 'medical regimen. lifestyle, and / or', 'medical regimen, lifestyle, and / or'),
    ('science-based-mindset-toolkit', 'smt-08', array['body'], 'This is might be the best tool', 'This might be the best tool'),
    ('digital-guide-bundle', 'dgb-01', array['module'], 'And its okay!', 'And it''s okay!'),
    ('digital-guide-bundle', 'dgb-03', array['module'], 'Mastermind Action Guide', 'Mastermind Action Document'),
    ('digital-guide-bundle', 'dgb-03', array['title'], 'Mastermind Action Guide', 'Mastermind Action Document'),
    ('digital-guide-bundle', 'dgb-03', array['body'], 'Mastermind Action Guide', 'Mastermind Action Document')
),
edited as (
  select c.slug, t.ord, t.elem || coalesce((
    select jsonb_object_agg(e.path[1], case
      when e.path[1] = 'resources' then jsonb_set(t.elem->'resources', e.path[2:], to_jsonb(e.new_value))
      else to_jsonb(replace(t.elem->>e.path[1], e.old_value, e.new_value))
    end)
    from lesson_edit as e
    where e.slug = c.slug and e.lesson_id = t.elem->>'id'
      and case when e.path[1] = 'resources' then t.elem #>> e.path = e.old_value
        else position(e.old_value in t.elem->>e.path[1]) > 0 end
  ), '{}'::jsonb) as elem
  from public.solution_vault_courses as c
  cross join lateral jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  where c.slug in ('science-based-mindset-toolkit', 'digital-guide-bundle')
    and c.status = 'unpublished'
),
rebuilt as (
  select slug, jsonb_agg(elem order by ord) as lessons from edited group by slug
)
update public.solution_vault_courses as c
set lessons = r.lessons, updated_at = now()
from rebuilt as r
where c.slug = r.slug
  and c.status = 'unpublished'
  and c.lessons is distinct from r.lessons;
