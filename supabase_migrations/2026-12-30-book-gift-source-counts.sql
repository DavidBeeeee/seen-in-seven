-- Which link brought a book signup. WBR-562, 2026-12-30.
-- NOT APPLIED YET. Safe before or after the code: api/_lib/goated-signup.js
-- ignores a failure here, and a signup never waits on it to succeed.
--
-- Counts only. No email, user id or delivery id is stored, so nothing here says
-- who came from where. Labels are the four tags on the link, or 'none'.
create table if not exists public.book_gift_source_counts (
  source_key text not null references public.solution_vault_gift_sources(source_key),
  day date not null default ((now() at time zone 'America/New_York')::date),
  utm_source text not null check (utm_source ~ '^[a-z0-9_]{1,40}$'),
  utm_medium text not null check (utm_medium ~ '^[a-z0-9_]{1,40}$'),
  utm_campaign text not null check (utm_campaign ~ '^[a-z0-9_]{1,40}$'),
  utm_content text not null check (utm_content ~ '^[a-z0-9_]{1,40}$'),
  signups integer not null default 0 check (signups >= 0),
  primary key (source_key, day, utm_source, utm_medium, utm_campaign, utm_content)
);

alter table public.book_gift_source_counts enable row level security;
revoke all on table public.book_gift_source_counts from public, anon, authenticated;
grant select on table public.book_gift_source_counts to service_role;

create or replace function public.count_book_gift_source(
  p_secret text, p_source_key text,
  p_utm_source text, p_utm_medium text, p_utm_campaign text, p_utm_content text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.vault_gift_credential_ok(p_secret) then
    raise exception 'Invalid delivery credential' using errcode = '42501';
  end if;
  insert into public.book_gift_source_counts as c
    (source_key, utm_source, utm_medium, utm_campaign, utm_content, signups)
  values (p_source_key, p_utm_source, p_utm_medium, p_utm_campaign, p_utm_content, 1)
  on conflict (source_key, day, utm_source, utm_medium, utm_campaign, utm_content)
  do update set signups = c.signups + 1;
  return jsonb_build_object('ok', true);
end;
$$;

-- Same reach as receive_book_gift: the server calls it with the publishable key
-- plus the webhook secret, and the secret check above is the gate.
revoke all on function public.count_book_gift_source(text, text, text, text, text, text) from public, authenticated;
grant execute on function public.count_book_gift_source(text, text, text, text, text, text) to anon, service_role;
