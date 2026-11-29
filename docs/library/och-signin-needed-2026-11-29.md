# OnlineCourseHost Courses Requiring David's Sign-In (2026-11-29)

All 11 reachable OnlineCourseHost courses have been rebuilt into the Studio Classroom (`supabase_migrations/2026-11-29-classroom-vip-vault-sample.sql` and `supabase_migrations/2026-11-29-classroom-och-courses.sql`) with their real module outlines, lesson titles, covers, and any content readable without signing in as David.

Where lesson bodies, videos, or downloadable files sit behind OCH sign-in (`Start Course`, `Buy Now`, or `Private course`), the Classroom shows an honest coming-soon note rather than inventing content.

## Summary of What Still Needs David's OCH Sign-In

| Course | OCH URL | Already Rebuilt Without Sign-In | Needs David's OCH Sign-In |
|---|---|---|---|
| **VIP Vault Colorado Mastermind** | `/courses/vipcomm` | All 2 modules, all 13 lesson titles, all 13 Vadoo video IDs (`12` play embedded, Aimee Part 1 has new-tab fallback), cover image | Any extra written notes or file downloads inside OCH lessons; plus optional re-upload of Aimee Part 1 (`XayswQDQtRToeS1dLX99wDS0ItKBC-q0`) to Vadoo CDN so YouTube no longer blocks inline embedding |
| **Welcome Package!** | `/courses/3stepsuccess` | Module `The Template`, all 5 lesson titles, cover image | Full text for `Introduction` and `Conclusion`; exact Vadoo/video URL for `3 Steps To Success [Webinar]`; exact PDF download files for `IDK WTF I'm Doing... And It's Okay!` and `8 EZ Steps` |
| **The EZ 8 Steps to Start Your Company** | `/courses/ez8steps?couponCode=MASTERMIND` | Module `Digital Guide`, lesson `Let's Start!`, cover image | The digital guide download file (behind Private invitation gate) |
| **IDKWTF Media Kit** | `/courses/idkwtfmediakit` | Module `Download Media Kit`, lesson `Click Here`, cover image | Exact OCH download file (and byte-check vs Drive `IDKWTF Podcast... Media Kit (6-2023).pdf`) |
| **Science Based Mindset Toolkit [Advanced Course]** | `/courses/sciencebasedtools` | All 6 modules, all 10 lesson titles, `1:03` duration on lesson 1, cover image | All 10 lesson bodies and the `1:03` video URL (and any other lesson videos/downloads) |
| **7 Videos in 7 Days: The Script Builder Challenge.** | `/courses/contentchallenge` | All 5 sections, 11 lesson slots, Lesson 1 full text + `1:49` BunnyCDN video stream, cover image | Titles for 1 lesson in Section 2 (`The Script Builder Tool`) and 2 lessons in Section 3 (`Explanation on WHY this works`); full bodies, video URLs, and downloads for Lessons 2 through 11 |
| **3 Reasons You've Failed In The Past... [Mini Course]** | `/courses/3reasonswhy` | Module `Webinar`, all 5 lesson titles, cover image | All 5 lesson bodies and any webinar video embeds |
| **The Exit Escalator Engine: Your Freedom Machine - (Exscalator)** | `/courses/exit-escalator-engine` | All 6 sections, 7 lesson slots, Lesson 1 `1:49` BunnyCDN video stream, cover image | Titles for the 2 lessons in `Bonuses!`; full bodies, links, and downloads for Lessons 2 through 7 |
| **The Content Clarity Gift Pack** | `/courses/content-clarity-gift-pack` | Module `Digital Download Info`, both lesson titles, cover image | Exact OCH download files for both lessons (`Here Is Your Digital Download` and `The Content Toolkit`) |
| **Digital Guide Bundle** | `/courses/guidebundle` | All 4 modules, all 4 lesson titles, cover image | Exact OCH download files for all 4 guides (`IDKWTF`, `Evening Reflection Guide`, `Mastermind Action Guide`, `Ultimate Goal Setting Workbook`) |
| **One Month Unlimited Teamwork Sessions with David Bee** | `/courses/workwithbee` | Module `Book your first session!`, lesson `Click here to start: Let's do it!`, cover image | Booking link and onboarding instructions inside the lesson |

## Broken on OnlineCourseHost Itself

- **The Six Fix** (`/courses/10?couponCode=MASTERMIND`): Renders only the empty navigation shell (`<main>` never loads). Needs the original source file or recording directly from David before it can be added to the Classroom or Book Shelf.
