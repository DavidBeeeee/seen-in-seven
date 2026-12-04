-- WBR-499: OCH attachments for science-based-mindset-toolkit and real lesson bodies for the
-- two bundle courses (content-clarity-gift-pack, digital-guide-bundle).
-- Source: David's existing signed-in OnlineCourseHost session, read 2026-12-03 evening
-- (no new sign-in). Inventory: docs/library/mindset-toolkit-attachments-2026-12-03.md and
-- docs/library/bundle-courses-inventory-2026-12-03.md.
-- Additive: merges body / resources / text_source into matching lesson objects and keeps every
-- other lesson field. It does not touch course status, price, cover, sort order or grants, and
-- it publishes nothing. All three courses stay unpublished.
-- Left out on purpose:
--   * Greater Than Less Than Audio Transcription: a tokenized designrr.page viewer link; the
--     token is not copied into Git or the database.
--   * Original Paper Test / Online Test (traumatest.com): third-party site unreachable from curl
--     (TLS failure) and Chrome on 2026-12-03 evening; not linked until it answers.
--   * Evening Reflection Guide: its shelf record is retired; the lesson says so instead of linking.
-- Not applied on 2026-12-03; branch wbr-499-evening-20261203 only.

with lesson_patch(lesson_id, patch) as (
  values
    ('smt-04', $smt4${"resources":[{"title":"Greater Than Less Than Exercise Worksheet (PDF)","url":"https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/greater-than-less-than-workbook_60f8af06.pdf"}],"attachments_source":"och-signed-in-2026-12-03"}$smt4$::jsonb),
    ('smt-05', $smt5${"resources":[{"title":"Ego States Exercise Booklet (PDF)","url":"https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/ego-states-worksheet_60f8f691.pdf"}],"attachments_source":"och-signed-in-2026-12-03"}$smt5$::jsonb),
    ('smt-07', $smt7${"resources":[{"title":"Family Dynamics Exercise (PDF)","url":"https://designrr.s3.amazonaws.com/Email_at_DavidBee.me_117672/accounting-1-03_60f90f36.pdf"}],"attachments_source":"och-signed-in-2026-12-03"}$smt7$::jsonb)
)
update public.solution_vault_courses as c
set lessons = (
  select jsonb_agg(
    case when p.lesson_id is not null then elem || p.patch else elem end
    order by ord
  )
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  left join lesson_patch as p on p.lesson_id = elem->>'id'
),
updated_at = now()
where c.slug = 'science-based-mindset-toolkit';

with lesson_patch(lesson_id, patch) as (
  values
    ('ccg-01', $ccg1${"body":"Your download for this lesson is The 5E Framework: Building Trust Through Human-Centered Content. Open it on your Book Shelf.","resources":[{"title":"Open The 5E Framework on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=5e-framework"}],"text_source":"och-signed-in-2026-12-03"}$ccg1$::jsonb),
    ('ccg-02', $ccg2${"body":"Your download for this lesson is The Content Toolkit: the complete list of the best apps, websites, tips, tricks, and hacks for social media content. Open it on your Book Shelf.","resources":[{"title":"Open The Content Toolkit on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=content-toolkit"}],"text_source":"och-signed-in-2026-12-03"}$ccg2$::jsonb)
)
update public.solution_vault_courses as c
set lessons = (
  select jsonb_agg(
    case when p.lesson_id is not null then elem || p.patch else elem end
    order by ord
  )
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  left join lesson_patch as p on p.lesson_id = elem->>'id'
),
updated_at = now()
where c.slug = 'content-clarity-gift-pack';

with lesson_patch(lesson_id, patch) as (
  values
    ('dgb-01', $dgb1${"body":"IDK WTF I'm Doing... And It's Okay! Four steps taking you from overwhelm into action. Open it on your Book Shelf.","resources":[{"title":"Open IDK WTF I'm Doing on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=idk-wtf-im-doing"}],"text_source":"och-signed-in-2026-12-03"}$dgb1$::jsonb),
    ('dgb-02', $dgb2${"body":"The Evening Reflection Guide by Teresa Marick is being updated and is not on the Book Shelf right now.","text_source":"och-signed-in-2026-12-03-retired-on-shelf"}$dgb2$::jsonb),
    ('dgb-03', $dgb3${"body":"The Mastermind Action Guide by David Bee. Open it on your Book Shelf.","resources":[{"title":"Open the Mastermind Action Document on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=mastermind-action-document"}],"text_source":"och-signed-in-2026-12-03"}$dgb3$::jsonb),
    ('dgb-04', $dgb4${"title":"Ultimate Goal Setting Workbook","body":"The Ultimate Goal Setting Workbook. Open it on your Book Shelf.","resources":[{"title":"Open the Ultimate Goal Setting Workbook on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=goal-setting-workbook"}],"text_source":"och-signed-in-2026-12-03"}$dgb4$::jsonb)
)
update public.solution_vault_courses as c
set lessons = (
  select jsonb_agg(
    case when p.lesson_id is not null then elem || p.patch else elem end
    order by ord
  )
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  left join lesson_patch as p on p.lesson_id = elem->>'id'
),
updated_at = now()
where c.slug = 'digital-guide-bundle';
