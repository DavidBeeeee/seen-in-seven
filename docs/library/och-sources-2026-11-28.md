# Library source record: what OnlineCourseHost actually serves (WBR-500, 2026-11-28 evening)

Companion to `docs/library/inventory-2026-11-19.md`. David's rule (11-28): the source of a Library
book is the document OnlineCourseHost serves. A Downloads or Drive PDF counts only when it is that
same document.

## How this was read, and the limit

- Read in David's Chrome on 2026-11-28 about 10:45 p.m. MT. Chrome was **not signed in** to
  `coloradomastermind.onlinecoursehost.com` (header shows Login). I did not sign in for him.
- Public product pages give each product's lesson list, lesson titles and file counts. Lesson bodies
  and the download files themselves sit behind "Premium Lesson / Buy Now" when signed out
  (checked on `/courses/guidebundle/1/lessons/1`).
- So for each title below, "OCH content" is the served outline, and the text source is the Drive
  file whose title, authors and cover match that OCH lesson. Byte-for-byte equality with the OCH
  download is **not** verified; it needs David signed in to OCH (one click on each download).
- `coloradomastermind.com/#tools` (read the same night) no longer links the IDK WTF book or the
  Mastermind Action Document directly. Its only direct PDF is the David Bee Service Menu (S3).

## Books and guides OCH serves, title by title

| # | Title | Where on OCH | OCH content (served outline) | Text source used or matched | Match |
|---|---|---|---|---|---|
| 1 | IDK WTF I'm Doing... And It's Okay! | Digital Guide Bundle `/courses/guidebundle` section 1 lesson 1 ("IDKWTF I'm Doing... And It's Okay! 4 steps taking you from OVERWHELM into ACTION", 1 download); Welcome Package `/courses/3stepsuccess` lesson 3 "[Book Download]" | Book, 4 steps + intro + summary, authors David Bee and Teresa Marick | Drive `IDK WTF I'm Doing... And it's okay! Digital Copy.pdf` (id 1B8BUBo239n0GmZ5F12VfN9nXDWCEwwOl, 2023-01-23, 1,690,589 bytes, 29 pages) | Title, authors, subtitle "4 steps taking you from overwhelm into action" and bundle cover match. **Rebuilt tonight as the sample.** |
| 2 | Evening Reflection Guide (Teresa Marick) | guidebundle section 2, 1 download | Guide, 1 file | Not found in Drive tonight | Unmatched; needs OCH sign-in |
| 3 | Mastermind Action Guide (David Bee) | guidebundle section 3, 1 download | Worksheet, 1 file | Drive `Mastermind Action Guide.pdf` / Downloads `mastermind-action-document-b9852906_c.pdf` (4 pages) | Title matches; Studio row `mastermind-action-document` is a 2-chapter paraphrase, not the document |
| 4 | Ultimate Goal Setting Workbook | guidebundle section 4, 1 download | Workbook, 1 file | Drive `Goal Setting Workbook (2).pdf` (2023, 10 pages) | Title matches; dated 2022/2023 throughout |
| 5 | 3 Steps To Success [Webinar] | Welcome Package lesson 2 | Video lesson | Not a book | Classroom, not Book Shelf |
| 6 | 8 EZ Steps to Start Your Business [Digital Guide] | Welcome Package lesson 4; `/courses/ez8steps` lesson "Let's Start!" (1 download) | Guide, 1 file | Not located tonight | Unmatched; needs OCH sign-in |
| 7 | IDKWTF Media Kit | `/courses/idkwtfmediakit` lesson "Click Here" (1 download) | Media kit, 1 file | Drive `IDKWTF Podcast... Media Kit (6-2023).pdf` | Title and authors match; a media kit, not a member book |
| 8 | The Content Toolkit | Content Clarity Gift Pack `/courses/content-clarity-gift-pack` lesson 2 ("the complete list of the best apps, websites, tips, tricks, and hacks for social media content!") | Toolkit, 1 file | Downloads `The Content Toolkit... (Rev 12:2025).pdf` (30 pages) | Title matches; not yet in Studio |
| 9 | The 5E Framework | Content Clarity Gift Pack lesson 1 "Here Is Your Digital Download" | Ebook, 1 file | Studio `5e-framework` PDF (v2026.03.06) | Already on the Book Shelf as the PDF |
| 10 | The Six Fix / 6 Steps to Increase Your Credit Score | `/courses/10`, linked from /tools | Never loads (skeleton) | None | Broken on OCH |
| 11 | David Bee Service Menu v3 | /tools direct S3 PDF | 6-page PDF | Same S3 file | Retired prices; not a member book |

## The five rejected imports (unpublished 11-28 6:40 p.m. ET, rows and grants kept)

None of them is a title OnlineCourseHost serves. They were imported on 11-26 from Downloads/Drive
files (migration `2026-11-26-library-book-shelf-import.sql`), which is exactly the source David ruled out.

| Studio slug | OCH title it corresponds to | Verdict |
|---|---|---|
| `what-to-post` | none (closest: Content Toolkit, a different document) | Does not match OCH |
| `content-strategy-worksheet` | none | Does not match OCH |
| `social-media-reply-strategy` | none | Does not match OCH |
| `filming-video-shorts-guide` | none | Does not match OCH |
| `hooks-and-cta-scripts` | none | Does not match OCH |

## What still needs David

1. Yes or no on the sample format (emailed tonight).
2. Ten minutes signed in to OnlineCourseHost, or a word that the Drive copies above are the same
   files, so titles 2, 3, 4, 6 and 8 can be rebuilt from the served file and not a lookalike.
