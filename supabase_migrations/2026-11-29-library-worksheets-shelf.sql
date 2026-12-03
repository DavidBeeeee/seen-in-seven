-- WBR-500 (2026-11-29, David live): "let's implement the worksheets section and
-- move it to there, the goal setting guide can go there too". Adds a shelf
-- column (books | worksheets) and returns it from my_solution_vault_books.
-- The Social Media Reply Strategy becomes a PDF (David's own Google Doc,
-- printed clean) instead of PDF-scraped web text; its chapters stay for rollback.

alter table public.solution_vault_books
  add column if not exists shelf text not null default 'books';
do $$ begin
  alter table public.solution_vault_books
    add constraint solution_vault_books_shelf_check check (shelf in ('books', 'worksheets'));
exception when duplicate_object then null; end $$;

create or replace function public.my_solution_vault_books()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_user uuid := public.vault_caller_user_id();
  v_admin boolean := public.vault_caller_is_admin();
begin
  if v_user is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'slug', b.slug, 'title', b.title, 'subtitle', b.subtitle, 'description', b.description,
      'format', b.format, 'status', b.status, 'shelf', b.shelf, 'cover_url', b.cover_url,
      'content_path', b.content_path, 'content_version', b.content_version, 'page_count', b.page_count,
      'download_enabled', b.download_enabled and b.content_path is not null,
      'download_filename', b.download_filename, 'chapters', b.chapters, 'interactive', b.interactive,
      'admin_preview', not public.member_has_book(v_user, b.id),
      'progress', case when p.user_id is null or p.content_version <> b.content_version then null
        else jsonb_build_object('last_page', p.last_page, 'last_chapter_id', p.last_chapter_id,
          'completed', p.completed, 'updated_at', p.updated_at, 'answers', p.answers) end,
      'progress_reset', p.user_id is not null and p.content_version <> b.content_version
    ) order by b.sort_order, b.created_at)
    from public.solution_vault_books b
    left join public.solution_vault_book_progress p on p.book_id = b.id and p.user_id = v_user
    where public.member_has_book(v_user, b.id) or (v_admin and b.status <> 'retired')
  ), '[]'::jsonb);
end;
$function$;

update public.solution_vault_books set shelf = 'worksheets', updated_at = now()
where slug in ('goal-setting-workbook', 'social-media-reply-strategy');

update public.solution_vault_books set format = 'pdf', download_enabled = false, updated_at = now()
where slug = 'social-media-reply-strategy' and format = 'web';
