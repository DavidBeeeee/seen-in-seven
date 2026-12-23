-- Colorado Mastermind homepage signup -> Studio profile with the free bundle.
-- David, 2026-12-23: "automatically create them a profile in the studio that
-- gives them access to the freebies when they sign up here."
--
-- Called only by /api/comm-signup, after that route has confirmed with
-- Mailchimp that the address is a subscribed member of the audience. The
-- credential is the one receive_book_gift already uses, so no new secret.
-- It creates an unclaimed users row (claim_studio_profile links it when that
-- person signs in with the same email) and gifts published items only. A grant
-- David has revoked stays revoked.
create or replace function public.enroll_comm_signup(p_secret text, p_email text, p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := left(nullif(btrim(coalesce(p_name, '')), ''), 120);
  v_user uuid;
  v_books integer;
  v_courses integer;
begin
  if not public.vault_gift_credential_ok(p_secret) then
    raise exception 'Invalid delivery credential' using errcode = '42501';
  end if;
  if length(v_email) > 320 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_email');
  end if;

  insert into public.users (email, name) values (v_email, v_name)
  on conflict (email) do update
  set name = coalesce(nullif(btrim(public.users.name), ''), excluded.name)
  returning id into v_user;

  insert into public.solution_vault_book_grants (user_id, book_id, grant_kind, source_kind, source_ref)
  select v_user, b.id, 'gift', 'optin', 'comm-signup'
  from public.solution_vault_books b
  where b.slug in ('idk-wtf-im-doing', 'ez-8-steps', 'mastermind-action-document') and b.status = 'published'
  on conflict (user_id, book_id, source_kind, source_ref) do nothing;
  get diagnostics v_books = row_count;

  insert into public.solution_vault_course_grants (user_id, course_id, grant_kind, source_kind, source_ref)
  select v_user, c.id, 'gift', 'optin', 'comm-signup'
  from public.solution_vault_courses c
  where c.slug = 'welcome-package' and c.status = 'published'
  on conflict (user_id, course_id, source_kind, source_ref) do nothing;
  get diagnostics v_courses = row_count;

  return jsonb_build_object('ok', true, 'books_added', v_books, 'courses_added', v_courses);
end;
$function$;

revoke all on function public.enroll_comm_signup(text, text, text) from public, authenticated;
grant execute on function public.enroll_comm_signup(text, text, text) to anon, service_role;

-- Let the shared per-address and per-IP quota cover the new public route.
do $do$
declare v_def text := pg_get_functiondef('public.consume_api_quota(text,text,uuid,text,text,integer,integer)'::regprocedure);
begin
  if position('comm-signup' in v_def) = 0 then
    if position('''certainty-state'')' in v_def) = 0 then raise exception 'quota endpoint list not found'; end if;
    execute replace(v_def, '''certainty-state'')', '''certainty-state'', ''comm-signup'')');
  end if;
end $do$;
