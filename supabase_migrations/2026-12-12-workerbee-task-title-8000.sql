-- David, 2026-12-12: "Omfg, fix that immediately please".
-- Todo items were capped at 500 characters (api/workerbee.js trimmed silently,
-- this constraint backed it), so the end of long notes was lost. Raise the cap
-- to 8000; the API now refuses longer text instead of trimming it.
alter table public.workerbee_tasks drop constraint if exists workerbee_tasks_title_check;
alter table public.workerbee_tasks add constraint workerbee_tasks_title_check
  check (char_length(btrim(title)) between 1 and 8000);
