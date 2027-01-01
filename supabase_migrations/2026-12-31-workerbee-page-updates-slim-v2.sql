-- WBR-098. Slimmer Dashboard and Todo reads. Review branch only; apply after review.
-- Replaces one internal function. Same signature, return type and grants. No table
-- rows change. Roll back by running workerbee_page_updates from
-- 2026-12-24-workerbee-egress-shrink.sql again.
--
-- BEFORE and AFTER, read-only, run the same statement on each side of the apply:
--   SELECT p, octet_length(public.workerbee_page_updates(p)::text) AS bytes
--   FROM unnest(ARRAY['dashboard','todo','analytics','momentum300']) AS p;
--   EXPLAIN (ANALYZE,BUFFERS) SELECT public.workerbee_page_updates('dashboard');
--   EXPLAIN (ANALYZE,BUFFERS) SELECT public.workerbee_page_updates('todo');
-- Expect dashboard over 55 percent smaller, todo over 30 percent smaller,
-- analytics and momentum300 the same.
BEGIN;

CREATE OR REPLACE FUNCTION public.workerbee_page_updates(p_page text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB' AS $$
  WITH update_notes AS (
    SELECT n.update_id,json_agg(n ORDER BY n.created_at) AS notes
    FROM public.workerbee_task_notes n WHERE n.update_id IS NOT NULL GROUP BY n.update_id
  ), shown AS MATERIALIZED (
    SELECT coalesce(min(r.metadata->>'report_date'),'') AS oldest_report
    FROM public.workerbee_updates r
    WHERE r.status='active' AND r.kind='summary' AND r.metadata->>'source'='daily-report'
  ), cutoff AS MATERIALIZED (
    -- Work order and run dates are Eastern calendar days, compared as ISO text.
    SELECT to_char((now() AT TIME ZONE 'America/New_York')-interval '14 days','YYYY-MM-DD') AS day
  ), newest_runs AS MATERIALIZED (
    -- The one record runStatusFeed() in js/workerbee.js reads: the newest active
    -- report that carries a runs list. An older report's copy is never read.
    SELECT r.id FROM public.workerbee_updates r
    WHERE r.status='active' AND r.kind='summary' AND r.metadata->>'source'='daily-report'
      AND jsonb_typeof(r.metadata->'run_status'->'runs')='array'
    ORDER BY r.metadata->>'report_date' DESC,r.created_at DESC,r.id DESC LIMIT 1
  ), visible AS MATERIALIZED (
    SELECT u.* FROM public.workerbee_updates u
    WHERE u.status='active' OR (u.status<>'active'
      AND (u.status<>'deferred' OR u.updated_at>=now()-interval '14 days')
      AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)>=now()-interval '90 days')
  ), latest_metrics AS (
    -- Same snapshot-date ordering as metricSnapshots() in js/workerbee.js.
    SELECT id FROM visible WHERE kind='diagnostic' AND metadata->>'source'='metrics'
      AND metadata->'snapshot' IS NOT NULL AND metadata->'snapshot'<>'null'::jsonb
    ORDER BY metadata->'snapshot'->>'date' DESC,created_at DESC,id DESC LIMIT 1
  )
  SELECT coalesce(json_agg(json_build_object(
    'id',u.id,'kind',u.kind,'title',u.title,
    'body',CASE
      WHEN u.status='deferred' AND u.kind='summary' AND u.metadata->>'source'='daily-report' THEN ''
      WHEN p_page='dashboard' AND u.metadata->>'source'='work-order-history'
        AND u.metadata->>'date'<shown.oldest_report THEN ''
      ELSE u.body END,
    'status',u.status,'action_id',u.action_id,'due_at',u.due_at,
    'metadata',CASE
      WHEN u.status='deferred' AND u.kind='summary' AND u.metadata->>'source'='daily-report'
        THEN jsonb_build_object('source',u.metadata->'source','report_date',u.metadata->'report_date')
      WHEN p_page='momentum300' THEN u.metadata
      ELSE (CASE
        WHEN u.status<>'active' AND u.kind='outcome' AND u.metadata->>'source'='morning-work-order'
          AND u.metadata->>'date'<shown.oldest_report
          THEN u.metadata - ARRAY['walkthrough','delivery','build_contract','done_when']
        WHEN u.kind='summary' AND u.metadata->>'source'='daily-report' THEN
          CASE WHEN u.id IN (SELECT id FROM newest_runs)
            -- Lane reviews lists every handed-off run whatever its age; every
            -- other run is drawn only on the card of a report day on the page.
            THEN jsonb_set(u.metadata,'{run_status,runs}',coalesce((
              SELECT jsonb_agg(run.value ORDER BY run.ord)
              FROM jsonb_array_elements(u.metadata->'run_status'->'runs') WITH ORDINALITY AS run(value,ord)
              WHERE run.value->>'status'='handed-off' OR run.value->>'date'>=cutoff.day
                OR run.value->>'date'>=nullif(shown.oldest_report,'')),'[]'::jsonb))
            ELSE u.metadata-'run_status' END
        WHEN p_page IN ('dashboard','todo') THEN u.metadata-ARRAY['ward_artifact','ai_employee_desk']
        ELSE u.metadata END) - 'momentum_hub_artifact' END,
    'created_at',u.created_at,'updated_at',u.updated_at,
    'notes',coalesce(n.notes,'[]'::json)
  ) ORDER BY u.created_at DESC),'[]'::json)
  FROM visible u CROSS JOIN shown CROSS JOIN cutoff LEFT JOIN update_notes n ON n.update_id=u.id
  WHERE CASE p_page
    WHEN 'momentum300' THEN u.metadata ? 'momentum_hub_artifact'
    WHEN 'dashboard' THEN (
      u.metadata->>'source'=ANY(ARRAY['this-week','runtime-health-gate','evolution-grade','daily-report',
        'metrics','roadmap','execution-queue','commitment','morning-work-order','work-order-history'])
      OR u.kind='needs_david')
      AND (u.metadata->>'source' IS DISTINCT FROM 'metrics' OR u.id IN (SELECT id FROM latest_metrics))
      -- todaysWalkthroughs() draws active and completed orders for each report
      -- day on the page, so a completed order stays until its report leaves.
      AND NOT coalesce(u.metadata->>'source'='morning-work-order' AND u.status<>'active'
        AND (u.status<>'completed' OR u.metadata->>'date'<shown.oldest_report),false)
      AND NOT coalesce(u.metadata->>'source'='work-order-history' AND u.metadata->>'date'<cutoff.day,false)
      -- Finished cards: the same 14 days as COMPLETED_WINDOW_DAYS in js/panels.mjs.
      AND NOT coalesce(u.status='completed' AND u.kind='commitment'
        AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)<now()-interval '14 days',false)
    WHEN 'todo' THEN (u.metadata->>'source'=ANY(ARRAY['commitment','operations-catalog','lane-boundaries'])
      OR u.kind IN ('commitment','needs_david','blocker')
      OR (u.status='active' AND u.kind IN ('outcome','proposal')))
      AND u.metadata->>'source' IS DISTINCT FROM 'metrics'
      AND u.metadata->>'source' IS DISTINCT FROM 'work-order-history'
      -- Finished cards: the same 14 days as COMPLETED_WINDOW_DAYS in js/panels.mjs.
      AND NOT coalesce(u.status='completed' AND u.kind='commitment'
        AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)<now()-interval '14 days',false)
    WHEN 'analytics' THEN u.metadata->>'source'=ANY(ARRAY['metrics','operations-catalog','roadmap','execution-queue','commitment'])
      OR u.kind='needs_david'
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_page_updates(text) FROM public,anon,authenticated,service_role;
COMMIT;
