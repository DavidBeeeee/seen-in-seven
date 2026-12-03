# Dated Content, Retired Offers, and Broken Links Audit (2026-11-29)

Read-only audit prepared by `agnight` (`WO-20261129-agnight`, `WBR-502`) for Morning review. No member-facing material was rewritten.

Sources inspected directly:
- Live signed-in PDF extraction via `pdf.js` (`getTextContent()` and `getAnnotations()`) across all 6 active PDFs on `studio.coloradomastermind.com/vault?section=books`, plus live HTTP checks of all 69 unique URLs extracted from the PDFs.
- Live `my_solution_vault_books()` and `my_classroom_courses()` RPC payloads for the test member, plus `supabase_migrations/2026-11-29-*.sql` and `supabase_migrations/2026-11-26-library-book-shelf-import.sql`.

---

## 1. Library Books & Worksheets (`solution_vault_books`)

### A. Active Books Shelf (`shelf = 'books'`)

| Slug | Title | Pages | Dated Years | Retired Offers / Copy Flags | Link & Annotation Findings |
|---|---|---|---|---|---|
| `idk-wtf-im-doing` | IDK WTF I'm Doing... And It's Okay! | 29 | None explicit (2023 podcast era branding) | Pages 25-28 pitch retired **"$1000+ Ultimate Get Sh!t Done Bundle"** (`$7` Action/Reflection Guides, `$97` 3 Reasons, `$19` 3 Steps, `$497` Mindset Tool Kit, `$200/hr` 1-on-1 calls). Cover lists `"TERSA MARICK"` spelling. | **Dead link (p. 29):** `https://idkwtfpod.com/` failed fetch (unreachable). **Designrr link overlay (pp. 2-28):** every page carries a full-page `https://app.designrr.io/projectHtml/1022814?token=...` annotation. **Legacy redirects (pp. 2, 10, 13, 20, 22-28):** `idkwtfpodcast.com/#community`, `idkwtfpodcast.com/#bundle` (200 -> `www.idkwtfpodcast.com/`), `anchor.fm/idkwtfpodcast` (200 -> Spotify Creators), Vadoo links (`cAWG71t67aFvisPvVLlz4fLWa9FkL1al`, `GCwUMj5LE7U8cPssCzoxUjX9yrO2Niy9`) return 200. |
| `ez-8-steps` | The EZ 8 Steps To Start Your Company | 11 | None explicit | Page 1, 10, 11 direct to `www.ColoradoMastermind.com/#tools` and `calendly.com/DavidBee`. | **HTTP 404 (p. 9):** `https://attract.io/l/thesix.pdf` (old Six Fix PDF link). **Unreachable/timeouts:** `http://freelegalforms.net/` (p. 4, timeout), `http://www.davidbee.wearelegalshield.com` (p. 4, plain HTTP failed fetch; HTTPS version redirects 200 to `davidbee.legalshieldassociate.com`), `https://apply.fundwise.com/davidbee` (p. 8, timeout). **Wrapped text URLs (pp. 5-6):** `https://www.irs.gov/businesses/small-businesses-self-` and `https://www.dnb.com/duns-` are line-wrapped mid-slug in PDF text and return 404 if copied literally (not clickable link annotations). `attract.io` watermark (p. 11) redirects to `growthtools.com`. |
| `mastermind-action-document` | Mastermind Action Document | 4 | None explicit | Page 3 includes `"Investing $1"` check line for gold stars. | All annotations (`www.coloradomastermind.com/`, `davidbee.me/#teamwork`) return HTTP 200. |
| `content-toolkit` | The Content Toolkit | 30 | `Rev 12:2025` (filename/subtitle revision stamp; no stale year inside pages) | Page 19 & 29 promote `$30` Mailchimp referral (`eepurl.com/iTM75g`); pp. 24-26 pitch `Build With Bee` (`coloradomastermind.com/#buildwithbee`). Pages 5, 6, 28 link two external ChatGPT custom GPTs instead of Studio StorySculpt. | **HTTP 404 (pp. 21, 30):** `https://www.offerlab.com/jv-optin?olaff=c569ykcAEAoEU5YFmid9p75X&utm_source=clipboard`. **Timeout (pp. 17, 29):** `https://repostify.io/?ref=david`. **HTTP 403 (pp. 16, 29):** `https://hellowoofy.com/` (bot-blocked / unverified). **Query artifacts (pp. 15, 21):** `vubli.ai` and `findfocus.net` links include `?utm_source=chatgpt.com`. Working 200 links: `galaxy.ai`, `invideo.io`, `hypernatural.ai`, `descript.com`, `capcutaffiliateprogram.pxf.io`, `clip.opus.pro`, `try.carrd.co/comm`, `eepurl.com/iTM75g`, `onlinecoursehost.com/?via=david`, `gumroad.com`, `skool.com`, `captions.ai`, `voicenotes.com`. |
| `six-fix` | 6 Steps To Increase Your Credit Score | 9 | None explicit | Page 6 lists LegalShield `$25-$35 per month` (`davidbee.wearelegalshield.com/`, 200 redirect to `davidbee.legalshieldassociate.com/`). | **Broken link (p. 7):** `https://attract.growthtools.com/l/dUFcLHOTzZOjIaA.html` failed fetch. **Timeouts (p. 8):** `https://apply.fundwise.com/davidbee` and `https://www.creditmyrent.com/`. **Working 200:** `davidbee.me`, `annualcreditreport.com`, `openoffice.org`, `donotcall.gov`, `optoutprescreen.com`, `dmachoice.org`, `self.inc`, `calendly.com/DavidBee`. |

### B. Active Worksheets Shelf (`shelf = 'worksheets'`)

| Slug | Title | Pages | Dated Years | Retired Offers / Copy Flags | Link & File Findings |
|---|---|---|---|---|---|
| `goal-setting-workbook` | Ultimate Goal Setting Workbook | 11 | **Explicit `2023` & `2024` throughout:** Cover & pp. 6-11 say `For 2024` / `NEW GOALS 2024`; pp. 2-3 say `Wrap up 2023` / `REFLECTIONS FOR 2023`. | Subtitle is `For 2024` (note: `assets/vault/goal-setting-workbook-2027-cover.jpg` was committed in `33011af`, pending 2027 workbook export). | Page 11 links `idkwtfpodcast.com/#community` and `spotifyanchor-web.app.link/e/4jDqXsLxxwb` (both 200 redirects). |
| `social-media-reply-strategy` | David Bee's Social Media Reply Strategy | Web fallback (3 chapters) | None explicit (mentions `"Since IGTV was phased out a few years ago"` in Ch. 3) | None | **Pending PDF upload:** `2026-11-29-library-worksheets-shelf.sql` set `format = 'pdf'` before uploading its PDF (`content_path` is null), and `cover_url` still points to `/assets/eee/vault.png` instead of committed `/assets/vault/social-media-reply-strategy-cover.jpg`. `agnight` added a client web-reader fallback in `js/vault.js` so members can read all 3 chapters until the PDF is uploaded. |

### C. Other Published Books Not on Test Member's Shelf
- `5e-framework` (`pdf`, 15p, v.2026-03-06): current (2026 edition).
- `content-lies` (`interactive`, 10 claims, 2026-10-16): current; closing CTA points to `https://content.coloradomastermind.com/day1`.

---

## 2. Classroom Courses (`solution_vault_courses`)

### A. Active Courses (`status` `published` or `unpublished`, 5 total)

| Slug | Title | Status | Lessons | Audit Findings |
|---|---|---|---|---|
| `welcome-package` | Welcome Package! | `published` | 5 | All 5 lessons contain OCH sign-in placeholders (`"sit behind OnlineCourseHost sign-in and are coming soon"` — note grammatical `"sit"` typo on lessons 3-4). Lesson 3 references `IDK WTF` PDF download; Lesson 4 references `8 EZ Steps` download. |
| `science-based-mindset-toolkit` | Science Based Mindset Toolkit [Advanced Course] | `unpublished` | 10 | All 10 lessons contain OCH sign-in placeholders (including Lesson 1 `1:03` video behind OCH login). Cover is Firebase Storage OCH URL. |
| `3-reasons-youve-failed` | 3 Reasons You've Failed In The Past... [Mini Course] | `unpublished` | 5 | All 5 lessons contain OCH sign-in placeholders. Cover is Firebase Storage OCH URL. |
| `content-clarity-gift-pack` | The Content Clarity Gift Pack | `unpublished` | 2 | Both lessons contain OCH sign-in placeholders for `5E Framework` and `Content Toolkit` downloads (both books already exist in Library). Cover is Firebase Storage OCH URL. |
| `digital-guide-bundle` | Digital Guide Bundle | `unpublished` | 4 | All 4 lessons contain OCH sign-in placeholders. **Retired item reference:** Lesson 2 (`dgb-02`) references `Evening Reflection Guide` (`evening-reflection-guide`), which was retired from the Book Shelf in `2026-11-29-library-shelf-cleanup.sql`. |

### B. Retired Courses & Expiring / Restricted Media (`status = 'retired'`, 6 total)
Retired in `2026-11-29-library-shelf-cleanup.sql` (`d7d8858`) and hidden from members, retained for audit completeness:
- `7-videos-in-7-days` & `exit-escalator-engine`: lesson 1 `video_url` points to `och-videos-test.b-cdn.net` with signed Bunny CDN token `expires=1796007600` (expires ~2026-11-30 03:40Z).
- `vip-vault`: lesson `vip-06` (`Social Media Marketing with Aimee (Part 1)`) wraps YouTube `https://youtu.be/7qkx3ildUh8` whose owner disabled third-party embeds (same 13 recordings remain live in Video Room).
- `ez-8-steps`, `idkwtf-media-kit`, `one-month-unlimited-teamwork`: retired on Classroom (`ez-8-steps` remains published as a PDF book in Library).
