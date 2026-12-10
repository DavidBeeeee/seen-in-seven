-- WBR-522: workerbee_publication_read used to call workerbee_read('updates'),
-- which builds the whole workerbee_bootstrap payload (sections, tasks, journal,
-- clients, events, products, history) and then throws almost all of it away.
-- Daily publication hit the three second statement timeout on that path.
--
-- This version reads public.workerbee_updates directly, filtered by
-- metadata->>'source', with the same row window as live workerbee_bootstrap
-- (including 20261015161406_workerbee_noop_guard_and_lighter_bootstrap):
--   status = 'active'
--   or (status <> 'active'
--       and coalesce(nullif(metadata->>'completed_at','')::timestamptz, updated_at)
--           >= now() - interval '90 days'
--       and (status <> 'deferred' or updated_at >= now() - interval '14 days'))
-- Notes are attached exactly as workerbee_bootstrap attaches them. The
-- authorization check, profile allow list, error codes, grants and response
-- shape are unchanged. It never calls workerbee_read or workerbee_bootstrap.
--
-- Additive and idempotent. Nothing is dropped and no rows are changed.

create index if not exists workerbee_updates_metadata_source_idx
  on public.workerbee_updates ((metadata->>'source'));

create or replace function public.workerbee_publication_read(p_profile text, p_server_secret text default null::text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  sources text[];
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'WorkerBee access denied' using errcode = '42501';
  end if;
  sources := case p_profile
    when 'publication-health' then array['runtime-health-gate']
    when 'publication-grade' then array['evolution-grade']
    -- Daily publication also maintains retention, health and This week.
    when 'publication-reports' then array['daily-report', 'runtime-health-gate', 'this-week']
    else null end;
  if sources is null then
    raise exception 'Unknown publication profile' using errcode = '22023';
  end if;
  return jsonb_build_object(
    '_partialUpdates', true,
    'generatedAt', to_jsonb(now()),
    'updates', coalesce((
      select jsonb_agg(
        to_jsonb(u) || jsonb_build_object('notes', coalesce((
          select jsonb_agg(to_jsonb(n) order by n.created_at)
          from public.workerbee_task_notes n
          where n.update_id = u.id
        ), '[]'::jsonb))
        order by u.created_at desc)
      from public.workerbee_updates u
      where (u.metadata->>'source') = any(sources)
        and (
          u.status = 'active'
          or (u.status <> 'active'
              and coalesce(nullif(u.metadata->>'completed_at', '')::timestamptz, u.updated_at) >= now() - interval '90 days'
              and (u.status <> 'deferred' or u.updated_at >= now() - interval '14 days'))
        )
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.workerbee_publication_read(text, text) from public;
grant execute on function public.workerbee_publication_read(text, text) to anon, authenticated;
notify pgrst, 'reload schema';
