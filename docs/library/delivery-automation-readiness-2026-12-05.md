# Studio delivery automation readiness (WBR-505)

December 5, 2026, evening. Offline only. No email sent, no template enabled, no
provider, claim code or entitlement touched.

Gate: `node scripts/check-studio-delivery-preview.mjs` (part of `npm test`).

## What passes

| Preview | Template | Destination | Route check |
| --- | --- | --- | --- |
| guide-claim | A | `/free-guides/ez-8-steps` | Rewrites to the free-guide handler; slug registered with a claim env and a legacy course fallback |
| book-grant | B | `/vault?book=5e-framework` | `/vault` rewrite exists; slug is one of the nine Library titles |
| course-unlock | C | `/vault?course=welcome-package` | Course slug is seeded in the Welcome Package lessons migration |
| classroom-course-unlock | D | `/vault?course=welcome-package` | Same as above |
| post-claim-day2 | E | `/free-guides/ez-8-steps` | Same as guide-claim |
| post-claim-day5 | F | `/free-guides/ez-8-steps` | Same as guide-claim; body intentionally carries no link |

All six render with the `DRAFT ONLY - DO NOT SEND` banner, no sender or
recipient field, and no unresolved merge field.

## Rollback paths

1. Guide claim: when `STUDIO_<GUIDE>_PUBLIC_CLAIM` is missing or malformed,
   `/free-guides/<slug>` sends the reader to the legacy course page with the
   Mastermind coupon instead of a dead claim. Removing the env var is the
   rollback; the gate asserts the fallback is still in the handler.
2. Book and course links point at `/vault`, which shows the member what they
   are entitled to. A wrong grant is reversed at the entitlement, not the email.
3. The preview module itself has no transport, so there is nothing to roll back
   from running it.

## Zero-send safety gates

The gate fails if the preview path gains `fetch`, Resend, nodemailer, SMTP,
`signInWithOtp`, a file write, an environment read, a dynamic import, any
import beyond `node:fs` and `node:url`, or an email address in the fixtures.

## Still not established

1. Which live sender will carry these templates, and its domain authentication.
2. Inbox delivery, signed-in redirect behaviour and exactly-once sending.
3. Live claim links for `ez-8-steps` and `six-fix` stay inactive until David
   signs off on the swap.
