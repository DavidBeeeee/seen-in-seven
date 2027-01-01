-- WBR-464 WBR-098. Analytics gets its history back. Review branch only; apply after review.
-- Replaces one internal function. Same signature, return type and grants. No table
-- rows change. Roll back by running 2026-12-31-workerbee-page-updates-slim-v2.sql again.
--
-- Since 2026-12-24 the analytics page view has left out three things the page
-- draws: past work orders, operating day boundaries and the lane run counts.
-- This adds them for p_page='analytics' only. Dashboard, Todo and Momentum 300
-- return the same bytes as slim v2.
--
-- * work-order-history: one row per order, the newest copy, for 90 Eastern
--   calendar days. The table holds several copies of most orders, written before
--   December 24, so reading every copy would list one order many times. The body
--   and two revision counters are left out; the walkthrough stays.
-- * lane-boundaries: the most recently published row only.
-- * daily-report: the newest report that carries a run list, cut to what the
--   lane cards count and the review list prints. Every run keeps its status so
--   the counts stay true; only handed-off runs keep their details.
-- * ward_artifact and ai_employee_desk are left out, as on Dashboard and Todo.
--   js/workerbee.js reads neither.
--
-- BEFORE and AFTER, read-only, run the same statement on each side of the apply:
--   SELECT p, octet_length(r) AS bytes, md5(r) FROM unnest(ARRAY['dashboard','todo','analytics','momentum300']) AS p,
--     LATERAL (SELECT public.workerbee_page_updates(p)::text AS r) AS x;
--   EXPLAIN (ANALYZE,BUFFERS) SELECT public.workerbee_page_updates('analytics');
-- Expect dashboard, todo and momentum300 to keep the same md5 when no row was
-- published in between, and analytics to grow by the restored history.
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
    SELECT to_char((now() AT TIME ZONE 'America/New_York')-interval '14 days','YYYY-MM-DD') AS day,
      to_char((now() AT TIME ZONE 'America/New_York')-interval '90 days','YYYY-MM-DD') AS history_day
  ), newest_runs AS MATERIALIZED (
    -- The one record runStatusFeed() in js/workerbee.js reads: the newest active
    -- report that carries a runs list. An older report's copy is never read.
    SELECT r.id FROM public.workerbee_updates r
    WHERE r.status='active' AND r.kind='summary' AND r.metadata->>'source'='daily-report'
      AND jsonb_typeof(r.metadata->'run_status'->'runs')='array'
    ORDER BY r.metadata->>'report_date' DESC,r.created_at DESC,r.id DESC LIMIT 1
  ), analytics_history AS MATERIALIZED (
    SELECT DISTINCT ON (h.metadata->>'work_order_id') h.id
    FROM public.workerbee_updates h,cutoff
    WHERE p_page='analytics' AND h.kind='outcome' AND h.metadata->>'source'='work-order-history'
      AND h.metadata->>'date'>=cutoff.history_day
    ORDER BY h.metadata->>'work_order_id',h.updated_at DESC,h.created_at DESC,h.id DESC
  ), analytics_boundaries AS MATERIALIZED (
    SELECT b.id FROM public.workerbee_updates b
    WHERE p_page='analytics' AND b.status='active' AND b.kind='diagnostic' AND b.metadata->>'source'='lane-boundaries'
    ORDER BY b.updated_at DESC,b.created_at DESC,b.id DESC LIMIT 1
  ), visible AS MATERIALIZED (
    SELECT u.* FROM public.workerbee_updates u
    WHERE u.status='active' OR (u.status<>'active'
      AND (u.status<>'deferred' OR u.updated_at>=now()-interval '14 days')
      AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)>=now()-interval '90 days')
      -- An order that never closed is deferred and would leave after 14 days.
      OR (p_page='analytics' AND u.id IN (SELECT id FROM analytics_history))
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
      WHEN p_page='analytics' AND u.metadata->>'source' IN ('work-order-history','daily-report') THEN ''
      ELSE u.body END,
    'status',u.status,'action_id',u.action_id,'due_at',u.due_at,
    'metadata',CASE
      WHEN u.status='deferred' AND u.kind='summary' AND u.metadata->>'source'='daily-report'
        THEN jsonb_build_object('source',u.metadata->'source','report_date',u.metadata->'report_date')
      WHEN p_page='momentum300' THEN u.metadata
      WHEN p_page='analytics' AND u.metadata->>'source'='work-order-history'
        THEN u.metadata-ARRAY['revisions_seen','walkthrough_revision']
      WHEN p_page='analytics' AND u.metadata->>'source'='daily-report'
        THEN jsonb_build_object('source',u.metadata->'source','report_date',u.metadata->'report_date',
          'run_status',jsonb_build_object('since',u.metadata->'run_status'->'since','runs',coalesce((
            SELECT jsonb_agg(CASE WHEN run.value->>'status'='handed-off'
              THEN jsonb_strip_nulls(jsonb_build_object('status',run.value->'status','runId',run.value->'runId',
                'lane',run.value->'lane','date',run.value->'date','orderId',run.value->'orderId',
                'commit',coalesce(run.value->>'commit',run.value->>'endCommit'),'finishedAt',run.value->'finishedAt',
                'reviewLane',run.value->'reviewLane','reviewQueue',run.value->'reviewQueue'))
              ELSE jsonb_build_object('status',run.value->'status') END ORDER BY run.ord)
            FROM jsonb_array_elements(u.metadata->'run_status'->'runs') WITH ORDINALITY AS run(value,ord)),'[]'::jsonb)))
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
        WHEN p_page IN ('dashboard','todo','analytics') THEN u.metadata-ARRAY['ward_artifact','ai_employee_desk']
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
      OR u.id IN (SELECT id FROM analytics_history)
      OR u.id IN (SELECT id FROM analytics_boundaries)
      OR u.id IN (SELECT id FROM newest_runs)
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_page_updates(text) FROM public,anon,authenticated,service_role;
COMMIT;
