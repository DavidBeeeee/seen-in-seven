# Bundle courses inventory: Content Clarity Gift Pack and Digital Guide Bundle (2026-12-03 evening)

WBR-499. Read from David's existing signed-in OnlineCourseHost session in
Chrome, no new sign-in. Production read from Supabase `zdtkwpzdwnzzmdwrvmka`
the same evening. Migration: `supabase_migrations/2026-12-03-och-attachments-and-bundles.sql`
(additive, NOT applied).

## Production state before this branch

| Course | Status | Lessons | Active grants | Lesson bodies |
|---|---|---|---|---|
| content-clarity-gift-pack | unpublished | 2 | 1 | OCH sign-in placeholders |
| digital-guide-bundle | unpublished | 4 | 1 | OCH sign-in placeholders |

## Content Clarity Gift Pack (`/courses/content-clarity-gift-pack`)

| Studio lesson | OCH module / lesson | OCH file | Studio source | Mapping |
|---|---|---|---|---|
| ccg-01 | Digital Download Info / Here Is Your Digital Download | `The 5E Framework_ Building Trust Through Human-Centered Content (Rev. 12:2025).pdf` | Book Shelf `5e-framework` (published, 15pp) | Resource link to `/vault?book=5e-framework` |
| ccg-02 | Digital Download Info / The Content Toolkit ... | `The Content Toolkit_ ... (Rev 12:2025).pdf` | Book Shelf `content-toolkit` (published, 30pp) | Resource link to `/vault?book=content-toolkit` |

## Digital Guide Bundle (`/courses/guidebundle`)

| Studio lesson | OCH module / lesson | OCH file | Studio source | Mapping |
|---|---|---|---|---|
| dgb-01 | IDKWTF I'm Doing... [Digital Book] / IDKWTF ... 4 steps | `IDKWTF I'm Doing Digital Book - Vision to Venture(v05.24).pdf` | Book Shelf `idk-wtf-im-doing` (published, 29pp) | Resource link |
| dgb-02 | Evening Reflection Guide / Evening Reflection Guide: Author Teresa Marick | `Evening Reflection Guide.pdf` | Shelf record `evening-reflection-guide` is **retired** (2026-11-29) | Exact blocker: no live Studio source. Body says it is being updated. David decides: restore, replace, or drop from the bundle. |
| dgb-03 | Mastermind Action Guide / Mastermind Action Guide: Author David Bee | `Mastermind Action Guide.pdf` | Book Shelf `mastermind-action-document` (published, 4pp) | Resource link. Name differs (Guide vs Document); same title family, byte match not checked tonight. |
| dgb-04 | Ultimate Goal Setting Workbook / Download Here | `Goal Setting Workbook 2024.pdf` | Book Shelf `goal-setting-workbook` (published, 11pp) | Resource link; lesson title fixed from "Download Here" to the workbook name. |

## Buyer eligibility, the open question

A course grant does not grant the books it points to. A bundle buyer who holds
only the course grant would open the lesson and find the shelf book locked.
Before either course publishes, one of these has to be true, and it is a
customer-access decision for David:

1. Grant the matching books whenever the bundle course is granted, or
2. Attach the original PDFs to the lessons directly instead of shelf links.

Not verified tonight: byte equality between the OCH "Rev 12/2025" files and the
Studio shelf PDFs (no download was made).

## WBR-499 status

Every intended title now has a verified content source or an exact blocker:
8 of 9 bundle/toolkit items map to a live file; Evening Reflection Guide
(retired), the Audio Transcription (tokenized viewer) and the two traumatest
items (site unreachable) are the named blockers.
