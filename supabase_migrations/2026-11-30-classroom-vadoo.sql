-- Additive WBR-508 migration: attach verified Vadoo video_url, format='video',
-- and measured durations to the 15 matched lessons across the active Classroom courses.
-- Preserves all existing lesson properties (title, module, body, resources, etc.),
-- course status, and member grants.

with vadoo_patch(course_slug, lesson_id, video_url, duration) as (
  values
    ('welcome-package', 'lesson-2', 'https://api.vadoo.tv/landing_page?vid=gUkrR2SiJxdgQGiEaRUqBbqWXRyCZyE9', '36:57'),
    ('science-based-mindset-toolkit', 'smt-01', 'https://api.vadoo.tv/landing_page?vid=xWAOR9guvN9XsfhFjGvPmTx6We8oLnbT', '1:03'),
    ('science-based-mindset-toolkit', 'smt-03', 'https://api.vadoo.tv/landing_page?vid=v1TprVJvFGMT1j1B6ErzMF117NSHIwtu', '0:44'),
    ('science-based-mindset-toolkit', 'smt-04', 'https://api.vadoo.tv/landing_page?vid=jHsMtPSL0FXJPt0TtHT7BsK6HRacKVCv', '16:24'),
    ('science-based-mindset-toolkit', 'smt-05', 'https://api.vadoo.tv/landing_page?vid=GYEoB6WuK82WZGHak1ukhemWYvVDbqXc', '9:49'),
    ('science-based-mindset-toolkit', 'smt-06', 'https://api.vadoo.tv/landing_page?vid=ocM7sarD8dtcFRp6GK6uou3B921XeEO4', '0:43'),
    ('science-based-mindset-toolkit', 'smt-07', 'https://api.vadoo.tv/landing_page?vid=VM7BAE8YZXM7jLBbut5lmOdVhH18fRZP', '15:08'),
    ('science-based-mindset-toolkit', 'smt-08', 'https://api.vadoo.tv/landing_page?vid=bx3V0aQe5zbhAOvrjMNrpzjZy2EmYU0b', '5:54'),
    ('science-based-mindset-toolkit', 'smt-09', 'https://api.vadoo.tv/landing_page?vid=eJCiL9x2a8Vbxvmm2H61WzuVX0E8kvmc', '0:59'),
    ('science-based-mindset-toolkit', 'smt-10', 'https://api.vadoo.tv/landing_page?vid=gKvdjqfRKSHTlrVlCSmgMsiA0GFM96cd', '17:45'),
    ('3-reasons-youve-failed', '3r-01', 'https://api.vadoo.tv/landing_page?vid=u0cNIA3J5H4VIijkkHhez94C7gwLfz2B', '12:23'),
    ('3-reasons-youve-failed', '3r-02', 'https://api.vadoo.tv/landing_page?vid=Gel4UQ00E0sBwM2X7IZHle47moI5cjY0', '14:09'),
    ('3-reasons-youve-failed', '3r-03', 'https://api.vadoo.tv/landing_page?vid=KOW1Evy1ncO4CXS8YU7xMpiTPAnigKtk', '9:49'),
    ('3-reasons-youve-failed', '3r-04', 'https://api.vadoo.tv/landing_page?vid=wBbriNhUI9rxscBrHtBE78oF4KDbZhej', '19:29'),
    ('3-reasons-youve-failed', '3r-05', 'https://api.vadoo.tv/landing_page?vid=vsL6KhHzyiuHM6jAuxG2IqoAVJn0bhXE', '14:58')
)
update public.solution_vault_courses as c
set lessons = (
  select jsonb_agg(
    case
      when p.lesson_id is not null then
        elem || jsonb_build_object(
          'format', 'video',
          'video_url', p.video_url,
          'duration', p.duration
        )
      else elem
    end
    order by ord
  )
  from jsonb_array_elements(c.lessons) with ordinality as t(elem, ord)
  left join vadoo_patch as p
    on p.course_slug = c.slug
   and p.lesson_id = elem->>'id'
),
updated_at = now()
where c.slug in ('welcome-package', 'science-based-mindset-toolkit', '3-reasons-youve-failed')
  and exists (
    select 1
    from jsonb_array_elements(c.lessons) as elem
    join vadoo_patch as p
      on p.course_slug = c.slug
     and p.lesson_id = elem->>'id'
  );
