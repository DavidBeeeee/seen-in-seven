# Science Based Mindset Toolkit: the 6 OCH attachments (2026-12-03 evening)

WBR-499. Read from David's existing signed-in OnlineCourseHost session in Chrome
(`/courses/sciencebasedtools`), no new sign-in. Link status checked with HTTP
HEAD only; nothing was downloaded. Migration:
`supabase_migrations/2026-12-03-och-attachments-and-bundles.sql` (additive,
NOT applied; course stays unpublished).

| Studio lesson | OCH lesson | Attachment | Kind | Source | Status tonight | In migration |
|---|---|---|---|---|---|---|
| smt-04 | 2/lessons/2 | Greater Than Less Than Exercise Worksheet | PDF download | `designrr.s3.amazonaws.com/.../greater-than-less-than-workbook_60f8af06.pdf` | 200, application/pdf, 153,469 bytes | Yes, as a lesson resource |
| smt-04 | 2/lessons/2 | Greater Than Less Than Audio Transcription | Hosted designrr.page viewer (not a PDF) | `designrr.page/?id=...&token=...&h=...` | Link carries a per-share token | No. Token is not copied into Git or the DB. Needs a tokenless export (PDF) from David's designrr account. |
| smt-05 | 3/lessons/1 | Ego States Exercise Booklet | PDF download | `designrr.s3.amazonaws.com/.../ego-states-worksheet_60f8f691.pdf` | 200, application/pdf, 211,634 bytes | Yes |
| smt-07 | 4/lessons/2 | Family Dynamics Exercise | PDF download | `designrr.s3.amazonaws.com/.../accounting-1-03_60f90f36.pdf` | 200, application/pdf, 236,502 bytes | Yes |
| smt-08 | 5/lessons/1 | Original Paper Test | Third-party PDF (PTSI test by Patrick Carnes) | `traumatest.com/Original-Post-Tramatic-Stress-Index-PTSI-Test-by-Patrick-Carnes.pdf` | Unreachable: curl TLS send failure; Chrome loaded no page | No. Blocker: third-party site down tonight, and it is someone else's copyrighted test, so re-hosting it is not an option. |
| smt-08 | 5/lessons/1 | Online Test | Third-party website | `www.traumatest.com/` | Same as above | No. Re-check before publishing. |

## Answer to the order's unknown

Four of the six are real downloadable files (3 designrr PDFs, 1 third-party
PDF), one is a hosted designrr viewer page, one is a third-party website. None
is embedded text inside OCH.

## Remaining before the toolkit can publish

1. Apply the migration and read the three resources back from production.
2. Export the Audio Transcription to a PDF (or tokenless link) from designrr.
3. Re-check traumatest.com; link it as an external resource only if it answers.
4. Buyer mapping and publish decision remain a customer-access change for David.
