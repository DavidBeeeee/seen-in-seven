-- WBR-516: Scoped CMO desk edit access for Muse on /cmo.
--
-- Additive only. Creates one dedicated table, cmo_desk_updates, that holds
-- CMO edits keyed by desk item key, plus one security-definer writer,
-- cmo_desk_write(), that can write nothing else. The writer reads the latest
-- published ai_employee_desk only to confirm that an item or employee exists.
-- It never reads or writes workerbee_tasks, workerbee_clients,
-- workerbee_journal, studio_entitlements, or any Momentum 300 score.
--
-- workerbee_read('cmo-questions') gains a cmoUpdates array next to
-- employeeDesk so /api/cmo-questions can merge edits over published items.
-- Every other read profile is unchanged from 2026-12-01-workerbee-cmo-desk.sql.

create table if not exists public.cmo_desk_updates (
  item_key text primary key
    check (item_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  employee_id text not null default 'muse'
    check (employee_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  column_key text
    check (column_key is null or column_key in ('employee', 'supervisor')),
  origin text not null default 'edit'
    check (origin in ('edit', 'created')),
  task text check (task is null or char_length(task) between 1 and 200),
  next_action text check (next_action is null or char_length(next_action) <= 500),
  status text check (status is null or status in ('open', 'active', 'waiting', 'blocked', 'done')),
  blocked boolean,
  evidence_latest text check (evidence_latest is null or char_length(evidence_latest) <= 500),
  pass_notes jsonb not null default '[]'::jsonb
    check (jsonb_typeof(pass_notes) = 'array' and jsonb_array_length(pass_notes) <= 50),
  updated_by text not null check (char_length(updated_by) between 1 and 200),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (origin <> 'created' or (task is not null and column_key is not null))
);

comment on table public.cmo_desk_updates is
  'WBR-516. CMO edits layered over the published AI employee desk. Written only by cmo_desk_write().';

alter table public.cmo_desk_updates enable row level security;
revoke all on table public.cmo_desk_updates from public, anon, authenticated;
grant all on table public.cmo_desk_updates to service_role;

create or replace function public.cmo_desk_write(
  p_action text,
  p_payload jsonb,
  p_server_secret text default null,
  p_actor text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_actor text := left(btrim(coalesce(p_actor, '')), 200);
  v_desk jsonb;
  v_key text;
  v_employee text;
  v_column text;
  v_task text;
  v_next text;
  v_status text;
  v_blocked boolean;
  v_evidence text;
  v_note text;
  v_base_employee text;
  v_row public.cmo_desk_updates;
  v_field text;
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'CMO desk access denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('update_item', 'create_item', 'add_receipt_note') then
    raise exception 'Unknown CMO desk action' using errcode = '22023';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then
    raise exception 'CMO desk payload must be an object' using errcode = '22023';
  end if;
  for v_field in select jsonb_object_keys(v_payload) loop
    if v_field not in ('key', 'employeeId', 'column', 'task', 'nextAction', 'status', 'blocked', 'evidenceLatest', 'note') then
      raise exception 'CMO desk field % is out of scope', v_field using errcode = '22023';
    end if;
  end loop;
  if v_actor = '' then
    raise exception 'CMO desk actor is required' using errcode = '22023';
  end if;

  v_key := nullif(btrim(coalesce(v_payload->>'key', '')), '');
  v_task := case when v_payload ? 'task' then btrim(coalesce(v_payload->>'task', '')) end;
  v_next := case when v_payload ? 'nextAction' then btrim(coalesce(v_payload->>'nextAction', '')) end;
  v_status := case when v_payload ? 'status' then btrim(coalesce(v_payload->>'status', '')) end;
  v_evidence := case when v_payload ? 'evidenceLatest' then btrim(coalesce(v_payload->>'evidenceLatest', '')) end;
  v_note := case when v_payload ? 'note' then btrim(coalesce(v_payload->>'note', '')) end;
  if v_payload ? 'blocked' then
    if jsonb_typeof(v_payload->'blocked') <> 'boolean' then
      raise exception 'blocked must be true or false' using errcode = '22023';
    end if;
    v_blocked := (v_payload->>'blocked')::boolean;
  end if;

  if v_task is not null and (char_length(v_task) < 1 or char_length(v_task) > 200) then
    raise exception 'task must be 1 to 200 characters' using errcode = '22023';
  end if;
  if v_next is not null and char_length(v_next) > 500 then
    raise exception 'nextAction must be at most 500 characters' using errcode = '22023';
  end if;
  if v_evidence is not null and char_length(v_evidence) > 500 then
    raise exception 'evidenceLatest must be at most 500 characters' using errcode = '22023';
  end if;
  if v_status is not null and v_status not in ('open', 'active', 'waiting', 'blocked', 'done') then
    raise exception 'status is not allowed' using errcode = '22023';
  end if;

  select metadata->'ai_employee_desk' into v_desk
    from public.workerbee_updates
   where metadata ? 'ai_employee_desk'
   order by created_at desc limit 1;

  if p_action = 'create_item' then
    if v_key is not null or v_note is not null then
      raise exception 'create_item takes no key or note' using errcode = '22023';
    end if;
    if v_task is null then
      raise exception 'create_item requires a task' using errcode = '22023';
    end if;
    v_employee := coalesce(nullif(btrim(coalesce(v_payload->>'employeeId', '')), ''), 'muse');
    v_column := coalesce(nullif(btrim(coalesce(v_payload->>'column', '')), ''), 'employee');
    if v_employee !~ '^[a-z0-9][a-z0-9-]{0,39}$' or v_column not in ('employee', 'supervisor') then
      raise exception 'employeeId or column is not allowed' using errcode = '22023';
    end if;
    if not exists (
      select 1 from jsonb_array_elements(coalesce(v_desk->'roster', '[]'::jsonb)) emp
       where emp->>'id' = v_employee
    ) then
      raise exception 'Unknown AI employee' using errcode = 'P0002';
    end if;
    insert into public.cmo_desk_updates (
      item_key, employee_id, column_key, origin, task, next_action, status, blocked,
      evidence_latest, updated_by
    ) values (
      v_employee || '-' || left(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 12),
      v_employee, v_column, 'created', v_task, nullif(v_next, ''), coalesce(v_status, 'open'),
      coalesce(v_blocked, false), nullif(v_evidence, ''), v_actor
    ) returning * into v_row;
  else
    if v_payload ? 'employeeId' or v_payload ? 'column' then
      raise exception '% cannot change employeeId or column', p_action using errcode = '22023';
    end if;
    if v_key is null or v_key !~ '^[a-z0-9][a-z0-9-]{0,79}$' then
      raise exception 'A valid item key is required' using errcode = '22023';
    end if;
    select emp->>'id' into v_base_employee
      from jsonb_array_elements(coalesce(v_desk->'roster', '[]'::jsonb)) emp,
           lateral jsonb_array_elements(
             coalesce(emp->'waitingOnSupervisor', '[]'::jsonb)
             || coalesce(emp->'waitingOnEmployee', '[]'::jsonb)
             || coalesce(emp->'waitingOnDavid', '[]'::jsonb)
             || coalesce(emp->'doneItems', '[]'::jsonb)
           ) item
     where item->>'key' = v_key
     limit 1;
    select * into v_row from public.cmo_desk_updates where item_key = v_key for update;
    if v_base_employee is null and v_row.item_key is null then
      raise exception 'Unknown CMO desk item' using errcode = 'P0002';
    end if;

    if p_action = 'update_item' then
      if v_note is not null then
        raise exception 'update_item takes no note; use add_receipt_note' using errcode = '22023';
      end if;
      if v_task is null and v_next is null and v_status is null and v_blocked is null and v_evidence is null then
        raise exception 'update_item needs at least one field' using errcode = '22023';
      end if;
      if v_row.item_key is null then
        insert into public.cmo_desk_updates (
          item_key, employee_id, origin, task, next_action, status, blocked, evidence_latest, updated_by
        ) values (
          v_key, v_base_employee, 'edit', v_task, v_next, v_status, v_blocked, v_evidence, v_actor
        ) returning * into v_row;
      else
        update public.cmo_desk_updates set
          task = coalesce(v_task, task),
          next_action = coalesce(v_next, next_action),
          status = coalesce(v_status, status),
          blocked = coalesce(v_blocked, blocked),
          evidence_latest = coalesce(v_evidence, evidence_latest),
          updated_by = v_actor,
          updated_at = now()
        where item_key = v_key
        returning * into v_row;
      end if;
    else
      if v_task is not null or v_next is not null or v_status is not null or v_blocked is not null or v_evidence is not null then
        raise exception 'add_receipt_note takes only key and note' using errcode = '22023';
      end if;
      if v_note is null or char_length(v_note) < 1 or char_length(v_note) > 1000 then
        raise exception 'note must be 1 to 1000 characters' using errcode = '22023';
      end if;
      if v_row.item_key is null then
        insert into public.cmo_desk_updates (item_key, employee_id, origin, updated_by)
        values (v_key, v_base_employee, 'edit', v_actor)
        returning * into v_row;
      end if;
      update public.cmo_desk_updates set
        pass_notes = (
          select coalesce(jsonb_agg(n.value order by n.ord), '[]'::jsonb)
            from (
              select value, ord
                from jsonb_array_elements(
                  pass_notes || jsonb_build_array(jsonb_build_object('at', now(), 'by', v_actor, 'note', v_note))
                ) with ordinality as e(value, ord)
               order by ord desc
               limit 50
            ) n
        ),
        updated_by = v_actor,
        updated_at = now()
      where item_key = v_key
      returning * into v_row;
    end if;
  end if;

  return jsonb_build_object(
    'key', v_row.item_key,
    'employeeId', v_row.employee_id,
    'column', v_row.column_key,
    'origin', v_row.origin,
    'task', v_row.task,
    'nextAction', v_row.next_action,
    'status', v_row.status,
    'blocked', v_row.blocked,
    'evidenceLatest', v_row.evidence_latest,
    'passNotes', v_row.pass_notes,
    'updatedBy', v_row.updated_by,
    'updatedAt', v_row.updated_at,
    'createdAt', v_row.created_at
  );
end;
$function$;

revoke all on function public.cmo_desk_write(text, jsonb, text, text) from public, anon;
grant execute on function public.cmo_desk_write(text, jsonb, text, text) to authenticated, service_role;

create or replace function public.workerbee_read(p_profile text, p_server_secret text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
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
    -- WBR-516: CMO desk edits ride along with the published desk. Only this
    -- dedicated table is read; no private WorkerBee rows are added.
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
  elsif p_profile in ('full', 'updates', 'operations') then
    data := public.workerbee_bootstrap(p_server_secret);
    if p_profile = 'full' then return data; end if;
    return (select jsonb_object_agg(key,value) from jsonb_each(data) where key = any(case when p_profile='updates' then array['updates','generatedAt'] else array['clients','events','products','generatedAt'] end));
  end if;
  raise exception 'Unknown WorkerBee read profile' using errcode='22023';
end;
$function$;

revoke all on function public.workerbee_read(text,text) from public;
grant execute on function public.workerbee_read(text,text) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
