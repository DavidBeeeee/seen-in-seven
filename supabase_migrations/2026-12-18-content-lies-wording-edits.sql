-- The Stupidest Lies You Were Told About Making Content: wording edits.
-- David 2026-12-18. Five edits to existing text; no claim is added, removed or
-- reordered, so readers' answers are untouched.
--   1. "Call each one" becomes "You can vote on each one" (intro and card description)
--   2. speaking-clearly: fast reads as excitedly telling a story
--   3. retakes: "sounding dead" becomes exhausted or bored, plus the wasted-takes line
--   4. looking-shifty: talk to the camera like your best friend
--   5. score "some": the doubted ones are worth trying, the believed ones are a credit
-- Every edit must find its exact old text, or nothing is saved.

do $$
declare
  v_book public.solution_vault_books;
  v_new jsonb;
  v_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_body jsonb;
  v_text text;
  v_problem text;
  v_hits int := 0;
begin
  select * into v_book from public.solution_vault_books where slug = 'content-lies' for update;
  if v_book.id is null then
    raise exception 'content-lies not found';
  end if;
  if v_book.interactive #>> '{score,some,body}' like '%feel good about already knowing them%' then
    raise notice 'content-lies already has the December 18 edits; nothing to do';
    return;
  end if;
  v_new := v_book.interactive;

  -- 1. Intro
  v_text := v_new #>> '{intro,2}';
  if v_text not like '**Call each one before you read it.**%' then
    raise exception 'intro "Call each one" not found';
  end if;
  v_new := jsonb_set(v_new, '{intro,2}', to_jsonb(replace(v_text,
    '**Call each one before you read it.**', '**You can vote on each one before you read it.**')));

  -- 2 to 4. Claim bodies
  for v_item in select * from jsonb_array_elements(v_new -> 'items') loop
    v_body := v_item -> 'body';
    if v_item ->> 'id' = 'speaking-clearly' then
      v_text := v_body ->> 0;
      if position('fast sounds like you mean it. People keep up fine either way.' in v_text) = 0 then
        raise exception 'speaking-clearly text not found';
      end if;
      v_body := jsonb_set(v_body, '{0}', to_jsonb(replace(v_text,
        'fast sounds like you mean it. People keep up fine either way.',
        'fast sounds like you''re excitedly telling a story. People will keep up fine even if you''re rushing your script.')));
      v_hits := v_hits + 1;
    elsif v_item ->> 'id' = 'retakes' then
      v_text := v_body ->> 0;
      if v_text <> 'Your energy drops faster than your accuracy climbs, so by take four you''re finally saying it right and sounding dead while you do it. I have folders full of take nine.' then
        raise exception 'retakes text not found';
      end if;
      v_body := jsonb_build_array(
        'Your energy drops faster than your accuracy climbs, so by take four you''re finally saying it right but sounding exhausted or bored.',
        'And then you wasted a bunch of takes that will never be seen by another person. I have folders full of take nine.'
      ) || (v_body - 0);
      v_hits := v_hits + 1;
    elsif v_item ->> 'id' = 'looking-shifty' then
      v_text := v_body ->> 2;
      if v_text <> 'Nothing is wrong with you. You''re looking at the wrong spot.' then
        raise exception 'looking-shifty text not found';
      end if;
      v_body := jsonb_set(v_body, '{2}', to_jsonb(v_text ||
        ' Stay focused on the camera like it''s actually your best friend who you''re telling a story to.'));
      v_hits := v_hits + 1;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_set(v_item, '{body}', v_body));
  end loop;
  if v_hits <> 3 then
    raise exception 'expected 3 claim edits, made %', v_hits;
  end if;
  v_new := jsonb_set(v_new, '{items}', v_items);

  -- 5. Score, "some" doubted
  if v_new #>> '{score,some,body}' <> 'Those are the ones worth your time. The ones you already agreed with weren''t going to change anything.' then
    raise exception 'score some body not found';
  end if;
  v_new := jsonb_set(v_new, '{score,some,body}', to_jsonb(
    'Those are the ones worth your time to focus on and try to implement. The ones you already agreed with are great, and you should feel good about already knowing them.'::text));

  v_problem := public.vault_interactive_problem(v_new, v_book.interactive);
  if v_problem is not null then
    raise exception 'content-lies update rejected: %', v_problem;
  end if;

  if v_book.description not like 'Call each one before you read it:%' then
    raise exception 'description "Call each one" not found';
  end if;

  update public.solution_vault_books
  set interactive = v_new,
      description = replace(description, 'Call each one before you read it:', 'You can vote on each one before you read it:'),
      updated_at = now()
  where id = v_book.id;
end;
$$;
