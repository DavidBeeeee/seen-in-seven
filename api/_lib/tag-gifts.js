// Systeme "Contact tag added" -> Studio profile with a gifted book.
//
// A signup on the GOATED page gets the GOATEDInterest tag in Systeme, whose
// signed webhook lands in api/systeme-webhook.js. That route verifies the
// signature first, then hands tag events here. Only the tag names below give
// anything. Which book each source gives, and whether it is live, stays in
// solution_vault_gift_sources, and receive_book_gift creates the profile, gives
// one gift per person per source and never revives a revoked one.
//
// Studio sends no welcome mail for these: the Systeme funnel already does.
export const TAG_GIFTS = { goatedinterest: 'goated_optin' };

export const isTagAdded = eventType => /^contact[._]tag[._]added$/i.test(String(eventType || '').trim());

export async function deliverTagGift({ payload, messageId, secret, rpc }) {
  const data = (payload && payload.data) || payload || {};
  const tag = String((data.tag && data.tag.name) || '').trim().toLowerCase();
  const source = Object.hasOwn(TAG_GIFTS, tag) ? TAG_GIFTS[tag] : null;
  if (!source) return { ignored: true };
  const email = String((data.contact && data.contact.email) || '').trim().toLowerCase();
  const result = await rpc('receive_book_gift', { p_secret: secret, p_source_key: source, p_event_id: messageId, p_email: email });
  // A bad address will never succeed, so accept it. Anything else throws, and
  // Systeme retries the delivery for several days.
  if (result && result.ok) return { grant_state: result.grant_state, duplicate: Boolean(result.duplicate) };
  const code = (result && result.error) || 'refused';
  if (code === 'invalid_email') return { ignored: true, reason: code };
  throw new Error('Tag gift ' + source + ': ' + code);
}
