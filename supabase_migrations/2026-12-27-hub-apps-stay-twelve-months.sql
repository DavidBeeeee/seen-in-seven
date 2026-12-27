-- Momentum Hub promise, David 2026-12-26: the apps stay for 12 months from the day
-- someone joined, even after a cancellation or a refund. Weekly sessions stop.
-- Before this, a cancellation event revoked every app at once.
-- Additive. Existing grants have no expiry and keep behaving exactly as before.
begin;

alter table public.studio_access_grants add column if not exists expires_at timestamptz;
alter table public.systeme_product_routes add column if not exists keep_months integer;
alter table public.systeme_product_routes add column if not exists keep_app_keys text[] not null default '{}';

-- eee also opens weekly Certainty booking, so the kept apps are named one by one.
update public.systeme_product_routes
set keep_months = 12, keep_app_keys = array['navigator', 'boardroom', 'storysculpt'], updated_at = now()
where product_key = 'momentum_hub';

create or replace function public.refresh_studio_entitlement(target_user_id uuid, target_app_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  winning_grant public.studio_access_grants;
begin
  select g.* into winning_grant
  from public.studio_access_grants g
  where g.user_id = target_user_id
    and g.app_key = target_app_key
    and g.status = 'active'
    and (g.expires_at is null or g.expires_at > now())
  order by
    g.expires_at desc nulls first,
    case g.source_kind when 'admin' then 1 when 'manual' then 2 when 'beta' then 3 else 4 end,
    g.granted_at desc
  limit 1;

  if found then
    insert into public.studio_entitlements (
      user_id, app_key, status, access_source, granted_at, updated_at, expires_at
    ) values (
      target_user_id, target_app_key, 'active', winning_grant.source_kind,
      winning_grant.granted_at, now(), winning_grant.expires_at
    )
    on conflict (user_id, app_key) do update
    set status = 'active',
        access_source = excluded.access_source,
        granted_at = excluded.granted_at,
        updated_at = now(),
        expires_at = excluded.expires_at;
  else
    update public.studio_entitlements
    set status = 'revoked', updated_at = now()
    where user_id = target_user_id and app_key = target_app_key;
  end if;
end;
$$;

create or replace function public.process_systeme_webhook_event(
  p_message_id text,
  p_delivery_attempt_id text,
  p_event_type text,
  p_event_timestamp timestamptz,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_event text := upper(trim(coalesce(p_event_type, '')));
  plan_id bigint := nullif(coalesce(p_payload #>> '{pricePlan,id}', p_payload #>> '{offer_price_plan,id}'), '')::bigint;
  order_id bigint := nullif(coalesce(p_payload #>> '{order,id}', ''), '')::bigint;
  customer_id bigint := nullif(coalesce(p_payload #>> '{customer,id}', ''), '')::bigint;
  customer_email_value text := lower(trim(coalesce(p_payload #>> '{customer,email}', p_payload #>> '{contact,email}', '')));
  first_name text := nullif(trim(coalesce(p_payload #>> '{customer,fields,first_name}', '')), '');
  surname text := nullif(trim(coalesce(p_payload #>> '{customer,fields,surname}', '')), '');
  display_name text := nullif(trim(concat_ws(' ', first_name, surname)), '');
  plan_type text := coalesce(p_payload #>> '{pricePlan,type}', p_payload #>> '{offer_price_plan,type}', 'one_shot');
  prior_status text;
  route public.systeme_product_routes;
  customer_user public.users;
  target_app text;
  v_ref text;
  new_status text;
  affected integer := 0;
  joined_at timestamptz;
begin
  insert into public.systeme_webhook_events (
    message_id, delivery_attempt_id, event_type, event_timestamp, price_plan_id,
    order_id, customer_id, customer_email, payload, last_received_at
  ) values (
    p_message_id, p_delivery_attempt_id, normalized_event, p_event_timestamp, plan_id,
    order_id, customer_id, customer_email_value, p_payload, now()
  ) on conflict (message_id) do nothing;

  if not found then
    select status into prior_status
    from public.systeme_webhook_events
    where message_id = p_message_id;

    update public.systeme_webhook_events
    set delivery_attempt_id = p_delivery_attempt_id,
        delivery_count = delivery_count + 1,
        last_received_at = now()
    where message_id = p_message_id;

    if prior_status = 'processed' then
      return jsonb_build_object('duplicate', true, 'message_id', p_message_id);
    end if;
  end if;

  select * into route
  from public.systeme_product_routes r
  where r.price_plan_id = plan_id and r.active = true;

  if not found then
    update public.systeme_webhook_events
    set status = 'failed', processed_at = now(),
        result = jsonb_build_object('reason', 'unmapped_price_plan', 'price_plan_id', plan_id)
    where message_id = p_message_id;
    return jsonb_build_object('failed', true, 'reason', 'unmapped_price_plan', 'price_plan_id', plan_id);
  end if;

  update public.systeme_webhook_events
  set product_key = route.product_key
  where message_id = p_message_id;

  if customer_email_value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    update public.systeme_webhook_events
    set status = 'failed', processed_at = now(), result = jsonb_build_object('reason', 'invalid_email')
    where message_id = p_message_id;
    return jsonb_build_object('failed', true, 'reason', 'invalid_email');
  end if;

  insert into public.users (email, name, last_active)
  values (customer_email_value, display_name, now())
  on conflict (email) do update
  set name = coalesce(nullif(trim(public.users.name), ''), excluded.name)
  returning * into customer_user;

  v_ref := case
    when plan_type = 'subscription' then 'systeme:subscription:' || plan_id::text || ':' || customer_id::text
    else 'systeme:order:' || order_id::text
  end;
  new_status := case when normalized_event in ('SALE_CANCELED', 'CUSTOMER_SALE_CANCELED') then 'revoked' else 'active' end;

  -- When this membership started, read before the loop below changes the rows.
  select min(g.granted_at) into joined_at
  from public.studio_access_grants g
  where g.user_id = customer_user.id and g.source_kind = 'systeme'
    and g.source_ref = v_ref and g.status = 'active';

  foreach target_app in array route.app_keys loop
    insert into public.studio_access_grants (
      user_id, app_key, source_kind, source_ref, product_key, status,
      granted_at, revoked_at, updated_at, metadata
    ) values (
      customer_user.id, target_app, 'systeme', v_ref, route.product_key, new_status,
      now(), case when new_status = 'revoked' then now() else null end, now(),
      jsonb_build_object('price_plan_id', plan_id, 'order_id', order_id, 'customer_id', customer_id)
    )
    on conflict on constraint studio_access_grants_user_id_app_key_source_kind_source_ref_key do update
    set status = excluded.status,
        granted_at = case when public.studio_access_grants.status = 'revoked' and excluded.status = 'active'
          then now() else public.studio_access_grants.granted_at end,
        revoked_at = excluded.revoked_at,
        updated_at = now(),
        metadata = excluded.metadata;

    perform public.refresh_studio_entitlement(customer_user.id, target_app);
    affected := affected + 1;
  end loop;

  -- The membership ended, by cancellation or refund. The sessions stop with the
  -- grants above, and the promised apps run to the end of the paid-for term.
  -- joined_at is null on a repeat cancellation, which leaves the first one alone.
  if new_status = 'revoked' and route.keep_months is not null and joined_at is not null
     and joined_at + make_interval(months => route.keep_months) > now() then
    foreach target_app in array route.keep_app_keys loop
      insert into public.studio_access_grants (
        user_id, app_key, source_kind, source_ref, product_key, status, granted_at, updated_at, expires_at, metadata
      ) values (
        customer_user.id, target_app, 'systeme', v_ref || ':kept', route.product_key, 'active',
        joined_at, now(), joined_at + make_interval(months => route.keep_months),
        jsonb_build_object('price_plan_id', plan_id, 'order_id', order_id, 'customer_id', customer_id, 'reason', 'apps_kept_after_cancel')
      )
      on conflict on constraint studio_access_grants_user_id_app_key_source_kind_source_ref_key do update
      set status = 'active', granted_at = excluded.granted_at, revoked_at = null,
          expires_at = greatest(public.studio_access_grants.expires_at, excluded.expires_at),
          updated_at = now(), metadata = excluded.metadata;
      perform public.refresh_studio_entitlement(customer_user.id, target_app);
    end loop;
  end if;

  update public.systeme_webhook_events
  set status = 'processed', processed_at = now(),
      result = jsonb_build_object('user_id', customer_user.id, 'grant_status', new_status, 'apps', route.app_keys)
  where message_id = p_message_id;

  return jsonb_build_object(
    'processed', true,
    'product_key', route.product_key,
    'grant_status', new_status,
    'apps_affected', affected
  );
end;
$$;

-- Saving a roadmap accepted only the full Hub key, so a kept Navigator could open
-- but not save. Same check the rest of Navigator already uses.
do $patch$
declare
  def text := pg_get_functiondef('public.save_navigator_roadmap(jsonb,timestamptz,integer,uuid,text)'::regprocedure);
  fixed text;
begin
  if def like '%member_has_app(v_user_id, ''navigator'')%' then return; end if;
  fixed := regexp_replace(def,
    'if not exists \(\s*select 1 from public\.studio_entitlements e\s*where e\.user_id = v_user_id and e\.app_key = ''eee'' and e\.status = ''active''\s*\) then',
    'if not public.member_has_app(v_user_id, ''navigator'') then');
  if fixed = def then raise exception 'save_navigator_roadmap access check not found'; end if;
  execute fixed;
end;
$patch$;

revoke all on function public.refresh_studio_entitlement(uuid, text) from public, anon, authenticated;
grant execute on function public.refresh_studio_entitlement(uuid, text) to service_role;
revoke all on function public.process_systeme_webhook_event(text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.process_systeme_webhook_event(text, text, text, timestamptz, jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
