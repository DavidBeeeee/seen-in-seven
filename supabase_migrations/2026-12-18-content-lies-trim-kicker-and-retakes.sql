-- The Stupidest Lies You Were Told About Making Content: two removals.
-- David 2026-12-18.
--   1. retakes: drop "Not one of them has ever been watched by another human
--      being." The line added earlier today says the same thing.
--   2. Drop the "Your Day One gift" kicker. The reader hides an empty kicker
--      (css/vault.css, .vi-kicker:empty).

do $$
declare
  v_book public.solution_vault_books;
  v_new jsonb;
  v_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_old text := 'Not one of them has ever been watched by another human being.';
  v_problem text;
begin
  select * into v_book from public.solution_vault_books where slug = 'content-lies' for update;
  if v_book.id is null then
    raise exception 'content-lies not found';
  end if;

  for v_item in select * from jsonb_array_elements(v_book.interactive -> 'items') loop
    if v_item ->> 'id' = 'retakes' then
      v_item := jsonb_set(v_item, '{body}', coalesce((
        select jsonb_agg(p order by n) from jsonb_array_elements(v_item -> 'body') with ordinality t(p, n)
        where p #>> '{}' <> v_old), '[]'::jsonb));
    end if;
    v_items := v_items || jsonb_build_array(v_item);
  end loop;

  v_new := jsonb_set(v_book.interactive, '{items}', v_items);
  v_new := jsonb_set(v_new, '{kicker}', '""'::jsonb);

  v_problem := public.vault_interactive_problem(v_new, v_book.interactive);
  if v_problem is not null then
    raise exception 'content-lies update rejected: %', v_problem;
  end if;

  update public.solution_vault_books set interactive = v_new, updated_at = now() where id = v_book.id;
end;
$$;
