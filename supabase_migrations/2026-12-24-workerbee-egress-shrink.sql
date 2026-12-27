-- WBR-444. Review branch only. Apply atomically after the quota restriction lifts.
-- Existing signatures, return types and legacy profiles remain available.
-- No table rows are changed. Roll back readers with the December 9 and 17 files.
BEGIN;

CREATE OR REPLACE FUNCTION public.workerbee_publication_read(p_profile text, p_server_secret text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB' AS $$
DECLARE sources text[];
BEGIN
  IF NOT public.workerbee_authorized(p_server_secret) THEN
    RAISE EXCEPTION 'WorkerBee access denied' USING errcode = '42501';
  END IF;
  sources := CASE p_profile
    WHEN 'publication-health' THEN ARRAY['runtime-health-gate']
    WHEN 'publication-grade' THEN ARRAY['evolution-grade']
    WHEN 'publication-reports' THEN ARRAY['daily-report','runtime-health-gate','this-week']
    WHEN 'publication-plan' THEN ARRAY['morning-work-order','work-order-history','lane-boundaries']
    WHEN 'publication-queue' THEN ARRAY['execution-queue','roadmap','commitment','metrics','morning-work-order','daily-report']
    WHEN 'publication-verify' THEN ARRAY['morning-work-order','daily-report']
    ELSE NULL END;
  IF sources IS NULL THEN RAISE EXCEPTION 'Unknown publication profile' USING errcode = '22023'; END IF;
  RETURN jsonb_build_object('_partialUpdates',true,'generatedAt',now(),'updates',coalesce((
    SELECT jsonb_agg(CASE
      WHEN p_profile = 'publication-verify' THEN jsonb_build_object(
        'id',u.id,'kind',u.kind,'status',u.status,'updated_at',u.updated_at,
        'metadata',jsonb_build_object('source',u.metadata->'source','date',u.metadata->'date',
          'work_order_id',u.metadata->'work_order_id','report_date',u.metadata->'report_date'))
      ELSE to_jsonb(u) || jsonb_build_object(
        'body',CASE WHEN u.kind='summary' AND u.status='deferred' AND u.metadata->>'source'='daily-report' THEN '' ELSE u.body END,
        'metadata',CASE
          WHEN u.kind='summary' AND u.status='deferred' AND u.metadata->>'source'='daily-report'
            THEN jsonb_build_object('source',u.metadata->'source','report_date',u.metadata->'report_date')
          WHEN p_profile='publication-queue' THEN u.metadata - ARRAY['ward_artifact','momentum_hub_artifact','ai_employee_desk']
          ELSE u.metadata END,
        'notes',coalesce((SELECT jsonb_agg(to_jsonb(n) ORDER BY n.created_at)
          FROM public.workerbee_task_notes n WHERE n.update_id=u.id),'[]'::jsonb))
      END ORDER BY u.created_at DESC)
    FROM public.workerbee_updates u
    WHERE ((u.metadata->>'source')=ANY(sources) OR (p_profile='publication-queue' AND u.kind='needs_david' AND u.status='active'))
      AND (u.status='active' OR (u.status<>'active'
        AND (u.status<>'deferred' OR u.updated_at>=now()-interval '14 days')
        AND coalesce(nullif(u.metadata->>'completed_at','')::timestamptz,u.updated_at)>=now()-interval '90 days'))
  ),'[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_publication_read(text,text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_publication_read(text,text) TO anon,authenticated;

-- Internal only: page readers select updates directly, never build full bootstrap.
CREATE OR REPLACE FUNCTION public.workerbee_page_updates(p_page text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB' AS $$
  WITH update_notes AS (
    SELECT n.update_id,json_agg(n ORDER BY n.created_at) AS notes
    FROM public.workerbee_task_notes n WHERE n.update_id IS NOT NULL GROUP BY n.update_id
  ), shown AS MATERIALIZED (
    SELECT coalesce(min(r.metadata->>'report_date'),'') AS oldest_report
    FROM public.workerbee_updates r
    WHERE r.status='active' AND r.kind='summary' AND r.metadata->>'source'='daily-report'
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
        ELSE u.metadata END) - 'momentum_hub_artifact' END,
    'created_at',u.created_at,'updated_at',u.updated_at,
    'notes',coalesce(n.notes,'[]'::json)
  ) ORDER BY u.created_at DESC),'[]'::json)
  FROM visible u CROSS JOIN shown LEFT JOIN update_notes n ON n.update_id=u.id
  WHERE CASE p_page
    WHEN 'momentum300' THEN u.metadata ? 'momentum_hub_artifact'
    WHEN 'dashboard' THEN (
      u.metadata->>'source'=ANY(ARRAY['this-week','runtime-health-gate','evolution-grade','daily-report',
        'metrics','roadmap','execution-queue','commitment','morning-work-order','work-order-history'])
      OR u.kind='needs_david')
      AND (u.metadata->>'source' IS DISTINCT FROM 'metrics' OR u.id IN (SELECT id FROM latest_metrics))
    WHEN 'todo' THEN (u.metadata->>'source'=ANY(ARRAY['commitment','operations-catalog','lane-boundaries'])
      OR u.kind IN ('commitment','needs_david','blocker')
      OR (u.status='active' AND u.kind IN ('outcome','proposal')))
      AND u.metadata->>'source' IS DISTINCT FROM 'metrics'
      AND u.metadata->>'source' IS DISTINCT FROM 'work-order-history'
    WHEN 'analytics' THEN u.metadata->>'source'=ANY(ARRAY['metrics','operations-catalog','roadmap','execution-queue','commitment'])
      OR u.kind='needs_david'
    ELSE false END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_page_updates(text) FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.workerbee_read_json(p_profile text DEFAULT 'all'::text, p_server_secret text DEFAULT NULL::text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB' AS $$
DECLARE result jsonb; desk jsonb; edits jsonb;
BEGIN
  IF NOT public.workerbee_authorized(p_server_secret) THEN
    RAISE EXCEPTION 'WorkerBee access denied' USING errcode = '42501';
  END IF;
  -- Legacy routes retain their exact producers and shapes.
  IF p_profile='updates' THEN
    RETURN json_build_object('updates',public.workerbee_updates_feed(),'generatedAt',now());
  ELSIF p_profile='full' THEN RETURN public.workerbee_bootstrap_json(p_server_secret);
  ELSIF p_profile IN ('cmo-edits','cmo-desk-only') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'key',u.item_key,'employeeId',u.employee_id,'column',u.column_key,'origin',u.origin,
      'task',u.task,'nextAction',u.next_action,'status',u.status,'blocked',u.blocked,
      'evidenceLatest',u.evidence_latest,'passNotes',u.pass_notes,'updatedBy',u.updated_by,
      'updatedAt',u.updated_at,'createdAt',u.created_at) ORDER BY u.created_at,u.item_key),'[]'::jsonb)
      INTO edits FROM public.cmo_desk_updates u;
    result := jsonb_build_object('generatedAt',now(),'cmoUpdates',edits);
    IF p_profile='cmo-desk-only' THEN
      SELECT metadata->'ai_employee_desk' INTO desk FROM public.workerbee_updates
        WHERE metadata ? 'ai_employee_desk' ORDER BY created_at DESC LIMIT 1;
      result := result || jsonb_build_object('employeeDesk',desk);
    END IF;
    RETURN result::json;
  ELSIF p_profile IN ('dashboard','todo','analytics','momentum300','clients','journal') THEN
    result := jsonb_build_object('generatedAt',now());
    IF p_profile IN ('dashboard','todo','analytics','momentum300') THEN
      result := result || jsonb_build_object('updates',public.workerbee_page_updates(p_profile));
    END IF;
    IF p_profile IN ('dashboard','todo','clients') THEN
      -- Existing task producer is already scoped; it does not build bootstrap.
      result := result || public.workerbee_read('tasks',p_server_secret);
    END IF;
    IF p_profile IN ('dashboard','todo') THEN
      result := result || jsonb_build_object('clients',coalesce((SELECT jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'notes',coalesce((SELECT jsonb_agg(to_jsonb(n) ORDER BY n.created_at)
          FROM public.workerbee_client_notes n WHERE n.client_id=c.id),'[]'::jsonb),
        'changes',coalesce((SELECT jsonb_agg(to_jsonb(ch) ORDER BY ch.created_at DESC)
          FROM public.workerbee_client_changes ch WHERE ch.client_id=c.id),'[]'::jsonb))
        ORDER BY c.archived_at IS NOT NULL,c.display_order NULLS LAST,c.name) FROM public.workerbee_clients c),'[]'::jsonb));
    ELSIF p_profile='clients' THEN result := result || public.workerbee_read('operations',p_server_secret);
    END IF;
    IF p_profile='dashboard' THEN
      result := result || jsonb_build_object(
        'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.starts_at NULLS LAST,e.title)
          FROM public.workerbee_events e WHERE e.archived_at IS NULL),'[]'::jsonb),
        'products',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY CASE p.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,p.name)
          FROM public.workerbee_products p WHERE p.archived_at IS NULL),'[]'::jsonb));
    END IF;
    IF p_profile IN ('dashboard','journal') THEN
      result := result || jsonb_build_object('journal',coalesce((SELECT jsonb_agg(to_jsonb(j) ORDER BY j.entry_date DESC,j.created_at DESC)
        FROM (SELECT * FROM public.workerbee_journal ORDER BY entry_date DESC,created_at DESC LIMIT 60) j),'[]'::jsonb));
    END IF;
    result := result || jsonb_build_object('readState',(SELECT to_jsonb(r) FROM public.workerbee_read_state r WHERE r.viewer_id=(SELECT auth.uid())));
    RETURN result::json;
  END IF;
  -- notes/revisions/captures/tasks/hub-scores/cmo-questions/operations and 22023
  -- unknown-profile handling remain owned by the legacy reader, unchanged.
  RETURN public.workerbee_read(p_profile,p_server_secret)::json;
END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_read_json(text,text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_read_json(text,text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.workerbee_egress_cycle_summary(p_server_secret text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  at_utc timestamp := timezone('UTC',now());
  cycle_start timestamptz; cycle_end timestamptz;
  measured numeric; used numeric; quota constant bigint := 5368709120;
  first_trip timestamptz; first_bytes numeric; first_percent numeric;
BEGIN
  IF NOT public.workerbee_authorized(p_server_secret) THEN
    RAISE EXCEPTION 'WorkerBee access denied' USING errcode = '42501';
  END IF;
  cycle_start := (date_trunc('month',at_utc)+interval '26 days'
    - CASE WHEN extract(day FROM at_utc)<27 THEN interval '1 month' ELSE interval '0' END) AT TIME ZONE 'UTC';
  cycle_end := ((cycle_start AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC';
  -- Aggregate in SQL: never return the ledger and never inherit a REST row cap.
  -- Match the existing meter's 64 MiB report cap and 25% unmetered margin.
  SELECT coalesce(sum(CASE WHEN jsonb_typeof(m->'bytes')='number' AND (m->>'bytes')::numeric>=0
    THEN CASE WHEN m->>'route' ~ '^(client:|workerbee-tooling)' THEN least((m->>'bytes')::numeric,67108864)
      ELSE (m->>'bytes')::numeric END ELSE 0 END),0) INTO measured
  FROM (SELECT CASE WHEN l.event_type='studio_egress_response' THEN l.detail ELSE l.detail->'egress' END AS m
    FROM public.logs l WHERE l.created_at>=cycle_start AND l.created_at<cycle_end AND l.created_at<=now()
      AND (l.event_type='studio_egress_response' OR l.event_type LIKE 'storysculpt_%')) ledger;
  used := ceil(measured*1.25);
  -- Historical first trip, not today's corrected total. This is read-only;
  -- the API writes the once-per-cycle receipt in its separately reviewed lane.
  -- Canonical receipt fields are bytesUsed and percentUsed; old short names
  -- remain readable. Missing or invalid figures stay null, never borrowed.
  SELECT l.created_at,
    CASE WHEN jsonb_typeof(coalesce(l.detail->'bytesUsed',l.detail->'bytes'))='number' THEN
      CASE WHEN coalesce(l.detail->>'bytesUsed',l.detail->>'bytes')::numeric>=0
        THEN coalesce(l.detail->>'bytesUsed',l.detail->>'bytes')::numeric END END,
    CASE WHEN jsonb_typeof(coalesce(l.detail->'percentUsed',l.detail->'percent'))='number' THEN
      CASE WHEN coalesce(l.detail->>'percentUsed',l.detail->>'percent')::numeric>=0
        THEN coalesce(l.detail->>'percentUsed',l.detail->>'percent')::numeric END END
    INTO first_trip,first_bytes,first_percent
  FROM public.logs l WHERE l.event_type='studio_egress_brake_tripped'
    AND l.created_at>=cycle_start AND l.created_at<cycle_end AND l.created_at<=now()
  ORDER BY l.created_at,l.detail::text LIMIT 1;
  RETURN jsonb_build_object(
    'cycleStart',to_char(cycle_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'cycleEnd',to_char(cycle_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'bytesUsed',used,'measuredBytes',measured,'limitBytes',quota,
    'percentUsed',used/quota*100,'brakeActive',used>=quota*0.60,
    'firstTrippedAt',CASE WHEN first_trip IS NOT NULL THEN to_char(first_trip AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
    'firstTrippedBytes',first_bytes,'firstTrippedPercent',first_percent);
END;
$$;
REVOKE ALL ON FUNCTION public.workerbee_egress_cycle_summary(text) FROM public;
GRANT EXECUTE ON FUNCTION public.workerbee_egress_cycle_summary(text) TO anon,authenticated,service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
