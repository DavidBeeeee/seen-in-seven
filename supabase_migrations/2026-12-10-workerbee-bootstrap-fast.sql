-- Preserve the live bootstrap contract, including the shortened deferred window.
-- Keep the same reviewed secret/session gate and permissions on the existing RPC.
-- The function uses grouped task notes and filters the updates table once.
CREATE INDEX IF NOT EXISTS workerbee_updates_created_at_desc_idx
  ON public.workerbee_updates (created_at DESC);

CREATE OR REPLACE FUNCTION public.workerbee_bootstrap (p_server_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user_id uuid := (select auth.uid());
begin
  if not public.workerbee_authorized(p_server_secret) then raise exception 'WorkerBee access denied' using errcode = '42501'; end if;
  return (
    with task_notes as (
      select n.task_id, jsonb_agg(to_jsonb(n) order by n.created_at) as notes
      from public.workerbee_task_notes n where n.task_id is not null group by n.task_id
    ), update_notes as (
      select n.update_id, jsonb_agg(to_jsonb(n) order by n.created_at) as notes
      from public.workerbee_task_notes n where n.update_id is not null group by n.update_id
    )
    select jsonb_build_object(
    'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order, s.created_at) from public.workerbee_sections s where s.archived_at is null), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(t) || jsonb_build_object('notes', coalesce(n.notes, '[]'::jsonb))
        order by t.sort_order, t.created_at)
      from public.workerbee_tasks t left join task_notes n on n.task_id = t.id
      where t.deleted_at is null
    ), '[]'::jsonb),
    'updates', coalesce((
      select jsonb_agg(to_jsonb(u) || jsonb_build_object('notes', coalesce(n.notes, '[]'::jsonb))
        order by u.created_at desc)
      from public.workerbee_updates u left join update_notes n on n.update_id = u.id
      where u.status = 'active'
         or (u.status <> 'active'
             and coalesce(nullif(u.metadata->>'completed_at', '')::timestamptz, u.updated_at) >= now() - interval '90 days'
             and (u.status <> 'deferred' or u.updated_at >= now() - interval '14 days'))
    ), '[]'::jsonb),
    'journal', coalesce((select jsonb_agg(to_jsonb(j) order by j.entry_date desc, j.created_at desc) from (select * from public.workerbee_journal order by entry_date desc, created_at desc limit 60) j), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_client_notes n where n.client_id = c.id), '[]'::jsonb),
      'changes', coalesce((select jsonb_agg(to_jsonb(ch) order by ch.created_at desc) from public.workerbee_client_changes ch where ch.client_id = c.id), '[]'::jsonb)
    ) order by c.archived_at is not null, c.display_order nulls last, c.name) from public.workerbee_clients c), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.starts_at nulls last, e.title) from public.workerbee_events e where e.archived_at is null), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(p) order by case p.priority when 'high' then 0 when 'normal' then 1 else 2 end, p.name) from public.workerbee_products p where p.archived_at is null), '[]'::jsonb),
    'changes', coalesce((select jsonb_agg((to_jsonb(h) - 'before_state' - 'after_state') || jsonb_build_object('after_state', jsonb_build_object('title', h.after_state->'title', 'status', h.after_state->'status')) order by h.id desc) from (select * from public.workerbee_change_history order by id desc limit 100) h), '[]'::jsonb),
    'readState', (select to_jsonb(r) from public.workerbee_read_state r where r.viewer_id = v_user_id), 'generatedAt', to_jsonb(now())
    )
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.workerbee_bootstrap (text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workerbee_bootstrap (text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
