# Welcome Package! lesson text, pulled 2026-12-01 (WBR-499)

Source course: https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess
Pulled from: David's existing signed-in OnlineCourseHost session in Mac Chrome (no new sign-in), 2026-12-01 about 10:38 p.m. ET.
Result: **5 of 5 lessons read.** OCH lists the course as 5 lessons (2 downloads, 3 text-only); the webinar lesson is a Vadoo video with no text.
Migration: `supabase_migrations/2026-12-01-classroom-welcome-package-lessons.sql` (additive, not applied; also sets the course cover to `/assets/covers/welcome-package-cover.png`, WBR-509). Raw text: `docs/library/welcome-package-lessons-2026-12-01.json`.

| # | Lesson | OCH source URL | What OCH has | What the migration writes |
|---|---|---|---|---|
| 1 | Introduction | https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess/1/lessons/1 | Reading | Full OCH reading text, verbatim. |
| 2 | 3 Steps To Success [Webinar] | https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess/1/lessons/2 | Video only (Vadoo iframe vid=gUkrR2SiJxdgQGiEaRUqBbqWXRyCZyE9); OCH lesson carries no text | Two-sentence intro written from the OCH course description (the OCH lesson has no text). The video stays with the pending Vadoo migration (2026-11-30-classroom-vadoo.sql, lesson-2, 36:57). |
| 3 | IDK WTF I'm Doing... And It's Okay! [Book Download] | https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess/1/lessons/3 | Download: IDKWTF I'm Doing Digital Book - Vision to Venture(v05.24).pdf; about text 'Click the image above to download today!' | Pointer to the IDK WTF book already in the Studio Library, plus a summary from the OCH course description. OCH text was only "Click the image above to download today!". |
| 4 | 8 EZ Steps to Start Your Business [Digital Guide Download] | https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess/1/lessons/4 | Download: 8 EZ Steps.pdf; no lesson text | Pointer to The EZ 8 Steps book already in the Studio Library, plus a summary from the OCH course description. OCH has no text. |
| 5 | Conclusion | https://coloradomastermind.onlinecoursehost.com/courses/3stepsuccess/1/lessons/5 | Reading | Visible body: David's verbatim text up to "That’s why I put together the Colorado Mastermind community". Full verbatim text in draft_body (not rendered) because it carries the old VIP offer. |

## Decision for David (not a blocker)

The OCH Conclusion sells VIP access for "less than $1 a week" with a "$800 Value" coaching month and lists David's phone and email. I did not put that pitch in front of members. When David names the current offer and wording, move `draft_body` into `body` (or rewrite the close) with one more additive patch.

## Before applying

1. Apply after `2026-11-29-classroom-och-courses.sql` (it creates the lesson ids), in either order with `2026-11-30-classroom-vadoo.sql` (it only touches format, video_url and duration).
2. Read back: `select elem->>'id', left(elem->>'body', 60), elem ? 'draft_body' from solution_vault_courses, jsonb_array_elements(lessons) elem where slug = 'welcome-package';` should show 5 rows and no "coming soon" text.
