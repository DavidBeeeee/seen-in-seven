-- David's latest ring vitals for his private Dashboard (phone view).
-- One row, overwritten in place: no history, no browser table access. Reads and
-- writes go through one function behind the existing WorkerBee authorization.
create table if not exists public.workerbee_ring_vitals (
  id integer primary key default 1 check (id = 1),
  vitals jsonb not null check (jsonb_typeof(vitals) = 'object' and octet_length(vitals::text) < 4096),
  updated_at timestamptz not null default now()
);
alter table public.workerbee_ring_vitals enable row level security;
revoke all on table public.workerbee_ring_vitals from public, anon, authenticated;

create or replace function public.workerbee_ring(p_vitals jsonb default null, p_server_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.workerbee_authorized(p_server_secret) then
    raise exception 'Not authorized';
  end if;
  if p_vitals is not null then
    insert into public.workerbee_ring_vitals as r (id, vitals, updated_at)
    values (1, p_vitals, now())
    on conflict (id) do update set vitals = excluded.vitals, updated_at = now();
  end if;
  select jsonb_build_object('vitals', r.vitals, 'updated_at', r.updated_at)
    into v_result from public.workerbee_ring_vitals r where r.id = 1;
  return v_result;
end;
$$;
revoke all on function public.workerbee_ring(jsonb, text) from public;
grant execute on function public.workerbee_ring(jsonb, text) to anon, authenticated;
