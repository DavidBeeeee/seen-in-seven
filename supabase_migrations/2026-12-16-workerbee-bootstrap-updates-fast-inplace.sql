-- WBR-529 (2026-12-16): the December 15 Studio read trim, applied in place.
--
-- Supersedes 2026-12-15-workerbee-bootstrap-updates-slim.sql, which was never
-- applied: it changed a return type, which meant removing a live function first.
-- Here both public functions keep their signature, their jsonb return type and
-- their grants, so each one is replaced where it stands. No table row changes.
--
-- What is trimmed, and only in the returned copy:
--   1. A deferred daily report returns its source and report_date, with no body.
--   2. A closed plan card older than the oldest report on the Dashboard loses
--      walkthrough, delivery, build_contract and done_when. Its
--      work-order-history row still carries what the past-orders list opens.
-- Same rows, order and notes as before. workerbee_publication_read still reads
-- the full history.
--
-- Why there is no new index: on production, finding the rows takes about 19 ms.
-- The rest of the read is unpacking and rebuilding the snapshots trimmed above.
-- The read keeps nearly half the table, so a sequential scan is the right plan
-- and is expected in EXPLAIN. The 14-day test now runs before the completed_at
-- test, so old reports are skipped without being unpacked.
--
-- Measured read-only on production, old and new alternating, five runs each:
-- median 289 ms before, 209 ms after, 36 percent less data. The publisher's
-- role is cut off at 3 seconds, so this buys room under load. Converting back to
-- jsonb costs part of the gain; only a json return type would remove that.
--
-- Apply this file as ONE transaction, so the private helper is never callable
-- between its creation and the revoke that follows it.
--
-- Rollback: run 2026-12-11-workerbee-read-updates-fast.sql, which replaces both
-- public functions in place. The private helper is then unused and may stay.

CREATE OR REPLACE FUNCTION public.workerbee_updates_feed ()
 RETURNS json
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
 SET work_mem TO '16MB'
AS $function$
  with update_notes as (
    select n.update_id, json_agg(n order by n.created_at) as notes
    from public.workerbee_task_notes n where n.update_id is not null group by n.update_id
  ), shown as materialized (
    -- With no active report this is empty, and no plan card is trimmed.
    select coalesce(min(r.metadata->>'report_date'), '') as oldest_report
    from public.workerbee_updates r
    where r.status = 'active' and r.kind = 'summary' and r.metadata->>'source' = 'daily-report'
  )
  select coalesce(json_agg(json_build_object(
    'id', u.id, 'kind', u.kind, 'title', u.title,
    'body', case when u.status = 'deferred' and u.kind = 'summary' and u.metadata->>'source' = 'daily-report' then '' else u.body end,
    'status', u.status, 'action_id', u.action_id, 'due_at', u.due_at,
    'metadata', case
      when u.status = 'active' then u.metadata
      when u.status = 'deferred' and u.kind = 'summary' and u.metadata->>'source' = 'daily-report'
        then jsonb_build_object('source', u.metadata->'source', 'report_date', u.metadata->'report_date')
      when u.kind = 'outcome' and u.metadata->>'source' = 'morning-work-order' and u.metadata->>'date' < shown.oldest_report
        then u.metadata - array['walkthrough', 'delivery', 'build_contract', 'done_when']
      else u.metadata end,
    'created_at', u.created_at, 'updated_at', u.updated_at,
    'notes', coalesce(n.notes, '[]'::json)
  ) order by u.created_at desc), '[]'::json)
  from public.workerbee_updates u cross join shown left join update_notes n on n.update_id = u.id
  where u.status = 'active'
     or (u.status <> 'active'
         and (u.status <> 'deferred' or u.updated_at >= now() - interval '14 days')
         and coalesce(nullif(u.metadata->>'completed_at', '')::timestamptz, u.updated_at) >= now() - interval '90 days');
$function$;

-- Internal to the two gated readers below. It has no secret check of its own.
REVOKE ALL ON FUNCTION public.workerbee_updates_feed () FROM public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.workerbee_bootstrap (p_server_secret text DEFAULT NULL::text)
 RETURNS jsonb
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
    select to_jsonb(json_build_object(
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
    ))
  );
end;
$function$;


CREATE OR REPLACE FUNCTION public.workerbee_read (p_profile text, p_server_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET work_mem TO '16MB'
AS $function$
declare
  data jsonb;
  desk_data jsonb;
  updates_data jsonb;
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'WorkerBee access denied' using errcode = '42501';
  end if;
  if p_profile in ('notes', 'revisions', 'captures', 'tasks') then
    data := jsonb_build_object(
      'generatedAt', now(),
      'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order, s.created_at) from public.workerbee_sections s where s.archived_at is null), '[]'::jsonb),
      'tasks', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_task_notes n where n.task_id=t.id), '[]'::jsonb)) order by t.sort_order, t.created_at) from public.workerbee_tasks t where t.deleted_at is null), '[]'::jsonb)
    );
    if p_profile in ('notes', 'revisions') then
      data := data || jsonb_build_object('updates', coalesce((select jsonb_agg(jsonb_build_object(
        'id', u.id, 'title', u.title, 'kind', u.kind,
        'metadata', jsonb_build_object('source',u.metadata->'source','initiative_title',u.metadata->'initiative_title','work_order_id',u.metadata->'work_order_id','lane',u.metadata->'lane','date',u.metadata->'date'),
        'notes', (select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_task_notes n where n.update_id=u.id and n.author='david' and n.acknowledged_at is null)
      )) from public.workerbee_updates u where exists(select 1 from public.workerbee_task_notes n where n.update_id=u.id and n.author='david' and n.acknowledged_at is null)), '[]'::jsonb));
    end if;
    return data;
  elsif p_profile = 'hub-scores' then
    select metadata->'momentum_hub_artifact'->'apps' into data from public.workerbee_updates where metadata ? 'momentum_hub_artifact' order by created_at desc limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('key', app->'key', 'lastScore', app->'lastScore', 'lastScoredAt', app->'lastScoredAt')), '[]'::jsonb) into data from jsonb_array_elements(coalesce(data, '[]'::jsonb)) app;
    return jsonb_build_object('updates', jsonb_build_array(jsonb_build_object('metadata',jsonb_build_object('momentum_hub_artifact',jsonb_build_object('apps',data)))));
  elsif p_profile = 'cmo-questions' then
    select metadata->'momentum_hub_artifact' into data from public.workerbee_updates where metadata ? 'momentum_hub_artifact' order by created_at desc limit 1;
    select metadata->'ai_employee_desk' into desk_data from public.workerbee_updates where metadata ? 'ai_employee_desk' order by created_at desc limit 1;
    select coalesce(jsonb_agg(jsonb_build_object(
      'key', u.item_key,
      'employeeId', u.employee_id,
      'column', u.column_key,
      'origin', u.origin,
      'task', u.task,
      'nextAction', u.next_action,
      'status', u.status,
      'blocked', u.blocked,
      'evidenceLatest', u.evidence_latest,
      'passNotes', u.pass_notes,
      'updatedBy', u.updated_by,
      'updatedAt', u.updated_at,
      'createdAt', u.created_at
    ) order by u.created_at, u.item_key), '[]'::jsonb) into updates_data from public.cmo_desk_updates u;
    if data is null then
      return jsonb_build_object('generatedAt', null, 'updatedAt', null, 'cadence', null, 'scoredAgainst', null, 'lists', '[]'::jsonb, 'apps', '[]'::jsonb, 'scored', '{}'::jsonb, 'employeeDesk', desk_data, 'cmoUpdates', updates_data);
    end if;
    return jsonb_build_object(
      'generatedAt', data->'generatedAt',
      'updatedAt', data->'updatedAt',
      'cadence', data->'cadence',
      'scoredAgainst', data->'scoredAgainst',
      'lists', coalesce(data->'lists', '[]'::jsonb),
      'apps', coalesce((
        select jsonb_agg(jsonb_build_object(
          'key', app->'key',
          'name', app->'name',
          'questionSet', app->'questionSet',
          'questionCount', app->'questionCount',
          'scoredOn', app->'scoredOn',
          'status', app->'status'
        ))
        from jsonb_array_elements(coalesce(data->'apps', '[]'::jsonb)) app
      ), '[]'::jsonb),
      'scored', coalesce(data->'scored', '{}'::jsonb),
      'employeeDesk', desk_data,
      'cmoUpdates', updates_data
    );
  elsif p_profile = 'updates' then
    return to_jsonb(json_build_object('updates', public.workerbee_updates_feed(), 'generatedAt', to_jsonb(now())));
  elsif p_profile = 'operations' then
    return jsonb_build_object(
      'clients', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_client_notes n where n.client_id = c.id), '[]'::jsonb),
        'changes', coalesce((select jsonb_agg(to_jsonb(ch) order by ch.created_at desc) from public.workerbee_client_changes ch where ch.client_id = c.id), '[]'::jsonb)
      ) order by c.archived_at is not null, c.display_order nulls last, c.name) from public.workerbee_clients c), '[]'::jsonb),
      'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.starts_at nulls last, e.title) from public.workerbee_events e where e.archived_at is null), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(to_jsonb(p) order by case p.priority when 'high' then 0 when 'normal' then 1 else 2 end, p.name) from public.workerbee_products p where p.archived_at is null), '[]'::jsonb),
      'generatedAt', to_jsonb(now())
    );
  elsif p_profile = 'full' then
    return public.workerbee_bootstrap(p_server_secret);
  end if;
  raise exception 'Unknown WorkerBee read profile' using errcode='22023';
end;
$function$;

REVOKE ALL ON FUNCTION public.workerbee_read (text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_read (text, text) TO anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
