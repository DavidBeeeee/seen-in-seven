-- Solution Vault Classroom sample course: VIP Vault Colorado Mastermind (WBR-501).
-- Rebuilds the real two-module, 13-lesson course from coloradomastermind.onlinecoursehost.com/courses/vipcomm
-- using the verified Vadoo video IDs from 2026-08-06-seed-solution-vault.sql.
-- Kept status = 'unpublished' while granting access only to existing VIP holders
-- (public.member_has_app(u.id, 'vault')) plus the test account; member_has_course
-- allows explicit grants on unpublished rows without exposing the course in any storefront.

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'vip-vault',
  'VIP Vault Colorado Mastermind',
  'Curated selection of past events and interviews.',
  'Recorded Colorado Mastermind speaker events and curated founder interviews from OnlineCourseHost, organized in the exact two-module order.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FLSzt2WHU7SKe5Jt3c3WH%2Fthumbnail%2Fthumb_zrBwLn3pi9FLUgjsog8v.webp?alt=media',
  'unpublished',
  40,
  $vip$
  [
    {
      "id": "vip-01",
      "module": "Events",
      "title": "Scale Your Leadership with Anastasia Button",
      "format": "video",
      "duration": "2h 40m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=yGXP4etaTYfQmfkQNFX7dawEslN4v4U9",
      "body": "A Colorado Mastermind session about leadership, business growth, and taking responsibility for the next stage of the work."
    },
    {
      "id": "vip-02",
      "module": "Events",
      "title": "The Art of Negotiation with Elizabeth Suarez",
      "format": "video",
      "duration": "1h 27m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=nudoCUIjwreAioE0Eeaq5hBscTPMNJWw",
      "body": "A practical conversation about negotiation, communication, and reaching an agreement without giving away the outcome that matters."
    },
    {
      "id": "vip-03",
      "module": "Events",
      "title": "Fearless Business During Times of Change with Randy Ferguson",
      "format": "video",
      "duration": "1h 16m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=lmMeMkLXx4rIuWjgSFubeULLFSyq9nWx",
      "body": "A Colorado Mastermind session about making business decisions while the market, the plan, or the world around you is changing."
    },
    {
      "id": "vip-04",
      "module": "Events",
      "title": "Goal Setting with David Bee",
      "format": "video",
      "duration": "1h 07m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=eeD6oxXJi2d6KlBwTrUglLcr5wy40zfG",
      "body": "A working session on setting goals that can survive contact with a real schedule and turn into concrete next actions."
    },
    {
      "id": "vip-05",
      "module": "Events",
      "title": "Matters of Mindset with Amanda Metzger",
      "format": "video",
      "duration": "40m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=p6eH3XUQCopdgomW9BsHoQd5PyTyTC68",
      "body": "A conversation about the beliefs, reactions, and internal patterns that shape how a person approaches difficult work."
    },
    {
      "id": "vip-06",
      "module": "Events",
      "title": "Social Media Marketing with Aimee (Part 1)",
      "format": "video",
      "video_url": "https://api.vadoo.tv/landing_page?vid=XayswQDQtRToeS1dLX99wDS0ItKBC-q0",
      "body": "Part one of a practical Colorado Mastermind training on social media strategy, communication, and reaching the right audience.\n\nNote: This Vadoo recording wraps a YouTube video whose owner disabled third-party embedding. If the inline player shows an embed restriction, use Open video in new tab."
    },
    {
      "id": "vip-07",
      "module": "Events",
      "title": "Social Media Marketing with Aimee (Part 2)",
      "format": "video",
      "duration": "53m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=BpzEKcYcUiR8u1kv5DHYpJahz3UKHUxD",
      "body": "Part two of the social media marketing training, continuing the strategy and implementation work from the first session."
    },
    {
      "id": "vip-08",
      "module": "Curated interviews",
      "title": "Use Your Difference to Make a Difference with Tayo Rockson",
      "format": "video",
      "duration": "46m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=mROnHs5vsS7Y4Ql2Hnpafcb1yka9ALrT",
      "body": "Tayo Rockson joins David Bee to discuss identity, difference, communication, and using personal experience in service of meaningful work."
    },
    {
      "id": "vip-09",
      "module": "Curated interviews",
      "title": "Exit Your Business Rich - Michelle Seiler Tucker",
      "format": "video",
      "duration": "37m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=P9R6HODF763O3guonR7OpGYwyprdEweX",
      "body": "Michelle Seiler Tucker discusses building a business with value beyond its owner and preparing it for a strong eventual exit."
    },
    {
      "id": "vip-10",
      "module": "Curated interviews",
      "title": "Building a Co-working Business with Chad Johnson",
      "format": "video",
      "duration": "43m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=8ymfdfoCanqKp0aVT4bp8xJl28VbX1P0",
      "body": "Chad Johnson joins David Bee to discuss co-working, physical community, entrepreneurship, and building a business around how people work."
    },
    {
      "id": "vip-11",
      "module": "Curated interviews",
      "title": "Your Personal Brand is Your Future with Professor Nez of #NezNation!",
      "format": "video",
      "duration": "53m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=QjvWCPRwavz0JswddcJ10uiR8MA85Qpm",
      "body": "Professor Nez joins David Bee for a conversation about personal branding, live video, visibility, and building trust online."
    },
    {
      "id": "vip-12",
      "module": "Curated interviews",
      "title": "Working like a Spartan with Jeremy Knauff",
      "format": "video",
      "duration": "51m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=HylYIPhybLZjBQBio7SDdfWkklOvM1CM",
      "body": "Jeremy Knauff joins David Bee to discuss disciplined execution, entrepreneurship, marketing, and doing difficult work consistently."
    },
    {
      "id": "vip-13",
      "module": "Curated interviews",
      "title": "Healing Your Money Wounds - with Trevor Mickelson",
      "format": "video",
      "duration": "1h 11m",
      "video_url": "https://api.vadoo.tv/landing_page?vid=0X3G3njNqTX8ex7e2Ky3sBFR7vw9N1zR",
      "body": "Trevor Mickelson joins David Bee for a conversation about money beliefs, old financial wounds, and the decisions those beliefs quietly influence."
    }
  ]
  $vip$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_course_grants (user_id, course_id, grant_kind, source_kind, source_ref, status)
select u.id, c.id, 'gift', 'product', 'product:vip-vault-existing', 'active'
from public.users u
join public.solution_vault_courses c on c.slug = 'vip-vault'
where public.member_has_app(u.id, 'vault')
on conflict (user_id, course_id, source_kind, source_ref) do update
set status = 'active', revoked_at = null, updated_at = now();

insert into public.solution_vault_course_grants (user_id, course_id, grant_kind, source_kind, source_ref, status)
select u.id, c.id, 'gift', 'test', 'test:classroom-vip-vault-sample', 'active'
from public.users u
join public.solution_vault_courses c on c.slug = 'vip-vault'
where u.email = 'momentum-hub-test@ancientcosmic.com'
on conflict (user_id, course_id, source_kind, source_ref) do update
set status = 'active', revoked_at = null, updated_at = now();
