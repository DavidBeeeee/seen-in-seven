# 3 Reasons You've Failed In The Past... [Mini Course]: OCH lesson text, Dec 2

WBR-499 / WBR-501. Pulled from David's existing signed-in OnlineCourseHost admin session (/courses/3reasonswhy), no new sign-in. Machine copy: `docs/library/och-lesson-text-2026-12-02.json`. Migration: `supabase_migrations/2026-12-02-classroom-och-lesson-text.sql` (generated, additive, NOT applied; branch `wbr-499-evening-20261202`). The course stays unpublished; nothing here changes status, price or grants.

**Finding:** OCH has no lesson text for this course. All five lessons are a Vadoo video with empty Notes. The five OCH video IDs match the Studio Vadoo map (`2026-11-30-classroom-vadoo.sql`) one for one, in order. The Studio bodies become a one-line pointer to the video instead of the "coming soon behind OnlineCourseHost sign-in" placeholder.

| Studio id | OCH lesson | Body |
| --- | --- | --- |
| 3r-01 | Introduction | Watch the lesson video above. |
| 3r-02 | Lesson 01 - Internal Scripts | Watch the lesson video above. |
| 3r-03 | Lesson 02 - Core Values | Watch the lesson video above. |
| 3r-04 | Lesson 03 - Human Needs | Watch the lesson video above. |
| 3r-05 | Lesson 04 - The Extreme | Watch the lesson video above. |

## Before this course is published

1. Apply the migration and read the lesson bodies back from production.
2. Recover the named OCH attachments into Studio, or accept shipping without them.
3. Decide who gets access (buyer mapping); publishing is a customer-access change.
