-- WBR-501: David's 2026-12-07 Classroom and bundle decisions (WorkerBee DECISIONS.md, commit ee0163d).
-- 1. Welcome Package Lesson 5 (Conclusion) gets its settled close: Certainty Sessions are one
--    unlimited session a week, most people finish in under two hours, and David works with them
--    until it is done. The stored draft_body and draft_body_note, which carried the retired VIP
--    offer (old weekly price, coaching and training values, phone and email), are removed.
-- 2. Welcome Package Lessons 3 and 4 link straight to their Book Shelf books
--    (idk-wtf-im-doing, ez-8-steps) so the Course Player can open them in Studio.
-- 3. Digital Guide Bundle drops the retired Evening Reflection Guide lesson (dgb-02) and keeps its
--    three clean lessons; the course description now names three guides.
-- 4. VIP Mastermind is retired (David: "let's retire it"). No course, app or book row named
--    vip-mastermind exists in this repository's migrations, so this file retires the offer where
--    it actually lived in Classroom (the Lesson 5 VIP pitch above) and does not touch the
--    vip-vault course or any grant. Whether vip-vault itself should be retired is left to review:
--    retiring it would hide 13 recorded sessions from existing VIP holders.
-- Additive and idempotent: lesson objects are merged or filtered by id, every other lesson field is
-- kept, and no grant, progress row, status, price, cover or sort order changes. No rows are deleted.
-- Not applied on 2026-12-08; branch claude/wbr-501-latemorning-20261208 only. Agnight applies it
-- after Evening review.

with lesson_patch(lesson_id, patch, drop_keys) as (
  values
    ('lesson-3', $wp_l3${"resources":[{"title":"Open IDK WTF I'm Doing on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=idk-wtf-im-doing"}]}$wp_l3$::jsonb, array[]::text[]),
    ('lesson-4', $wp_l4${"resources":[{"title":"Open The EZ 8 Steps To Start Your Company on your Book Shelf","url":"https://studio.coloradomastermind.com/vault?book=ez-8-steps"}]}$wp_l4$::jsonb, array[]::text[]),
    ('lesson-5', $wp_l5${"body":"We all have one.\n\nThat list of things we know we need to do, but have been putting off way too long. I call it the “Someday Maybe List\", and I can probably guess what’s at the top of yours.\n\nIf you’re like 99% of others in our community, it’s one of these:\n\nQuitting your less-than-ideal job, earning income from something you're actually passionate about, creating impact and value for those you love, and/or getting unstuck from your recurring pattern.\n\nI know it well because each one of those also used to be at the top of my own “Someday Maybe List.\"\n\nFor the longest time, I had no idea how to go about a huge life change. I couldn't afford to take the time to build a company, I didn't have the energy to work all night after a 12 hour workday, and I couldn't be distracted, jeopardizing my relationship with my partner.\n\nSo...what finally helped me break through?\n\nPersonally, I got mad and I quit my secure job with no options, no alternate income, and no idea of what to do. I then worked tirelessly for a few years to dig myself out of a huge hole. But at the end, after all my pain, tears, and hard lessons learned, I was finally able to step into a much more fulfilling life, and it was worth every minute.\n\nAll because I invested some significant energy into moving items from my “Someday Maybe” list to my “It’s All Done” list.\n\nIf this is something you've wanted to do for a while, and perhaps you've tried a few times but procrastinated, self sabotaged, or \"haven't found the time\" I can help, especially when it comes to avoiding the pain and struggle I went through.\n\nThat’s why I put together the Colorado Mastermind community and designed it to help you reach complete freedom.\n\nThat is what Certainty Sessions are for. Once a week, every week, you and I sit down together and work on what is at the top of your list. Every session is unlimited. Most people do not need more than two hours, and we keep working until it is done. That is the whole point.\n\nLet’s make your “someday maybe” happen “right now, together”.\n\nDavid Bee","text_source":"och-signed-in-2026-12-01-certainty-close-2026-12-07"}$wp_l5$::jsonb, array['draft_body', 'draft_body_note']::text[])
)
update public.solution_vault_courses as c
set lessons = (
  select jsonb_agg(
    case when p.lesson_id is not null then (elem - p.drop_keys) || p.patch else elem end
    order by ord
  )
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  left join lesson_patch as p on p.lesson_id = elem->>'id'
),
updated_at = now()
where c.slug = 'welcome-package';

update public.solution_vault_courses as c
set lessons = (
  select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  where elem->>'id' <> 'dgb-02'
),
description = 'Three digital guides: IDKWTF I am Doing, Mastermind Action Guide, and Ultimate Goal Setting Workbook.',
updated_at = now()
where c.slug = 'digital-guide-bundle'
  and exists (select 1 from jsonb_array_elements(c.lessons) as e where e->>'id' = 'dgb-02');
