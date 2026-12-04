-- WBR-499 / WBR-503. Option 1 proposal, not applied. Do not run until David
-- approves bundle-based book grants and the receiving lane verifies a sandbox.
-- No backfill, catalog edit, storage write, or existing grant rewrite.
begin;

create function public.sync_vault_bundle_course_books()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Mirror only grants created from this exact source course grant. Direct
  -- grants and other purchases continue to confer access independently.
  if tg_op <> 'INSERT' then
    update public.solution_vault_book_grants
    set status = 'revoked', revoked_at = now(), updated_at = now()
    where user_id = old.user_id and source_kind = 'product'
      and source_ref = 'bundle-course:' || old.id::text and status = 'active';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.status <> 'active' or (new.expires_at is not null and new.expires_at <= now()) then return new; end if;
  insert into public.solution_vault_book_grants
    (user_id, book_id, grant_kind, source_kind, source_ref, status, expires_at)
  select new.user_id, b.id, new.grant_kind, 'product', 'bundle-course:' || new.id::text, 'active', new.expires_at
  from public.solution_vault_courses c
  join (values
    ('content-clarity-gift-pack', '5e-framework'),
    ('content-clarity-gift-pack', 'content-toolkit'),
    ('digital-guide-bundle', 'idk-wtf-im-doing'),
    ('digital-guide-bundle', 'mastermind-action-document'),
    ('digital-guide-bundle', 'goal-setting-workbook')
  ) as bundle(course_slug, book_slug) on bundle.course_slug = c.slug
  join public.solution_vault_books b on b.slug = bundle.book_slug and b.status = 'published'
  where c.id = new.course_id and c.status <> 'retired'
  on conflict (user_id, book_id, source_kind, source_ref) do update
  set grant_kind = excluded.grant_kind, status = 'active', revoked_at = null,
      expires_at = excluded.expires_at, updated_at = now();
  return new;
end;
$$;

revoke all on function public.sync_vault_bundle_course_books() from public, anon, authenticated;
create trigger sync_vault_bundle_course_books
after insert or update of status, expires_at, grant_kind, course_id, user_id or delete
on public.solution_vault_course_grants
for each row execute function public.sync_vault_bundle_course_books();

commit;
