# Existing Studio delivery emails and destination resources

Read-only WBR-505 source inventory, December 1, 2026, at production-branch
baseline `6b16fc01da788b4d219bc40c848343aecc19eaed`. No emails sent, no
templates edited, no provider configuration or production delivery tested.

| Existing email path | Resource/destination | What the source establishes |
| --- | --- | --- |
| Admin enrollment / resend access | Selected app destination, or `/vault?book=5e-framework` for a book-only enrollment | `sendStudioAccessEmail` in `js/admin-studio.js` uses Supabase `signInWithOtp` with a redirect. This is an access/login email, not a general book or course delivery series. |
| Form-driven book welcome | `https://studio.coloradomastermind.com/vault?book=<bookSlug>` | `welcomeEmail` in `api/_lib/gift-delivery.js` renders the granted book title and book link. Sending requires `RESEND_API_KEY`; missing configuration leaves it pending. The grant source is authenticated independently. |
| Member sign-in / recovery | Requested allowed Studio destination | Authentication-provider messages, distinct from paid-resource fulfillment; granting a resource is not a sign-in email by itself. |
| Certainty booking / update / cancellation | Session date/time, calendar attachment; Zoom link when configured, or telephone instructions | `composeMemberInviteMessage` in `api/_lib/certainty-ics.js`; not Library/Classroom delivery. |
| Certainty reminders | Upcoming session and configured joining instructions | `memberMessage` in `api/certainty-reminders.js`; separate from book/course access. |
| Operator copies and health alerts | David's operational inbox, session summaries and incident notices | Certainty helpers also send operator-facing messages. These must not be counted as customer delivery emails. |

## Missing or unverified

1. No general Classroom course welcome/delivery template was found in the
   inspected application mail senders. The course-grant RPC is not an email.
2. No generic offer-bundle delivery email assembling multiple book/course
   destinations was found. Product-to-app entitlement routing does not prove
   such a message exists.
3. No purchase receipt or marketing automation inventory in Systeme/Mailchimp
   was performed. External messages may exist; this is the Studio code map,
   not a claim that no other system sends emails.
4. The book helper records notification outcomes, but provider acceptance and
   notification-state recording are separate calls. Comments describing
   once-only sending are not proof against every concurrent/retry failure.
   No exactly-once delivery guarantee was established in this audit.
5. Actual sender-domain authentication, enabled templates, delivery to inbox,
   signed-in redirect behavior, and production secrets remain unverified here.

Email work stays last, per David's migration direction. Any future link must
open the approved resource for the entitled member without leaking a private
storage URL. Resource mapping is not permission to send or activate a campaign.
