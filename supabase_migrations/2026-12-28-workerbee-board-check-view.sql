-- WBR-444, 2026-12-28 evening. The board-check view.
--
-- check-board-visible.mjs runs on every WorkerBee commit and reads the todo
-- view (1.02 MB). It only asks js/panels.mjs whether four panels are empty,
-- and dashboardPanels() and boardCards() read seven fields of each row: id,
-- kind, status, updated_at and metadata.source, metadata.owner and
-- metadata.completed_at. This function returns exactly those fields for exactly
-- the rows those two functions can show (their own slices: all needs and board
-- cards, the newest 10 commitments and 10 diagnostics, the 8 latest completions),
-- so the gate reads tens of kilobytes and computes the same panels.
--
-- Additive only: a new function. workerbee_read_json and every existing profile
-- are untouched. Until this is applied the API answers ?view=board-check with
-- the todo view, never the full bootstrap.
CREATE OR REPLACE FUNCTION public.workerbee_board_check_json(p_server_secret text DEFAULT NULL::text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.workerbee_authorized(p_server_secret) THEN
    RAISE EXCEPTION 'WorkerBee access denied' USING errcode = '42501';
  END IF;
  RETURN json_build_object('generatedAt',now(),'updates',coalesce((
    WITH open_rows AS MATERIALIZED (
      SELECT u.* FROM public.workerbee_updates u
      WHERE u.status NOT IN ('rejected','completed','deferred','approved','acknowledged')
    ), picked AS (
      -- needs: every open row that is David's (no slice in panels.mjs).
      SELECT o.id,o.created_at FROM open_rows o
        WHERE o.kind='needs_david' OR (o.metadata->>'owner'='david' AND o.metadata->>'source' IS DISTINCT FROM 'commitment')
      -- boardCards: every active roadmap and execution-queue card (no slice).
      UNION SELECT o.id,o.created_at FROM open_rows o
        WHERE o.kind='commitment' AND o.status='active' AND o.metadata->>'source' IN ('execution-queue','roadmap')
      -- commitments: panels.mjs shows the newest 10.
      UNION (SELECT o.id,o.created_at FROM open_rows o
        WHERE o.kind IN ('commitment','blocker') AND o.metadata->>'source'='commitment'
        ORDER BY o.created_at DESC,o.id DESC LIMIT 10)
      -- diagnostics: the newest 10 open, metrics snapshots left out.
      UNION (SELECT o.id,o.created_at FROM open_rows o
        WHERE o.kind='diagnostic' AND o.metadata->>'source' IS DISTINCT FROM 'metrics'
        ORDER BY o.created_at DESC,o.id DESC LIMIT 10)
      -- completed: the 8 most recently finished inside the 14-day window.
      UNION (SELECT u.id,u.created_at FROM public.workerbee_updates u
        WHERE u.status='completed'
          AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)>=now()-interval '14 days'
        ORDER BY coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at) DESC,u.id DESC LIMIT 8)
    )
    SELECT json_agg(json_build_object(
      'id',u.id,'kind',u.kind,'status',u.status,'updated_at',u.updated_at,
      'metadata',json_build_object(
        'source',u.metadata->'source','owner',u.metadata->'owner','completed_at',u.metadata->'completed_at')
    ) ORDER BY u.created_at DESC,u.id DESC)
    FROM public.workerbee_updates u WHERE u.id IN (SELECT id FROM picked)
  ),'[]'::json),'_view','board-check');
END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_board_check_json(text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_board_check_json(text) TO anon,authenticated,service_role;
