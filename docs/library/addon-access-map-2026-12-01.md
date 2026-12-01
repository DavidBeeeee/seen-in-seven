# Books and courses as add-ons: current access map

Read-only source audit for WBR-503, December 1, 2026. Baseline production branch:
`6b16fc01da788b4d219bc40c848343aecc19eaed`. No offer, grant, customer,
checkout, production database or email was changed. This document distinguishes
implemented source paths from a fully verified purchasing experience.

## What exists

| Resource | Existing mechanism | Admin path | Offer/project attachment today |
| --- | --- | --- | --- |
| Library book | `solution_vault_book_grants`, `admin_grant_book` | Customer drawer has a per-book lifetime-gift action; enrollment also offers the 5E book | Individual grant exists. No reusable offer/project-to-book bundle editor found in the inspected admin source. |
| Classroom course | `solution_vault_course_grants`, `admin_grant_classroom_course` | Authenticated admin RPC accepts email, course slug, gift/conditional kind, source reference and optional expiry | RPC exists; no course grant button found in `js/admin-studio.js`. No offer/project-to-course bundle editor found. |
| Studio app / Video Room | `studio_access_grants` and effective `studio_entitlements` | Enrollment and app-access controls | Systeme price-plan routes map purchased products to app keys, not individual books/courses. An app entitlement is not evidence of a book/course grant. |
| Form-driven book gift | Signed `/api/gift-delivery`, `receive_book_gift`, `solution_vault_gift_sources` | Source configuration in database, not a general bundle editor | Source maps a form event to a book. An existing source is not permission to activate it or assume a purchase routes to it. |
| Claim-link book | `claim_solution_vault_book`, `solution_vault_claim_links` | Separate claim-link configuration | Book-specific, not a generic purchase add-on. |

## Exact manual grant behavior

1. Books: the customer drawer's `adminGrantBook` calls `admin_grant_book`
   with `p_email` and `p_book_slug`. The drawer refreshes afterward. That action
   does not itself call the Studio access-email helper. The enrollment form's
   separate 5E checkbox grants that one book and then attempts an access email.
2. Courses: the migration-defined `admin_grant_classroom_course` requires
   `vault_caller_is_admin()`. Parameters are `p_email`, `p_course_slug`,
   `p_grant_kind` (default `gift`), `p_source_ref` (default `admin:manual`),
   and `p_expires_at`. Conditional grants require an expiry. Retired courses
   are rejected. Repeating the same user/course/source updates that grant,
   rather than inserting a duplicate. This is source inspection, not a new
   production RPC execution.
3. Granting a resource does not publish its content, migrate its lessons, or
   establish that it is the correct book. Existing archival statuses and
   customer grants must survive any later bundle implementation.

## What is still missing for reusable add-ons

There is no evidenced general workflow here to choose an offer/project, select
books or courses, and automatically attach those resources on purchase. The
existing Systeme processor writes app grants. Book/course tables accepting a
`product` source kind do not, by themselves, wire that purchasing workflow.

A future implementation needs explicit offer-to-resource mappings, authorized
admin controls, idempotent grants for each purchase, source-specific refund or
expiry handling, and independent member access checks. It must not revoke a
separate gift when one purchase source is revoked. Prices, offer composition,
activation and sending are decisions outside this read-only map.

## Evidence and boundaries

- `js/admin-studio.js`: `enrollCustomer`, `adminGrantBook`, `adminRevokeBook`,
  `sendStudioAccessEmail`.
- `supabase_migrations/2026-11-20-solution-vault-classroom.sql`:
  `admin_grant_classroom_course` and its admin gate/upsert.
- `supabase_migrations/2026-09-14-route-current-systeme-products-and-fail-unmapped-sales.sql`:
  price-plan routing to app grants.
- `api/_lib/gift-delivery.js`: signed source-key book delivery.
- `docs/library/grant-map-2026-11-29.md`: prior recorded production checks,
  retained as historical evidence, not represented as repeated today.

No Supabase query, grant, production deployment, send, or purchase was executed
for this mapping. The notes branch is not a shipped add-on feature.
