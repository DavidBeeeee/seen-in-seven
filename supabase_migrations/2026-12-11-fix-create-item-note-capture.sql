-- WBR-530: create_item_note answers a clear refusal instead of HTTP 500.
--
-- Reproduced 2026-12-11 against zdtkwpzdwnzzmdwrvmka inside a rolled-back
-- block, calling the live workerbee_note_mutate as an admin:
--   * routed capture (live task, routed_at set) .......... OK (not the fault)
--   * capture absorbed/removed (deleted_at set) .......... OK, and that is the bug:
--     the note is written but workerbee_bootstrap only returns tasks with
--     deleted_at is null, so the instruction disappears without trace.
--   * task_id or update_id that no longer exists ......... 23503 FK violation
--   * a Board id such as "WBR-530" sent as the target .... 22P02 invalid uuid
-- api/workerbee.js maps every database error to HTTP 500, so the last three
-- reach the composer as a server failure with raw Postgres text.
--
-- This replaces only workerbee_note_mutate. The body is the live definition
-- (read back 2026-12-11) with target validation added before the insert.
-- Additive and idempotent: no table, column, constraint or row changes, and
-- the same signature, security definer, search_path and grants.

create or replace function public.workerbee_note_mutate(
  p_action text,
  p_payload jsonb,
  p_server_secret text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := case when (select auth.uid()) is null then 'workerbee' else 'david' end;
  v_id uuid;
  v_task_raw text := nullif(btrim(coalesce(p_payload->>'task_id', '')), '');
  v_update_raw text := nullif(btrim(coalesce(p_payload->>'update_id', '')), '');
  v_task_id uuid;
  v_update_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_now timestamptz := now();
  v_uuid_shape constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'WorkerBee access denied' using errcode = '42501';
  end if;

  if p_action in ('create_item_note', 'create_task_note') then
    if (v_task_raw is null) = (v_update_raw is null) then
      raise exception 'A note must name exactly one task or board item' using errcode = '22023';
    end if;
    if coalesce(v_task_raw, v_update_raw) !~ v_uuid_shape then
      raise exception 'That item is not a saved ToDo item yet. Reload the page and try again.' using errcode = '22023';
    end if;
    v_task_id := v_task_raw::uuid;
    v_update_id := v_update_raw::uuid;

    if v_task_id is not null and not exists (
      select 1 from public.workerbee_tasks t where t.id = v_task_id and t.deleted_at is null
    ) then
      raise exception 'WorkerBee note target not found: that capture was moved or removed. Reload the page to find where it went.' using errcode = 'P0002';
    end if;
    if v_update_id is not null and not exists (
      select 1 from public.workerbee_updates u where u.id = v_update_id
    ) then
      raise exception 'WorkerBee note target not found: that board item no longer exists. Reload the page.' using errcode = 'P0002';
    end if;

    insert into public.workerbee_task_notes (task_id, update_id, author, body, acknowledged_at)
    values (
      v_task_id,
      v_update_id,
      v_actor,
      btrim(p_payload->>'body'),
      case when v_actor = 'workerbee' then v_now else null end
    )
    returning id, to_jsonb(public.workerbee_task_notes.*) into v_id, v_after;

  elsif p_action = 'acknowledge_task_note' then
    if coalesce(p_payload->>'id', '') !~ v_uuid_shape then
      raise exception 'WorkerBee note target not found' using errcode = 'P0002';
    end if;
    v_id := (p_payload->>'id')::uuid;
    select to_jsonb(n) into v_before
    from public.workerbee_task_notes n
    where n.id = v_id;

    update public.workerbee_task_notes n
    set acknowledged_at = coalesce(n.acknowledged_at, v_now),
        updated_at = v_now
    where n.id = v_id
    returning to_jsonb(n.*) into v_after;
  else
    raise exception 'Unknown WorkerBee note action' using errcode = '22023';
  end if;

  if v_after is null then
    raise exception 'WorkerBee note target not found' using errcode = 'P0002';
  end if;

  insert into public.workerbee_change_history
    (entity_type, entity_id, action, actor, before_state, after_state)
  values ('note', v_id::text, p_action, v_actor, v_before, v_after);

  return v_after;
end;
$$;

revoke all on function public.workerbee_note_mutate(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.workerbee_note_mutate(text, jsonb, text) to anon, authenticated;
