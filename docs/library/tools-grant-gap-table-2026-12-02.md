# WBR-503 / WBR-504: Tools-to-Studio grant gaps, Dec 2

Production read-only aggregate check: active claim links and active non-test
grant rows only. Counts are not user counts or verification of file contents.
Retired resources were excluded. No grant, claim-code, email or production
configuration was changed.

| Library slug | Published | Active claim | Non-test grants | Next usable route |
| --- | --- | --- | --- | --- |
| ez-8-steps | Yes | No | 0 | Public Tools alias implemented on this branch; activate only a verified book-specific link. |
| six-fix | Yes | No | 0 | Same; original course coupon remains the fallback, whose redemption was not verified. |
| mastermind-action-document | Yes | No | 0 | Existing Library admin book gift/claim-link controls; leave off public Tools until distribution policy is approved. |
| 5e-framework | Yes | No | 1 | Existing Library admin book gift/claim-link controls; do not activate the unrelated form gift or add a public link. |
| content-lies | Yes | Yes | 2 | Retain the existing Day One claim; not a new Tools card. |
| content-toolkit | Yes | No | 0 | Individual admin book gift available; bundle mapping unverified. |
| goal-setting-workbook | Yes | No | 0 | Individual admin book gift available; bundle mapping unverified. |
| idk-wtf-im-doing | Yes | No | 0 | Individual admin book gift available; no approved new public route. |
| social-media-reply-strategy | Yes | No | 0 | Individual admin book gift available; verify canonical PDF and actual recipient experience before promotion. |

| Classroom slug | Published | Non-test grants | Next usable route |
| --- | --- | --- | --- |
| welcome-package | Yes | 0 | Existing admin grant RPC; no evidenced self-serve flow or course grant button in Admin. Verify intended welcome eligibility and actual lesson read. |
| science-based-mindset-toolkit | No | 0 | Recover canonical lessons and approved buyer mapping before release. |
| 3-reasons-youve-failed | No | 0 | Recover canonical lessons and approved buyer mapping before release. |
| content-clarity-gift-pack | No | 0 | Verify recovered materials and approved purchase/gift mapping. |
| digital-guide-bundle | No | 0 | Verify bundle contents, existing buyer rights and course/book mapping. |

## Exact receiving check before any launch

1. Evening verifies the two authorized public gift links exist and point to
   exactly the two published books, without rotating an existing unrelated gift.
   Set `STUDIO_EZ_8_STEPS_PUBLIC_CLAIM` and `STUDIO_SIX_FIX_PUBLIC_CLAIM` only to
   those already-approved distribution codes. Unset or malformed values preserve
   the respective historical OCH destination. No codes in Git.
2. Exercise the candidate with an authorized test identity: start signed out
   from each Tools card, verify Studio sign-in returns to the pending claim,
   open the intended PDF, and verify a second visit does not add another grant.
   Check that a separate non-holder cannot read the file, and that invalid or
   revoked claims cannot restore access. Preserve the existing grants.
3. The local fixture executes the actual shell's signed-out and authenticated
   paths with mock RPC responses; it is not proof of live sign-in, grants, PDF
   readability or deployed Vercel routing. Do not ship the swap on that alone.
   Missing activation, an unverified fallback or a failed member check stays open.
4. Mastermind Action Document and 5E remain admin-distributed: use their exact
   book in Studio Administration, under the existing claim-link controls, not
   this public alias. If an active link already exists, reuse it for the approved
   audience; rotation is not required just to verify or copy it.
