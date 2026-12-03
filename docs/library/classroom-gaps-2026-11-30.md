# Studio Classroom Lesson Body and Resource Gaps (WBR-501, 2026-11-30)

Audited on 2026-12-01 (2026-11-30 `agnight` shift) by querying production Supabase `my_classroom_courses()` as `momentum-hub-test@ancientcosmic.com` and cross-checking `supabase_migrations/2026-11-29-classroom-och-courses.sql`, `assets/vault/samples/och-courses-preview.json`, and `origin/wbr-508-latemorning-20261130` (`docs/library/vadoo-map-2026-11-30.md` + `supabase_migrations/2026-11-30-classroom-vadoo.sql`).

## Executive Summary

- **Live in production right now (`my_classroom_courses()`):** **5 courses** (`26` lessons total) are visible to the test member:
  - **1 course has `status = 'published'` in production:** `welcome-package` (`5` lessons).
  - **4 courses have `status = 'unpublished'` in production:** `science-based-mindset-toolkit` (`10` lessons), `3-reasons-youve-failed` (`5` lessons), `content-clarity-gift-pack` (`2` lessons), and `digital-guide-bundle` (`4` lessons).
  - **Placeholder lesson bodies (live):** **26 of 26 lessons** (`100%`) still carry OnlineCourseHost sign-in placeholder text (`"This lesson's ... sit behind OnlineCourseHost sign-in and are coming soon."`).
  - **Attached resources (live):** **0 of 26 lessons** have any attached `resources` (`null` across every lesson). Note that 7 of the 8 PDF downloads already exist separately on the Studio Book Shelf or Worksheets shelf, while `Evening Reflection Guide` was retired from the shelf on 2026-11-29.
  - **Videos (live vs pending branch):** **0 of 26 lessons** have `video_url` in production right now. On unmerged branch `wbr-508-latemorning-20261130` (`5b2c6eec`), additive migration `2026-11-30-classroom-vadoo.sql` attaches **15** verified Vadoo video URLs (`1` in `welcome-package`, `9` in `science-based-mindset-toolkit`, `5` in `3-reasons-youve-failed`), leaving **11** lessons without Vadoo matches (3 text/notes lessons and 8 PDF download lessons).
- **Additional `published` courses pending in `supabase_migrations/2026-11-29-classroom-och-courses.sql` (not yet applied to production):**
  - `ez-8-steps` (`The EZ 8 Steps to Start Your Company`, `published`, `1` lesson): `1/1` OCH placeholder body, `0` attached resources (PDF book already live on Studio Book Shelf as `ez-8-steps`).
  - `idkwtf-media-kit` (`IDKWTF Media Kit`, `published`, `1` lesson): `1/1` OCH placeholder body, `0` attached resources (Drive holds `IDKWTF Podcast... Media Kit (6-2023).pdf`).

---

## Part 1: Live Production `published` Course (`5` Lessons)

### 1. `welcome-package` - Welcome Package! (`status: published` in production)

`5` lessons: **5/5** OCH placeholder bodies, **0/5** attached resources, **0/5** live videos (`1` Vadoo video pending on `wbr-508-latemorning-20261130`).

| Lesson ID | Module | Lesson Title | Format | Live Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `lesson-1` | `The Template` | `Introduction` | `text` | **OCH placeholder** (`"This lesson's opening notes sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None (text lesson; no Vadoo match) |
| `lesson-2` | `The Template` | `3 Steps To Success [Webinar]` | `video` | **OCH placeholder** (`"This lesson's webinar video and notes sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `gUkrR2SiJxdgQGiEaRUqBbqWXRyCZyE9` (`36:57`) pending on `wbr-508` |
| `lesson-3` | `The Template` | `IDK WTF I'm Doing... And It's Okay! [Book Download]` | `text` | **OCH placeholder** (`"This lesson's book download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `idk-wtf-im-doing`) | None (PDF download) |
| `lesson-4` | `The Template` | `8 EZ Steps to Start Your Business [Digital Guide Download]` | `text` | **OCH placeholder** (`"This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `ez-8-steps`) | None (PDF download) |
| `lesson-5` | `The Template` | `Conclusion` | `text` | **OCH placeholder** (`"This lesson's closing notes sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None (text lesson; no Vadoo match) |

---

## Part 2: Additional `published` Courses Defined in `2026-11-29-classroom-och-courses.sql` (Not Yet Live in Production)

These two free courses are marked `status = 'published'` in `supabase_migrations/2026-11-29-classroom-och-courses.sql` on `main`, but that migration has not been applied to production Supabase yet (`my_classroom_courses()` did not return them tonight).

### 2. `ez-8-steps` - The EZ 8 Steps to Start Your Company (`published` in migration; absent in live RPC)

`1` lesson: **1/1** OCH placeholder body, **0/1** attached resources.

| Lesson ID | Module | Lesson Title | Format | Migration Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `lesson-1` | `Digital Guide` | `Let's Start!` | `text` | **OCH placeholder** (`"This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `ez-8-steps`) | None (PDF download) |

### 3. `idkwtf-media-kit` - IDKWTF Media Kit (`published` in migration; absent in live RPC)

`1` lesson: **1/1** OCH placeholder body, **0/1** attached resources.

| Lesson ID | Module | Lesson Title | Format | Migration Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `lesson-1` | `Download Media Kit` | `Click Here` | `text` | **OCH placeholder** (`"This lesson's media kit download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Drive holds `IDKWTF Podcast... Media Kit (6-2023).pdf`) | None (PDF download) |

---

## Part 3: Remaining Active Classroom Courses Returned by `my_classroom_courses()` (`status: unpublished`, `21` Lessons)

These four courses are live in production Supabase for `momentum-hub-test@ancientcosmic.com` (currently `status: unpublished`). All **21** lessons still have OCH placeholder bodies and **0** attached resources.

### 4. `science-based-mindset-toolkit` - Science Based Mindset Toolkit [Advanced Course] (`10` lessons)

`10/10` OCH placeholder bodies, `0/10` attached resources, `0/10` live videos (`9` Vadoo videos pending on `wbr-508-latemorning-20261130`).

| Lesson ID | Module | Lesson Title | Format | Live Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `smt-01` | `Module 01 - Introduction` | `Welcome and Congratulations!` | `video` | **OCH placeholder** (`"This lesson's video and lesson notes sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `xWAOR9guvN9XsfhFjGvPmTx6We8oLnbT` (`1:03`) pending on `wbr-508` |
| `smt-02` | `Module 01 - Introduction` | `Acknowledgement` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None (text/notes lesson) |
| `smt-03` | `Module 02` | `Trauma Model Introduction` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `v1TprVJvFGMT1j1B6ErzMF117NSHIwtu` (`0:44`) pending on `wbr-508` |
| `smt-04` | `Module 02` | `The Language of Understanding` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `jHsMtPSL0FXJPt0TtHT7BsK6HRacKVCv` (`16:24`) pending on `wbr-508` |
| `smt-05` | `Module 03` | `Understanding Even Deeper` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `GYEoB6WuK82WZGHak1ukhemWYvVDbqXc` (`9:49`) pending on `wbr-508` |
| `smt-06` | `Module 04` | `Introduction to "The Root"` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `ocM7sarD8dtcFRp6GK6uou3B921XeEO4` (`0:43`) pending on `wbr-508` |
| `smt-07` | `Module 04` | `The Root Cause` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `VM7BAE8YZXM7jLBbut5lmOdVhH18fRZP` (`15:08`) pending on `wbr-508` |
| `smt-08` | `Module 05` | `Science Based Tools` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `bx3V0aQe5zbhAOvrjMNrpzjZy2EmYU0b` (`5:54`) pending on `wbr-508` |
| `smt-09` | `Module 06` | `"The Money Stuff" - Introduction` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `eJCiL9x2a8Vbxvmm2H61WzuVX0E8kvmc` (`0:59`) pending on `wbr-508` |
| `smt-10` | `Module 06` | `"The Money Stuff" - Deep Dive` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `gKvdjqfRKSHTlrVlCSmgMsiA0GFM96cd` (`17:45`) pending on `wbr-508` |

### 5. `3-reasons-youve-failed` - 3 Reasons You've Failed In The Past... [Mini Course] (`5` lessons)

`5/5` OCH placeholder bodies, `0/5` attached resources, `0/5` live videos (`5` Vadoo videos pending on `wbr-508-latemorning-20261130`).

| Lesson ID | Module | Lesson Title | Format | Live Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `3r-01` | `Webinar` | `Introduction` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `u0cNIA3J5H4VIijkkHhez94C7gwLfz2B` (`12:23`) pending on `wbr-508` |
| `3r-02` | `Webinar` | `Lesson 01 - Internal Scripts` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `Gel4UQ00E0sBwM2X7IZHle47moI5cjY0` (`14:09`) pending on `wbr-508` |
| `3r-03` | `Webinar` | `Lesson 02 - Core Values` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `KOW1Evy1ncO4CXS8YU7xMpiTPAnigKtk` (`9:49`) pending on `wbr-508` |
| `3r-04` | `Webinar` | `Lesson 03 - Human Needs` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `wBbriNhUI9rxscBrHtBE78oF4KDbZhej` (`19:29`) pending on `wbr-508` |
| `3r-05` | `Webinar` | `Lesson 04 - The Extreme` | `text` | **OCH placeholder** (`"This lesson's notes and files sit behind OnlineCourseHost sign-in and are coming soon."`) | None | None live; Vadoo `vsL6KhHzyiuHM6jAuxG2IqoAVJn0bhXE` (`14:58`) pending on `wbr-508` |

### 6. `content-clarity-gift-pack` - The Content Clarity Gift Pack (`2` lessons)

`2/2` OCH placeholder bodies, `0/2` attached resources.

| Lesson ID | Module | Lesson Title | Format | Live Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `ccg-01` | `Digital Download Info` | `Here Is Your Digital Download` | `text` | **OCH placeholder** (`"This lesson's digital download file sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `5e-framework`) | None (PDF download) |
| `ccg-02` | `Digital Download Info` | `The Content Toolkit - The complete list of the best apps, websites, tips, tricks, and hacks for social media content!` | `text` | **OCH placeholder** (`"This lesson's toolkit download file sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `content-toolkit`) | None (PDF download) |

### 7. `digital-guide-bundle` - Digital Guide Bundle (`4` lessons)

`4/4` OCH placeholder bodies, `0/4` attached resources.

| Lesson ID | Module | Lesson Title | Format | Live Body State | Attached Resources | Video Status |
|---|---|---|---|---|---|---|
| `dgb-01` | `IDKWTF I'm Doing... And its okay! [Digital Book]` | `IDKWTF I'm Doing... And It's Okay! 4 steps taking you from OVERWHELM into ACTION` | `text` | **OCH placeholder** (`"This lesson's digital book download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `idk-wtf-im-doing`) | None (PDF download) |
| `dgb-02` | `Evening Reflection Guide` | `Evening Reflection Guide: Author Teresa Marick` | `text` | **OCH placeholder** (`"This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (book retired from shelf 2026-11-29) | None (PDF download) |
| `dgb-03` | `Mastermind Action Guide` | `Mastermind Action Guide: Author David Bee` | `text` | **OCH placeholder** (`"This lesson's digital guide download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Book Shelf holds `mastermind-action-document`) | None (PDF download) |
| `dgb-04` | `Ultimate Goal Setting Workbook` | `Download Here` | `text` | **OCH placeholder** (`"This lesson's workbook download sit behind OnlineCourseHost sign-in and are coming soon."`) | None attached on lesson (Worksheets shelf holds `goal-setting-workbook`) | None (PDF download) |

---

## Part 4: Other OCH Courses on `2026-11-29-classroom-och-courses.sql` / `2026-11-29-classroom-vip-vault-sample.sql` (Not in Live `my_classroom_courses()`)

- `vip-vault` (`13` lessons, `unpublished` in migration): all 13 lessons have Vadoo video IDs (`12` embed, Aimee Part 1 links out); no OCH text notes or downloadable resources extracted (`och-signin-needed-2026-11-29.md`).
- `7-videos-in-7-days` (`11` lessons, `unpublished` in migration): `7v-01` has orientation text + Bunny CDN URL (`1:49`, superseded by SeenInSeven); `7v-02` through `7v-11` (`10/11`) are OCH placeholders, `0` attached resources.
- `exit-escalator-engine` (`7` lessons, `unpublished` in migration): `eee-01` has orientation note + Bunny CDN URL (`1:49`); `eee-02` through `eee-07` (`6/7`) are OCH placeholders, `0` attached resources.
- `one-month-unlimited-teamwork` (`1` lesson, `unpublished` in migration): `omt-01` (`1/1`) is an OCH placeholder, `0` attached resources.

## Next Unblocking Actions

1. Apply and read back `supabase_migrations/2026-11-29-classroom-och-courses.sql` and `supabase_migrations/2026-11-30-classroom-vadoo.sql` (on `wbr-508-latemorning-20261130`) in Supabase so all 15 matched Vadoo videos and `ez-8-steps` / `idkwtf-media-kit` are live.
2. Pull the remaining 3 text lesson bodies (`welcome-package` `Introduction` & `Conclusion`, `science-based-mindset-toolkit` `Acknowledgement`) and verify/attach resource links or downloads from David's signed-in OnlineCourseHost Chrome session (noted in `state/TODAY.md` 12:35 p.m. ET correction as already signed in on Mac Chrome).
