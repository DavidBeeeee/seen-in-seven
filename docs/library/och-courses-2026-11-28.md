# OnlineCourseHost Courses & Vadoo Embed Inventory (WBR-501, 2026-11-28 overnight)

Companion to `docs/library/inventory-2026-11-19.md`. Inspected live in headless Chrome against `coloradomastermind.onlinecoursehost.com` (signed out; Login shown) on 2026-11-29T05:35Z-05:41Z.

## Rebuilt sample course on this branch

- **VIP Vault Colorado Mastermind** (`/courses/vipcomm`)
  - Modules & lessons: **2 modules, 13 lessons** in exact OCH order:
    - Module 1 `Events` (7 lessons):
      1. `Scale Your Leadership with Anastasia Button` -> Vadoo `yGXP4etaTYfQmfkQNFX7dawEslN4v4U9` (**plays embedded**, readyState 4, 9647s)
      2. `The Art of Negotiation with Elizabeth Suarez` -> Vadoo `nudoCUIjwreAioE0Eeaq5hBscTPMNJWw` (**plays embedded**, readyState 4, 5268s)
      3. `Fearless Business During Times of Change with Randy Ferguson` -> Vadoo `lmMeMkLXx4rIuWjgSFubeULLFSyq9nWx` (**plays embedded**, readyState 4, 4598s)
      4. `Goal Setting with David Bee` -> Vadoo `eeD6oxXJi2d6KlBwTrUglLcr5wy40zfG` (**plays embedded**, readyState 4, 4048s)
      5. `Matters of Mindset with Amanda Metzger` -> Vadoo `p6eH3XUQCopdgomW9BsHoQd5PyTyTC68` (**plays embedded**, readyState 4, 2420s)
      6. `Social Media Marketing with Aimee (Part 1)` -> Vadoo `XayswQDQtRToeS1dLX99wDS0ItKBC-q0` (**blocked embedded**: Vadoo wraps YouTube `https://youtu.be/7qkx3ildUh8`, and YouTube refuses playback with `"Playback on other Websites has been disabled by the video owner."` Also fails on Vadoo's own `landing_page` wrapper; direct YouTube link or re-upload to Vadoo CDN is required)
      7. `Social Media Marketing with Aimee (Part 2)` -> Vadoo `BpzEKcYcUiR8u1kv5DHYpJahz3UKHUxD` (**plays embedded**, readyState 4, 3202s)
    - Module 2 `Curated interviews` (6 lessons):
      8. `Use Your Difference to Make a Difference with Tayo Rockson` -> Vadoo `mROnHs5vsS7Y4Ql2Hnpafcb1yka9ALrT` (**plays embedded**, readyState 4, 2780s)
      9. `Exit Your Business Rich - Michelle Seiler Tucker` -> Vadoo `P9R6HODF763O3guonR7OpGYwyprdEweX` (**plays embedded**, readyState 4, 2272s)
      10. `Building a Co-working Business with Chad Johnson` -> Vadoo `8ymfdfoCanqKp0aVT4bp8xJl28VbX1P0` (**plays embedded**, readyState 4, 2617s)
      11. `Your Personal Brand is Your Future with Professor Nez of #NezNation!` -> Vadoo `QjvWCPRwavz0JswddcJ10uiR8MA85Qpm` (**plays embedded**, readyState 4, 3230s)
      12. `Working like a Spartan with Jeremy Knauff` -> Vadoo `HylYIPhybLZjBQBio7SDdfWkklOvM1CM` (**plays embedded**, readyState 4, 3082s)
      13. `Healing Your Money Wounds - with Trevor Mickelson` -> Vadoo `0X3G3njNqTX8ex7e2Ky3sBFR7vw9N1zR` (**plays embedded**, readyState 4, 4276s)
  - Vadoo host headers: `https://api.vadoo.tv/iframe_test?id=<vid>` returns HTTP 200 with no `X-Frame-Options` and no `Content-Security-Policy` frame-ancestors restriction.
  - Missing OCH-login source for this course: any extra per-lesson text notes or downloadable resources inside OCH `/courses/vipcomm` sit behind the `$597` / login gate and could not be read without David signed in.

## Remaining OnlineCourseHost courses (lessons, known Vadoo IDs, and missing sources)

| Course | OCH path | Modules & lessons | Known Vadoo IDs | Missing OCH-login sources |
|---|---|---|---|---|
| **Welcome Package!** | `/courses/3stepsuccess` (Free) | 1 module (`The Template`), 5 lessons (3 text-only, 2 downloads) | None visible signed out; Drive has `Free Stuff/Three Steps to Success Template.mp4` (`181,299,534` bytes) | Lesson bodies for `Introduction`, `Conclusion`; exact Vadoo ID for `3 Steps To Success [Webinar]`; exact OCH download for `8 EZ Steps`; OCH byte-check for `IDK WTF` PDF |
| **The EZ 8 Steps to Start Your Company** | `/courses/ez8steps?couponCode=MASTERMIND` (Free w/ coupon) | 1 module (`Digital Guide`), 1 lesson (`Let's Start!`, 1 download) | None | Digital guide download file (not located in Drive/Downloads; behind OCH login) |
| **IDKWTF Media Kit** | `/courses/idkwtfmediakit` (Free) | 1 module (`Download Media Kit`), 1 lesson (`Click Here`, 1 download) | None | OCH download byte-check against Drive `IDKWTF Podcast... Media Kit (6-2023).pdf` |
| **Science Based Mindset Toolkit** | `/courses/sciencebasedtools` ($497) | 6 modules, 10 lessons (1 video 1:03, 9 text-only) | None visible signed out | All 10 lesson bodies and the 1:03 video Vadoo ID (behind OCH login) |
| **7 Videos in 7 Days** | `/courses/contentchallenge` ($311) | 11 lessons (2 videos, 2 downloads, 7 text-only) | None visible signed out | All lesson bodies, 2 video IDs, and 2 downloads (behind OCH login; superseded by SeenInSeven) |
| **3 Reasons You've Failed In The Past** | `/courses/3reasonswhy` ($297) | 1 module (`Webinar`), 5 lessons (5 text-only) | None visible signed out | All 5 lesson bodies and any embedded webinar video IDs (behind OCH login) |
| **The Exit Escalator Engine** | `/courses/exit-escalator-engine` ($1,477) | 7 lessons (1 video 1:49, 2 downloads, 4 text-only) | None visible signed out | All 7 lesson bodies, 1 video ID, and 2 downloads (behind OCH login) |
| **Content Clarity Gift Pack** | `/courses/content-clarity-gift-pack` ($497) | 1 module (`Digital Download Info`), 2 lessons (2 downloads) | None | OCH download byte-check for `5E Framework` and `The Content Toolkit` |
| **Digital Guide Bundle** | `/courses/guidebundle` ($21) | 4 modules, 4 lessons (4 downloads) | None | OCH download files for `Evening Reflection Guide` and `8 EZ Steps`, plus byte-checks for `IDK WTF`, `Mastermind Action Guide`, `Goal Setting Workbook` |
| **The Six Fix** | `/courses/10?couponCode=MASTERMIND` | Unknown (infinite loading skeleton on OCH) | None | Broken on OCH itself; needs original source file from David |
