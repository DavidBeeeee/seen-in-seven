# David Bee's Social Media Reply Strategy: audit (2026-12-03 evening)

WBR-491 / WBR-502. Read-only audit of the one published Library PDF that the
2026-11-30 refresh briefs left out of scope. No Studio file swap, no edit to
the live record. This is an edit list for a Second Edition draft.

## What was audited

- Live record: `solution_vault_books.slug = social-media-reply-strategy`,
  published, worksheet shelf, `content_path
  social-media-reply-strategy/v2/Social-Media-Reply-Strategy.pdf`, 6 pages,
  201,201 bytes, sha256 `c0b1dbf9033d9fe7c22dbff3924f87a18fc623808792da69eeabe244c7256b63`
  (read from production 2026-12-04 04:5x UTC).
- Local source: `~/Downloads/Facebook Reply Strategy. Get DM's - Google Docs.pdf`
  (and its `(1)` copy). Both hash to the exact published sha256 above, so the
  audit is of the bytes members open.
- Method: macOS PDFKit text and annotation extraction for all 6 pages, PNG
  render of pages 1, 3 and 6 for visual inspection.

## Findings

| # | Where | Finding | Edit |
|---|---|---|---|
| 1 | Metadata | PDF title is `Facebook Reply Strategy. Get DM's - Google Docs`; creator is a Chrome 131 browser print. The shelf shows the right name, but any download/viewer title bar shows the Google Docs print name. | Set document title to `David Bee's Social Media Reply Strategy` when re-exporting. |
| 2 | Links | Zero link annotations and zero URLs in the text across 6 pages. Nothing to curl; nothing broken. Also nothing that brings a reader back to the Hub, the Mastermind room or a next step. | Add one closing block with a real next step (for example the Thursday Colorado Mastermind room or the Studio), using a live, approved URL. David picks which. |
| 3 | p1 heading | Title ends in a stray colon: `David Bee's Social Media Reply Strategy:` | Drop the colon. |
| 4 | p1 vs title/p1 para 6 | Message conflict: the opening says "This isn't a sneaky way to get a DM", while the file name says "Get DM's" and p1 para 6 says the goal is "getting them to DM you back". | Decide the framing. Suggested: keep the generosity framing and reword para 6 to "leave the door open for a deeper conversation", which the steps already teach. David's call, not a WorkerBee rewrite. |
| 5 | p3 | Typo: `Final Example: A Full /DM Response in Action` | `Final Example: A Full Response in Action` |
| 6 | Whole doc | 27 em dashes. The Second Edition standard used for the other Library refreshes is zero em dashes. | Replace each with a comma, period or colon as the sentence needs. |
| 7 | p4 David's reply 1 | Quotes the commenter as "not able for this", but the comment says "I'm not able to do this". | Match the comment: "not able to do this". |
| 8 | p5 David's reply 3 | "WOW!!!!! Huge congrats ... That's a huge step" repeats "huge" in two sentences. | Second one becomes "a big step". |
| 9 | p5 to p6 | Instagram length advice is dated ("IGTV was phased out a few years ago", "can upload a 15-minute video"). Platform limits have changed since; WorkerBee has not verified today's limits. | Either verify current Instagram upload limits before the Second Edition or reword to a platform-neutral point ("check the current length limit; longer talks usually do better on Facebook or YouTube"). |
| 10 | p5 | Marked-up asterisks show literally (`*do*`, `*wants*`, `*doesn't*`, `*us*`, `*you*`): Facebook-style emphasis copied into the doc. | Use real italics or drop the asterisks. |
| 11 | p6 | Page 6 is two paragraphs, rest blank. | Fine after edits shrink the doc; no layout fix required. |
| 12 | Shelf type | It is shelved as a worksheet but has no space to practise. | Optional: add a one-page "Draft your reply" practice box mapping to Steps 1-6. |
| 13 | Privacy | Pages 4-5 reproduce three real people's public comments verbatim (one names personal goals and family plans). No names are shown. | Keep anonymous; consider paraphrasing the second comment more tightly before republishing. |

## Not changed tonight

Nothing published. The live record and file stay as they are until David
approves a Second Edition draft. The emoji (1 heart, 6 small blue
diamonds) render correctly in the PDF and are a style choice, not a defect.
