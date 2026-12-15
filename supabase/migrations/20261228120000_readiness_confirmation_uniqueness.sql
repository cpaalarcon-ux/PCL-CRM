-- One open confirmation per client and readiness area, even when a preparer
-- cannot see another preparer's proposal under row-level security.
CREATE UNIQUE INDEX change_proposals_readiness_open
 ON erp_private.change_proposals(client_id,(payload->>'area'))
 WHERE action='readiness_confirmation' AND status IN ('Proposed','Checked');

CREATE UNIQUE INDEX change_proposals_readiness_exact
 ON erp_private.change_proposals(client_id,(payload->>'area'),
  md5(payload->>'baseline'),md5(payload->>'proposed'),md5(payload->>'evidence'))
 WHERE action='readiness_confirmation' AND status IN ('Proposed','Checked','Approved');

-- Return opaque row-version stamps so staff with different record visibility
-- can detect source edits. The function returns no restricted record fields.
CREATE FUNCTION erp_private.client_readiness_stamps(p_client uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH projects AS (
  SELECT p.project_id,p.client_hold,p.xmin::text stamp
  FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL
 ), versions(area,record,stamp) AS (
  SELECT 'registration',f.field_key,f.xmin::text FROM erp_private.client_field_facts f WHERE f.client_id=p_client AND f.status<>'Superseded'
   AND f.field_key IN ('registration_number','national_id','incorporation_date','registered_address','registration_category','business_name')
  UNION ALL SELECT 'ownership',b.owner_id::text,b.xmin::text FROM erp_private.beneficial_owners b WHERE b.client_id=p_client AND b.deleted_at IS NULL
  UNION ALL SELECT 'ownership',p.party_id::text,p.xmin::text FROM erp_private.client_parties p WHERE p.client_id=p_client
  UNION ALL SELECT 'ownership',h.holder_id::text,h.xmin::text FROM erp_private.client_office_holders h WHERE h.client_id=p_client
  UNION ALL SELECT 'evidence',e.evidence_id::text,e.xmin::text FROM erp_private.client_kyc_evidence e WHERE e.client_id=p_client AND e.deleted_at IS NULL
  UNION ALL SELECT 'compliance',k.client_id::text,k.xmin::text FROM erp_private.client_compliance k WHERE k.client_id=p_client AND k.deleted_at IS NULL
  UNION ALL SELECT 'letters',l.record_id::text,l.xmin::text FROM erp_private.client_letter_records l WHERE l.client_id=p_client AND l.superseded_at IS NULL
  UNION ALL SELECT 'projects',p.project_id::text,p.stamp FROM projects p
  UNION ALL SELECT 'schedules',s.project_id::text,s.xmin::text FROM erp_private.project_schedules s JOIN projects p USING(project_id) WHERE s.deleted_at IS NULL
  UNION ALL SELECT 'tasks',t.task_id::text,t.xmin::text FROM erp_private.tasks t JOIN projects p USING(project_id) WHERE t.deleted_at IS NULL
  UNION ALL SELECT 'opening',j.journal_id::text,j.xmin::text FROM erp_private.ledger_journals j JOIN erp_private.ledger_periods l USING(period_id) WHERE l.client_id=p_client AND j.kind='Opening'
  UNION ALL SELECT 'opening',d.document_id::text,d.xmin::text FROM erp_private.documents d WHERE d.client_id=p_client AND d.import_purpose='Opening TB' AND d.deleted_at IS NULL AND d.archived_at IS NULL
 ), summary AS (
  SELECT area,md5(jsonb_agg(jsonb_build_array(record,stamp) ORDER BY record,stamp)::text) digest FROM versions GROUP BY area
 )
 SELECT jsonb_build_object(
  'held',EXISTS(SELECT 1 FROM projects WHERE client_hold IS NOT NULL),
  'versions',coalesce((SELECT jsonb_object_agg(area,digest) FROM summary),'{}'::jsonb)
 )
 WHERE coalesce((erp_private.actor()).category_code IN ('ASSISTANT','SUPERVISOR','MANAGER','PARTNER'),false)
  AND erp_private.client_allowed(p_client);
$$;
REVOKE ALL ON FUNCTION erp_private.client_readiness_stamps(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION erp_private.client_readiness_stamps(uuid) TO erp_api;
