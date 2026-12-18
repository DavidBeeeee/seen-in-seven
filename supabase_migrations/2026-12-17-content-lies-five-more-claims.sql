-- The Stupidest Lies You Were Told About Making Content: five more claims.
-- David 2026-12-17. Takes the book from ten claims to fifteen, retitles the
-- heading from recording to making content, and takes the number out of the
-- close so it never needs editing again when claims are added.
--
-- Applied as data, the same way admin_save_interactive_content saves it:
-- vault_interactive_problem() must pass against the current content, and the
-- existing ten claims keep their ids and order. Runs once: it does nothing if
-- any of the five ids is already present.

do $$
declare
  v_book public.solution_vault_books;
  v_new jsonb;
  v_problem text;
begin
  select * into v_book from public.solution_vault_books where slug = 'content-lies' for update;
  if v_book.id is null then
    raise exception 'content-lies not found';
  end if;
  if exists (select 1 from jsonb_array_elements(v_book.interactive -> 'items') x
             where x ->> 'id' in ('over-45', 'post-daily', 'script-natural', 'hello-name', 'low-views')) then
    raise notice 'content-lies already has the December claims; nothing to do';
    return;
  end if;

  v_new := jsonb_set(v_book.interactive, '{items}', (v_book.interactive -> 'items') || $items$[
    {"id": "over-45", "claim": "Being over 45 is an unfair advantage on camera", "hidden": false, "added_at": "2026-12-17", "body": [
      "Everybody under thirty is working hard to look like they've lived through something. You don't have to work at it.",
      "People trust a face that's been somewhere. The reading glasses pushed up on your head, the story that starts with \"back in 1994,\" all of it tells the viewer you're not guessing.",
      "**The thing you think disqualifies you is the first thing they believe.**",
      "Next video, say one thing only someone your age would know."
    ]},
    {"id": "post-daily", "claim": "Posting every day is how you end up quitting", "hidden": false, "added_at": "2026-12-17", "body": [
      "The post-every-day advice comes from people whose job is making content. You've got a job, a family, and a camera you're still nervous about.",
      "Daily turns into a streak, and a streak turns into guilt the first day you miss. That's usually where people stop, and it's not because they ran out of things to say.",
      "**Pick a pace you could keep in your worst week. That's the one that lasts.**"
    ]},
    {"id": "script-natural", "claim": "Reading a script is what makes you sound natural", "hidden": false, "added_at": "2026-12-17", "body": [
      "Everybody thinks winging it sounds real. What winging it actually sounds like is \"um, so, yeah, anyway\" for forty seconds while you hunt for your point.",
      "A script means you already know where you're going, so your face can relax and your voice can do the work. Write it the way you talk and read it out loud once before you film. It's also why the challenge writes yours for you.",
      "**Natural doesn't mean unplanned. It means you've stopped worrying about what comes next.**"
    ]},
    {"id": "hello-name", "claim": "Saying \"hi, my name is\" is the fastest way to lose them", "hidden": false, "added_at": "2026-12-17", "body": [
      "The first couple of seconds decide whether somebody stays, and \"hi, my name is\" spends them on something nobody asked for.",
      "Start in the middle. Say what you'd say if a friend asked what's been bugging you lately. Your name can go at the end, or in the caption, or nowhere. People figure out who you are by watching you.",
      "**Lead with the idea. They'll want to know who said it.**"
    ]},
    {"id": "low-views", "claim": "Low views are the best thing that can happen to your first month", "hidden": false, "added_at": "2026-12-17", "body": [
      "Twelve views means you get to be bad in private. You get to try the window light and the standing up and the take you almost deleted, and nobody's keeping score yet.",
      "I've watched people get a big number early and then freeze on the next one, because suddenly there was something to lose.",
      "**Low views are a rehearsal room. Use it before the audience shows up.**"
    ]}
  ]$items$::jsonb);

  v_new := jsonb_set(v_new, '{heading}', to_jsonb('Fifteen things about making content'::text));
  v_new := jsonb_set(v_new, '{close,paragraphs,0}', to_jsonb(replace(
    v_new #>> '{close,paragraphs,0}',
    'Ten changes at once is the same as making zero changes',
    'Changing everything at once is the same as changing nothing')));

  v_problem := public.vault_interactive_problem(v_new, v_book.interactive);
  if v_problem is not null then
    raise exception 'content-lies update rejected: %', v_problem;
  end if;

  update public.solution_vault_books set interactive = v_new, updated_at = now() where id = v_book.id;
end;
$$;
