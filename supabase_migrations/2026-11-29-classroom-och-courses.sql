-- Solution Vault Classroom: rebuild all remaining OnlineCourseHost courses (WBR-499, WBR-501).
-- Upserts the 10 remaining OCH courses found in the 2026-11-29 probe with their real outlines,
-- lesson titles, signed-out free preview content/video where reachable, and honest coming-soon
-- notes where lesson bodies sit behind OCH sign-in.
-- Preserves existing 'published' status on already-published free courses; keeps gated courses
-- 'unpublished' with test grants for momentum-hub-test@ancientcosmic.com until David approves.

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'welcome-package',
  'Welcome Package!',
  'Digital Guide, Full Course, and Full Book',
  'Your starting walkthrough from Colorado Mastermind: clarify what you are building, watch the 3 Steps To Success webinar, and grab the starter guides.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FEqJrlNhed3FbFw6RUjrG%2Fthumbnail%2Fthumb_vkOrIbiv8q2G8oVz3V1X.webp?alt=media',
  'published',
  10,
  $course_welcome_package$
[
  {
    "id": "lesson-1",
    "module": "The Template",
    "title": "Introduction",
    "format": "text",
    "body": "This lesson's opening notes sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "lesson-2",
    "module": "The Template",
    "title": "3 Steps To Success [Webinar]",
    "format": "video",
    "body": "This lesson's webinar video and notes sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "lesson-3",
    "module": "The Template",
    "title": "IDK WTF I'm Doing... And It's Okay! [Book Download]",
    "format": "text",
    "body": "This lesson's book download sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "lesson-4",
    "module": "The Template",
    "title": "8 EZ Steps to Start Your Business [Digital Guide Download]",
    "format": "text",
    "body": "This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "lesson-5",
    "module": "The Template",
    "title": "Conclusion",
    "format": "text",
    "body": "This lesson's closing notes sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_welcome_package$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'ez-8-steps',
  'The EZ 8 Steps to Start Your Company',
  'Complete with links and shortcuts',
  'A practical digital guide for getting a new company off the ground with direct links and shortcuts.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FWjteseROerQxAABpAmQr%2Fthumbnail%2Fthumb_PQc01cl2cI8apPmO3XT3.png?alt=media',
  'published',
  20,
  $course_ez_8_steps$
[
  {
    "id": "lesson-1",
    "module": "Digital Guide",
    "title": "Let's Start!",
    "format": "text",
    "body": "This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_ez_8_steps$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'idkwtf-media-kit',
  'IDKWTF Media Kit',
  'Book us on your show or have us speak at your event!',
  'Podcast guest and speaking media kit from Colorado Mastermind.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FKERJyJx5nwfEvj4ZiFKL%2Fthumbnail%2Fthumb_m1eT83SlqhSsH69Xxkgo.webp?alt=media',
  'published',
  30,
  $course_idkwtf_media_kit$
[
  {
    "id": "lesson-1",
    "module": "Download Media Kit",
    "title": "Click Here",
    "format": "text",
    "body": "This lesson's media kit download sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_idkwtf_media_kit$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'science-based-mindset-toolkit',
  'Science Based Mindset Toolkit [Advanced Course]',
  'For smart people who self-sabotage and know they should be doing better',
  'Six-module mindset and personal breakthroughs course from Colorado Mastermind.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FHqMwV8lBTvStf3cZahKw%2Fthumbnail%2Fthumb_4WGkmGB5LOHhyXOeMnUL.webp?alt=media',
  'unpublished',
  50,
  $course_science_based_mindset_toolkit$
[
  {
    "id": "smt-01",
    "module": "Module 01 - Introduction",
    "title": "Welcome and Congratulations!",
    "format": "video",
    "duration": "1:03",
    "body": "This lesson's video and lesson notes sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-02",
    "module": "Module 01 - Introduction",
    "title": "Acknowledgement",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-03",
    "module": "Module 02",
    "title": "Trauma Model Introduction",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-04",
    "module": "Module 02",
    "title": "The Language of Understanding",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-05",
    "module": "Module 03",
    "title": "Understanding Even Deeper",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-06",
    "module": "Module 04",
    "title": "Introduction to \"The Root\"",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-07",
    "module": "Module 04",
    "title": "The Root Cause",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-08",
    "module": "Module 05",
    "title": "Science Based Tools",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-09",
    "module": "Module 06",
    "title": "\"The Money Stuff\" - Introduction",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "smt-10",
    "module": "Module 06",
    "title": "\"The Money Stuff\" - Deep Dive",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_science_based_mindset_toolkit$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  '7-videos-in-7-days',
  '7 Videos in 7 Days: The Script Builder Challenge.',
  'The low-risk kickstarter designed to get you out of your head and in front of a camera this week',
  'The 5-section, 11-lesson video kickstarter from Colorado Mastermind. Includes the free orientation video and notes; remaining lessons unlock once pulled with David sign-in.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FoT8qZDmEYLrtf4bw3VOW%2Fthumbnail%2Fthumb_prefix_02126cbcJ4QjiTW6CAbA2cnkE5XA.jpg?alt=media',
  'unpublished',
  60,
  $course_7_videos_in_7_days$
[
  {
    "id": "7v-01",
    "module": "Section 1: Setup and Orientation",
    "title": "Welcome in!!!! Read This First",
    "format": "video",
    "duration": "1:49",
    "video_url": "https://och-videos-test.b-cdn.net/bcdn_token=HS256-oC6qJOz6rYi-kj8qvcA7sZUlxCiD7XxB2SEeeM0volo&expires=1796007600&token_path=%2Fh5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FoT8qZDmEYLrtf4bw3VOW%2FprotectedResources%2F6fj223agoDt5CBNCIo6Z%2F/h5jKHlAwlGU6EJXN1UOHWbzR5kY2/oT8qZDmEYLrtf4bw3VOW/protectedResources/6fj223agoDt5CBNCIo6Z/processed_vps2_mlfgrmrhteomno2k79t4.m3u8",
    "body": "Welcome to the 7-Day Kickstarter\n\nYou are officially in. Now let's get you moving. 😃\n\nYou just made a decision that most people will spend the next six months talking about but never actually doing. By joining this challenge, you have officially decided to stop being the best-kept secret in your industry.\n\n\n\n\nI am David Bee, and I want to personally congratulate you for crossing the line. 🙂\n\nThe Invisibility Tax\n\nYou are not here to watch hours of theory or study complex frameworks. You are here for one reason. You need to get your voice out of your head and in front of a camera. You have real experience and real skills. While you have been waiting to feel ready, someone with a fraction of your knowledge opened their phone, hit record, and started building the audience that belongs to you.\n\nThey are not more qualified than you. They simply showed up. Every day you stay off camera is another day the wrong people are filling the space that belongs to you. These gurus with hollow advice are collecting the clients and income that should be going to someone like you. Being good at what you do means nothing if nobody can find you. That ends today. 😐\n\nYour First Steps\n\nWe are keeping this simple so you can stay focused on the only thing that matters. You must hit record. 📱\n\nWatch the Welcome Video. It is short and to the point. It sets the stage for the psychological architecture we are building together over the next seven days.\nAccept the Pace. You can do these seven videos in seven days or seven weeks. The goal is completion rather than speed. Your pace. Your terms. ⏳\nFind Where to Start. In the next lesson, we are going to identify your specific level. This allows the app to build scripts that actually sound like you and match your real world experience. 🎯\n\nThe old way was waiting until you felt ready. The new way is starting now because the people who need you most cannot find you yet.\n\nLet us solve that right now. I will see you in the next lesson to find exactly where you should start. 😊"
  },
  {
    "id": "7v-02",
    "module": "Section 1: Setup and Orientation",
    "title": "This Is Not \"Just\" a Posting Challenge. It’s a Transformation.",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-03",
    "module": "Section 1: Setup and Orientation",
    "title": "Identify Your Path: Basic or Intermediate and Why it Matters",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-04",
    "module": "Section 2: The Script Builder Tool",
    "title": "Section 2 Lesson (title behind OCH sign-in)",
    "format": "text",
    "body": "This lesson's title and lesson content sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-05",
    "module": "Section 3: Explanation on WHY this works",
    "title": "Section 3 Lesson 1 (title behind OCH sign-in)",
    "format": "text",
    "body": "This lesson's title and lesson content sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-06",
    "module": "Section 3: Explanation on WHY this works",
    "title": "Section 3 Lesson 2 (title behind OCH sign-in)",
    "format": "text",
    "body": "This lesson's title and lesson content sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-07",
    "module": "Section 4: Graduation!!!",
    "title": "Graduation! You Did It!!!!",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-08",
    "module": "Section 4: Graduation!!!",
    "title": "Next Steps and HUUUUGE [Secret Bonus]",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-09",
    "module": "Section 5: BONUSES!!!!",
    "title": "Converting Comments to Clients (The ROI Formula) - [Coming Soon]",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-10",
    "module": "Section 5: BONUSES!!!!",
    "title": "Download: The Content Creator's Toolbox",
    "format": "text",
    "body": "This lesson's download file sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "7v-11",
    "module": "Section 5: BONUSES!!!!",
    "title": "Production Secrets: The In-Depth Guide to Filming Short Form Content",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_7_videos_in_7_days$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  '3-reasons-youve-failed',
  '3 Reasons You''ve Failed In The Past... [Mini Course]',
  'It''s deeper than you think, but it''s not your fault',
  'Five-part mini course exploring internal scripts, core values, human needs, and moving past old roadblocks.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2Fat9vjs0px88OivT29j1t%2Fthumbnail%2Fthumb_jsGzs0Z9m1Ouu2MNmJ4C.webp?alt=media',
  'unpublished',
  70,
  $course_3_reasons_youve_failed$
[
  {
    "id": "3r-01",
    "module": "Webinar",
    "title": "Introduction",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "3r-02",
    "module": "Webinar",
    "title": "Lesson 01 - Internal Scripts",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "3r-03",
    "module": "Webinar",
    "title": "Lesson 02 - Core Values",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "3r-04",
    "module": "Webinar",
    "title": "Lesson 03 - Human Needs",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "3r-05",
    "module": "Webinar",
    "title": "Lesson 04 - The Extreme",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_3_reasons_youve_failed$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'exit-escalator-engine',
  'The Exit Escalator Engine: Your Freedom Machine - (Exscalator)',
  'Stop trading time for views and start building a machine that converts your unique voice into a predictable digital empire.',
  'Six-section roadmap covering Introduction, Next Step Navigator, StorySculpt AI, Certainty Sessions, The Boardroom, and Bonuses.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FCRU0hZqdJ5r36wxUSOmN%2Fthumbnail%2Fstorysculpt_ai_1772999613949.webp?alt=media',
  'unpublished',
  80,
  $course_exit_escalator_engine$
[
  {
    "id": "eee-01",
    "module": "Introduction",
    "title": "Welcome in!!!! Read This First",
    "format": "video",
    "duration": "1:49",
    "video_url": "https://och-videos-test.b-cdn.net/bcdn_token=HS256-oC6qJOz6rYi-kj8qvcA7sZUlxCiD7XxB2SEeeM0volo&expires=1796007600&token_path=%2Fh5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FoT8qZDmEYLrtf4bw3VOW%2FprotectedResources%2F6fj223agoDt5CBNCIo6Z%2F/h5jKHlAwlGU6EJXN1UOHWbzR5kY2/oT8qZDmEYLrtf4bw3VOW/protectedResources/6fj223agoDt5CBNCIo6Z/processed_vps2_mlfgrmrhteomno2k79t4.m3u8",
    "body": "Orientation welcome video from OnlineCourseHost. Additional lesson notes are coming soon."
  },
  {
    "id": "eee-02",
    "module": "The Next Step Navigator. - The Unstoppable To-Do List",
    "title": "Access your Strategic Roadmap App",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "eee-03",
    "module": "StorySculpt AI - The 5E Logic Engine",
    "title": "StoryScript AI",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "eee-04",
    "module": "The Certainty Session - Your Weekly Stress Free Implementation Call with David Bee",
    "title": "Book a Meeting here",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "eee-05",
    "module": "Featuring: The Boardroom - Your AI Council of Industry Experts [Beta]",
    "title": "Your AI Council of Industry Experts",
    "format": "text",
    "body": "This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "eee-06",
    "module": "Bonuses!",
    "title": "Bonus Lesson 1 (title behind OCH sign-in)",
    "format": "text",
    "body": "This lesson's title and lesson content sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "eee-07",
    "module": "Bonuses!",
    "title": "Bonus Lesson 2 (title behind OCH sign-in)",
    "format": "text",
    "body": "This lesson's title and lesson content sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_exit_escalator_engine$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'content-clarity-gift-pack',
  'The Content Clarity Gift Pack',
  'Unlocking the Secrets of Effective Communication',
  'Digital download pack pairing the 5E Framework breakdown and The Complete Content Toolkit.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2Fhr0yVqmsPdGWqNXTjEXH%2Fthumbnail%2FUntitled%20design%20(31).webp?alt=media',
  'unpublished',
  90,
  $course_content_clarity_gift_pack$
[
  {
    "id": "ccg-01",
    "module": "Digital Download Info",
    "title": "Here Is Your Digital Download",
    "format": "text",
    "body": "This lesson's digital download file sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "ccg-02",
    "module": "Digital Download Info",
    "title": "The Content Toolkit - The complete list of the best apps, websites, tips, tricks, and hacks for social media content!",
    "format": "text",
    "body": "This lesson's toolkit download file sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_content_clarity_gift_pack$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'digital-guide-bundle',
  'Digital Guide Bundle',
  'A collection of our favorite books to go from overwhelm and frustration to calmness and clarity',
  'Four digital guides: IDKWTF I am Doing, Evening Reflection Guide, Mastermind Action Guide, and Ultimate Goal Setting Workbook.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FTQ2W2pGBC9N0OybFEKUZ%2Fthumbnail%2Fthumb_prefix_02126cbc187nB8XuCnCPwOs7JgOf.webp?alt=media',
  'unpublished',
  100,
  $course_digital_guide_bundle$
[
  {
    "id": "dgb-01",
    "module": "IDKWTF I'm Doing... And its okay! [Digital Book]",
    "title": "IDKWTF I'm Doing... And It's Okay! 4 steps taking you from OVERWHELM into ACTION",
    "format": "text",
    "body": "This lesson's digital book download sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "dgb-02",
    "module": "Evening Reflection Guide",
    "title": "Evening Reflection Guide: Author Teresa Marick",
    "format": "text",
    "body": "This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "dgb-03",
    "module": "Mastermind Action Guide",
    "title": "Mastermind Action Guide: Author David Bee",
    "format": "text",
    "body": "This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."
  },
  {
    "id": "dgb-04",
    "module": "Ultimate Goal Setting Workbook",
    "title": "Download Here",
    "format": "text",
    "body": "This lesson's workbook download sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_digital_guide_bundle$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

insert into public.solution_vault_courses (slug, title, subtitle, description, cover_url, status, sort_order, lessons)
values (
  'one-month-unlimited-teamwork',
  'One Month Unlimited Teamwork Sessions with David Bee',
  'Accountability Buddy, Implementation Partner, or Mentor, we will get your task done; together!',
  'Coaching session onboarding for Unlimited Teamwork Sessions with David Bee.',
  'https://firebasestorage.googleapis.com/v0/b/onlinecoursehost-prod.appspot.com/o/h5jKHlAwlGU6EJXN1UOHWbzR5kY2%2FujojWuNvl4R6mwbxKFOZ%2Fthumbnail%2Fthumb_nGD7j1BHgcmEIx4K09Bl.webp?alt=media',
  'unpublished',
  110,
  $course_one_month_unlimited_teamwork$
[
  {
    "id": "omt-01",
    "module": "Book your first session!",
    "title": "Click here to start: Let's do it!",
    "format": "text",
    "body": "This lesson's booking instructions and link sit behind OnlineCourseHost sign-in and are coming soon."
  }
]
  $course_one_month_unlimited_teamwork$::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    subtitle = excluded.subtitle,
    description = excluded.description,
    cover_url = excluded.cover_url,
    status = case
      when public.solution_vault_courses.status = 'published' then 'published'
      else excluded.status
    end,
    sort_order = excluded.sort_order,
    lessons = excluded.lessons,
    updated_at = now();

-- Grant test member access to all rebuilt OCH courses so end-to-end Classroom verification works immediately after apply.
insert into public.solution_vault_course_grants (user_id, course_id, grant_kind, source_kind, source_ref, status)
select u.id, c.id, 'gift', 'test', 'test:classroom-och-rebuild', 'active'
from public.users u
join public.solution_vault_courses c on c.slug in (
  'welcome-package',
  'ez-8-steps',
  'idkwtf-media-kit',
  'science-based-mindset-toolkit',
  '7-videos-in-7-days',
  '3-reasons-youve-failed',
  'exit-escalator-engine',
  'content-clarity-gift-pack',
  'digital-guide-bundle',
  'one-month-unlimited-teamwork'
)
where u.email = 'momentum-hub-test@ancientcosmic.com'
on conflict (user_id, course_id, source_kind, source_ref) do update
set status = 'active', revoked_at = null, updated_at = now();
