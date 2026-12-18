-- WBR-529 (2026-12-17): the second half of the Studio read speedup.
--
-- The December 16 file kept both public readers returning jsonb, so the large
-- updates list that public.workerbee_updates_feed() builds as json is converted
-- to jsonb on every read, and back to text on the way out. Production measured
-- the inner query at about 131 ms while the jsonb readers ran 236 to 327 ms.
--
-- This file is additive. It creates two new readers that return json and leaves
-- public.workerbee_bootstrap and public.workerbee_read exactly as they are, so
-- every current caller keeps working while the API moves over:
--
--   public.workerbee_bootstrap_json(p_server_secret)  same body as
--     workerbee_bootstrap, without the outer conversion to jsonb.
--   public.workerbee_read_json(p_profile, p_server_secret)  'updates' and 'full'
--     build json directly; every other profile is small and is answered by the
--     existing workerbee_read, unchanged, cast to json.
--
-- Both run the same secret or admin gate first and raise 42501 on a bad secret.
-- Same rows, same order, same fields. Only object key order can differ, because
-- jsonb sorts keys and json keeps the order they are built in.
--
-- No table row changes and nothing is removed. Apply as ONE transaction, BEFORE
-- the api/workerbee.js change on branch wbr-529-evening-20261217 reaches main:
-- that change calls these two functions by name.
--
-- Rollback: revert api/workerbee.js to call workerbee_bootstrap and
-- workerbee_read. The two json readers may stay unused; they read only.

CREATE OR REPLACE FUNCTION public.workerbee_bootstrap_json (p_server_secret text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
 SET work_mem TO '16MB'
AS $function$
declare v_user_id uuid := (select auth.uid());
begin
  if not public.workerbee_authorized(p_server_secret) then raise exception 'WorkerBee access denied' using errcode = '42501'; end if;
  return (
    with task_notes as (
      select n.task_id, jsonb_agg(to_jsonb(n) order by n.created_at) as notes
      from public.workerbee_task_notes n where n.task_id is not null group by n.task_id
    )
    select json_build_object(
    'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order, s.created_at) from public.workerbee_sections s where s.archived_at is null), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('notes', coalesce(n.notes, '[]'::jsonb))
        order by t.sort_order, t.created_at)
      from public.workerbee_tasks t left join task_notes n on n.task_id = t.id
      where t.deleted_at is null
    ), '[]'::jsonb),
    'updates', public.workerbee_updates_feed(),
    'journal', coalesce((select jsonb_agg(to_jsonb(j) order by j.entry_date desc, j.created_at desc) from (select * from public.workerbee_journal order by entry_date desc, created_at desc limit 60) j), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_client_notes n where n.client_id = c.id), '[]'::jsonb),
      'changes', coalesce((select jsonb_agg(to_jsonb(ch) order by ch.created_at desc) from public.workerbee_client_changes ch where ch.client_id = c.id), '[]'::jsonb)
    ) order by c.archived_at is not null, c.display_order nulls last, c.name) from public.workerbee_clients c), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.starts_at nulls last, e.title) from public.workerbee_events e where e.archived_at is null), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(p) order by case p.priority when 'high' then 0 when 'normal' then 1 else 2 end, p.name) from public.workerbee_products p where p.archived_at is null), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id,
        'entity_type', h.entity_type,
        'entity_id', h.entity_id,
        'action', h.action,
        'actor', h.actor,
        'created_at', h.created_at,
        'after_state', jsonb_build_object('title', h.after_state->'title', 'status', h.after_state->'status')
      ) order by h.id desc)
      from (select id, entity_type, entity_id, action, actor, created_at, after_state from public.workerbee_change_history order by id desc limit 100) h
    ), '[]'::jsonb),
    'readState', (select to_jsonb(r) from public.workerbee_read_state r where r.viewer_id = v_user_id), 'generatedAt', to_jsonb(now())
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.workerbee_read_json (p_profile text DEFAULT 'all'::text, p_server_secret text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
 SET work_mem TO '16MB'
AS $function$
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'WorkerBee access denied' using errcode = '42501';
  end if;
  if p_profile = 'updates' then
    return json_build_object('updates', public.workerbee_updates_feed(), 'generatedAt', to_jsonb(now()));
  elsif p_profile = 'full' then
    return public.workerbee_bootstrap_json(p_server_secret);
  end if;
  return public.workerbee_read(p_profile, p_server_secret)::json;
end;
$function$;

REVOKE ALL ON FUNCTION public.workerbee_bootstrap_json (text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_bootstrap_json (text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.workerbee_read_json (text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_read_json (text, text) TO anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
