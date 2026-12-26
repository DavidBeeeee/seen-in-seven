-- GOATED page signup -> Studio profile with IDK WTF I'm Doing unlocked.
-- NOT APPLIED YET: run once the database is back, with api/_lib/tag-gifts.js live.
insert into public.solution_vault_gift_sources (source_key, book_id, active, note)
select 'goated_optin', b.id, true, 'Systeme tag GOATEDInterest, from the GOATED Tiny Challenge page.'
from public.solution_vault_books b where b.slug = 'idk-wtf-im-doing'
on conflict (source_key) do update set book_id = excluded.book_id, active = true, note = excluded.note, updated_at = now();
