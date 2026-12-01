# Own-address book access proof, November 30, 2026

Assignment: WBR-503 / WO-20261130-afternoon. Notes only, based on production main `6b16fc01da788b4d219bc40c848343aecc19eaed`. Read the November 29 grant map first. No application code, schema, customer grant, email configuration, or purchase route changed.

## Results

| Case | Owning-system observation | Result |
| --- | --- | --- |
| Recipient before gift | `momentum-hub-test@ancientcosmic.com`, non-admin, `has_book_access('content-lies') = false` | Pass |
| Claim intended book | Existing active claim-link function returned `ok:true`, `state:granted`, slug `content-lies`, title `The Stupidest Lies You Were Told About Making Content` | Pass |
| Repeat same claim | Returned `ok:true`, `state:already_active`; matching `(user,book,optin,claim:content-lies)` grant count is exactly **1** | Pass |
| Recipient after gift | Under `authenticated` with the real test member's subject, access true; `my_solution_vault_books()` contains `content-lies`, format interactive, interactive content present, `admin_preview:false` | Pass |
| Actual recipient sign-in and book response | Password sign-in using the existing protected test-member password; actual HTTPS member RPC returned 200 and the gifted interactive book content, not an admin preview | Pass |
| Existing PDF still opens | Same member session created a short-lived signed URL for Goal Setting Workbook; HTTP200, 1,312,310 bytes, `%PDF-` signature. Signed URL was not recorded | Pass |
| Restricted account | Existing own-address CMO test account, `davidkamau.t+cmo@gmail.com`, non-admin; authenticated-role production query returned false for both Content Lies and Goal Setting, omitted Content Lies from its book list, and exposed zero Goal Setting PDF objects through Storage RLS | Pass, SQL scope |

The restricted check used PostgreSQL's authenticated role and request JWT subject for the existing real CMO account. It is not a password/browser sign-in as Muse, nor an HTTP signed-URL denial test. No CMO grant or profile was changed. The actual recipient check used a genuine Auth token. No claim of a second browser session or rendered-page test.

## Persistent test change

The existing Content Lies free-claim route created one gift for the existing own test member. The repeat did not create another row. Its claim counter consequently increased once. The intended grant is retained for the independent reviewer; no customer row or email was touched. No new claim code, broader access, or opt-in source was created or activated. Existing member grants remained intact.

If this synthetic grant must later be removed, use the existing admin revoke operation on **only** this member's `content-lies` / `source_kind=optin` / `source_ref=claim:content-lies` grant after the review. Do not delete rows, alter other sources, or revoke customers. No rollback was performed here.

## Unsupported and failed cases, not hidden by the passing claim

1. **Manual admin gifting rejects normal email addresses.** Read the deployed `admin_grant_book` function and evaluated its exact email regular expression against the own test email. It returned false. The function source places a doubled backslash before the dot in the email regex; the same expression appears in `receive_book_gift`. This is a real prerequisite defect, not a request to turn all resources into free gifts. No production function was changed by this notes-only assignment. Repair the escaping in the existing functions through the normal migration/review route, then test the actual admin gift call and repeat. A passing claim-link test does not certify manual admin gifting.
2. Only `yeees_optin` exists as a gift webhook source and it is **inactive**. No form/webhook was activated, no welcome email triggered, and no automated purchase/buyer migration was tested.
3. A first attempt to create a separate restricted Auth test account through the local server credential returned HTTP401. The local value was not a usable legacy JWT or current secret-key format. No account was created. Recovered by using the already-existing own-address CMO test account through authenticated-role SQL, rather than changing credentials, resetting Muse's password, or manipulating Auth tables. No service credential or Auth token appears here.
4. No proof of expired grants, refunds, course gifts, OCH buyer import, or new checkout automation is implied. The existing grant map describes those separate cases.

## Reviewer

`agnight` is the assignment's independent receiving lane. Confirm the gift count is still one, repeat the recipient member RPC, and repeat the CMO-role denial. Decide explicitly whether a real restricted HTTP session is needed in addition to the recorded SQL evidence. Keep WBR-503 open for the manual gift defect rather than declaring all access routes ready.
