-- The Stupidest Lies You Were Told About Making Content: order, quote, fixes.
-- David 2026-12-18.
--   1. ashamed-video moves back to last, so the close's "my voice cracked"
--      callback follows it directly. Ids are unchanged, so answers keep their home.
--   2. The pull quote "Your best video is the one you almost deleted" moves from
--      after speaking-clearly (where it spoiled ashamed-video) to after low-views.
--   3. speaking-clearly and editing-pauses each gain a "next video" line, so
--      every claim leaves the reader one thing to try.

do $$
declare
  v_book public.solution_vault_books;
  v_new jsonb;
  v_items jsonb := '[]'::jsonb;
  v_last jsonb;
  v_item jsonb;
  v_body jsonb;
  v_problem text;
  v_speak text := 'Next video, say it at the speed you''d tell a friend something exciting, and don''t slow down for anyone.';
  v_pause text := 'Next video, leave your pauses and stumbles in. Only cut a silence if you stopped to check your notes.';
begin
  select * into v_book from public.solution_vault_books where slug = 'content-lies' for update;
  if v_book.id is null then
    raise exception 'content-lies not found';
  end if;
  if (v_book.interactive -> 'items' -> -1 ->> 'id') = 'ashamed-video' then
    raise notice 'content-lies already reordered; nothing to do';
    return;
  end if;

  for v_item in select * from jsonb_array_elements(v_book.interactive -> 'items') loop
    v_body := v_item -> 'body';
    if v_item ->> 'id' = 'speaking-clearly' then
      if v_body ->> -1 <> 'Which brings me to the one I got wrong the longest...' then
        raise exception 'speaking-clearly transition line not found';
      end if;
      v_body := (v_body - (-1)) || jsonb_build_array(v_speak, v_body -> -1);
    elsif v_item ->> 'id' = 'editing-pauses' then
      v_body := v_body || jsonb_build_array(v_pause);
    end if;
    v_item := jsonb_set(v_item, '{body}', v_body);
    if v_item ->> 'id' = 'ashamed-video' then
      v_last := v_item;
    else
      v_items := v_items || jsonb_build_array(v_item);
    end if;
  end loop;
  if v_last is null then
    raise exception 'ashamed-video not found';
  end if;
  v_items := v_items || jsonb_build_array(v_last);

  v_new := jsonb_set(v_book.interactive, '{items}', v_items);
  v_new := jsonb_set(v_new, '{quotes}', coalesce((
    select jsonb_agg(case when q ->> 'text' = 'Your best video is the one you almost deleted.'
                          then jsonb_set(q, '{after}', '"low-views"') else q end)
    from jsonb_array_elements(v_new -> 'quotes') q), '[]'::jsonb));

  v_problem := public.vault_interactive_problem(v_new, v_book.interactive);
  if v_problem is not null then
    raise exception 'content-lies update rejected: %', v_problem;
  end if;

  update public.solution_vault_books set interactive = v_new, updated_at = now() where id = v_book.id;
end;
$$;
