-- Revoke admin access for davidkamau@live.com so David can use it as a customer profile.
-- Preserves admin access for contact@davidbee.me, email@davidbee.me, and davidkamau.t@gmail.com.

CREATE OR REPLACE FUNCTION public.provision_admin_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email text;
  v_user_id uuid;
begin
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email not in (
    'contact@davidbee.me',
    'email@davidbee.me',
    'davidkamau.t@gmail.com'
  ) then
    raise exception 'not an authorized admin email';
  end if;

  select id into v_user_id from public.users where auth_id = auth.uid() limit 1;

  if v_user_id is null then
    insert into public.users (auth_id, email, is_admin, is_paid)
    values (auth.uid(), v_email, true, false);
  else
    perform set_config('app.bypass_privilege_guard', 'true', true);
    update public.users
    set email = v_email, is_admin = true
    where id = v_user_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.boardroom_workspace_owner_is_admin(target_workspace uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.boardroom_is_workspace_member(target_workspace)
    and exists (
      select 1
      from public.boardroom_workspaces w
      join auth.users u on u.id = w.owner_user_id
      where w.id = target_workspace
        and lower(u.email) = any (array[
          'contact@davidbee.me',
          'davidkamau.t@gmail.com',
          'email@davidbee.me'
        ])
    );
$function$;

DO $$
begin
  perform set_config('app.bypass_privilege_guard', 'true', true);
  update public.users
  set is_admin = false
  where lower(email) = 'davidkamau@live.com'
    and is_admin is distinct from false;
end;
$$;
