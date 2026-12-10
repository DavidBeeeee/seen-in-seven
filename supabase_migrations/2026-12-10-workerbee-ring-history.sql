-- David's full ring history. Private: reachable only through one function behind
-- the existing WorkerBee authorization. Re-sending a reading is harmless.
create table if not exists public.workerbee_ring_readings (
  kind text not null check (kind in ('hr', 'spo2', 'hrv', 'stress', 'bp', 'steps')),
  taken_at timestamptz not null,
  value double precision not null,
  dia double precision,
  primary key (kind, taken_at)
);
create index if not exists workerbee_ring_readings_taken_at on public.workerbee_ring_readings (taken_at desc);
alter table public.workerbee_ring_readings enable row level security;
revoke all on table public.workerbee_ring_readings from public, anon, authenticated;

create or replace function public.workerbee_ring_history(p_rows jsonb default null, p_days integer default 30, p_server_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_saved integer;
  v_result jsonb;
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'Not authorized';
  end if;
  if p_rows is not null then
    insert into public.workerbee_ring_readings (kind, taken_at, value, dia)
    select x.kind, to_timestamp(x.t), x.value, x.dia
    from jsonb_to_recordset(p_rows) as x(kind text, t double precision, value double precision, dia double precision)
    on conflict (kind, taken_at) do nothing;
    get diagnostics v_saved = row_count;
    return jsonb_build_object('saved', v_saved);
  end if;
  select jsonb_build_object('readings', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'kind', r.kind, 't', extract(epoch from r.taken_at), 'value', r.value, 'dia', r.dia)) order by r.taken_at), '[]'::jsonb))
    into v_result
  from (
    select * from public.workerbee_ring_readings
    where taken_at > now() - make_interval(days => least(greatest(p_days, 1), 3650))
    order by taken_at desc limit 20000
  ) r;
  return v_result;
end;
$$;
revoke all on function public.workerbee_ring_history(jsonb, integer, text) from public;
grant execute on function public.workerbee_ring_history(jsonb, integer, text) to anon, authenticated;
