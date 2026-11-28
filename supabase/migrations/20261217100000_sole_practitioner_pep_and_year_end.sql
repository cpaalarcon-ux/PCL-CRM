-- Sole Practitioner Exemption for the EQCR, mandatory PEP status on every KYC profile.
-- The exemption is a firm policy a Partner confirms (default off). It never applies to deposit-taking SACCOs, other SACCOs or public interest entities.
-- Whether the firm has one active Partner is worked out from the staff records each time, never stored.

-- 1. The policy setting. Default off; "not confirmed" until a Partner saves it.
ALTER TABLE erp_private.system_settings DROP CONSTRAINT IF EXISTS system_settings_sole_practitioner;
ALTER TABLE erp_private.system_settings ADD CONSTRAINT system_settings_sole_practitioner CHECK(key<>'SOLE_PRACTITIONER_EXEMPTION' OR value IN('true','false'));
INSERT INTO erp_private.system_settings(key,value,note) VALUES
 ('SOLE_PRACTITIONER_EXEMPTION','false','Default: off. When a Partner turns it on, the only active Partner may waive the EQCR on an audit of a client that is not a SACCO and not a public interest entity, by signing a declaration with reasons. It never applies to deposit-taking SACCOs or public interest entities.')
ON CONFLICT(key) DO NOTHING;

CREATE OR REPLACE FUNCTION erp_private.audit_policy_save(p_key text,p_value text,p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can set firm audit policy' USING ERRCODE='42501'; END IF;
 IF p_key NOT IN('AUDIT_FILE_LOCK_DAYS','AUDIT_FILE_LOCK_ANCHOR','SACCO_DT_REQUIRES_EQCR','SACCO_DT_REQUIRES_STATUTORY_REPORT','AUDIT_DEADLINE_LOCK_ENFORCED','AUDIT_LOCK_EXTENSION_ALLOWED','SOLE_PRACTITIONER_EXEMPTION') THEN RAISE EXCEPTION 'Unknown policy setting' USING ERRCODE='22023'; END IF;
 IF p_key='AUDIT_FILE_LOCK_DAYS' AND NOT (btrim(COALESCE(p_value,'')) ~ '^[0-9]{1,3}$' AND CASE WHEN btrim(COALESCE(p_value,'')) ~ '^[0-9]{1,3}$' THEN btrim(p_value)::integer BETWEEN 1 AND 365 ELSE false END) THEN RAISE EXCEPTION 'Enter the number of days, from 1 to 365' USING ERRCODE='23514'; END IF;
 IF p_key='AUDIT_FILE_LOCK_ANCHOR' AND btrim(COALESCE(p_value,'')) NOT IN('REPORT_DATE','YEAR_END') THEN RAISE EXCEPTION 'Choose the audit report date or the financial year end' USING ERRCODE='23514'; END IF;
 IF p_key IN('SACCO_DT_REQUIRES_EQCR','SACCO_DT_REQUIRES_STATUTORY_REPORT','AUDIT_DEADLINE_LOCK_ENFORCED','AUDIT_LOCK_EXTENSION_ALLOWED','SOLE_PRACTITIONER_EXEMPTION') AND btrim(COALESCE(p_value,'')) NOT IN('true','false') THEN RAISE EXCEPTION 'Choose yes or no' USING ERRCODE='23514'; END IF;
 IF length(btrim(COALESCE(p_note,'')))<10 THEN RAISE EXCEPTION 'Record why, in at least 10 characters' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.system_settings SET value=btrim(p_value),note=btrim(p_note),updated_by=a.staff_id WHERE key=p_key;
 IF p_key='SOLE_PRACTITIONER_EXEMPTION' THEN
  INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
  VALUES(a.auth_user_id,current_user,'system_settings','SOLE_PRACTITIONER_EXEMPTION_SET',p_key,jsonb_build_object('value',btrim(p_value),'note',btrim(p_note)));
 END IF;
 RETURN jsonb_build_object('ok',true);
END $$;

-- 2. The waiver is a logged quality decision, kept beside the EQCR approvals.
ALTER TABLE erp_private.audit_quality_logs DROP CONSTRAINT IF EXISTS audit_quality_logs_kind_check;
ALTER TABLE erp_private.audit_quality_logs ADD CONSTRAINT audit_quality_logs_kind_check CHECK(kind IN('EQCR approved','EQCR returned','EQCR approval void','Breach acknowledged','EQCR waived'));

-- True only while every condition still holds: the setting is on and confirmed, the file's client is neither a SACCO nor a PIE, and the firm still has a single active Partner.
CREATE OR REPLACE FUNCTION erp_private.audit_eqcr_waiver_allowed(p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT COALESCE((
  SELECT (SELECT s.value='true' AND s.updated_by IS NOT NULL FROM erp_private.system_settings s WHERE s.key='SOLE_PRACTITIONER_EXEMPTION')
   AND erp_private.client_sacco_type(f.client_id)='NOT_SACCO'
   AND NOT COALESCE(c.is_pie,false)
   AND (SELECT count(*) FROM erp_private.staff_members m WHERE m.category_code='PARTNER' AND m.access_status='Active' AND m.deleted_at IS NULL
        AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=m.staff_id AND x.firm_id=f.handling_firm_id AND x.deleted_at IS NULL))=1
   AND NOT EXISTS(SELECT 1 FROM erp_private.firm_practice_declarations d WHERE d.firm_id=f.handling_firm_id AND d.declaration_id=(SELECT d2.declaration_id FROM erp_private.firm_practice_declarations d2 WHERE d2.firm_id=f.handling_firm_id ORDER BY d2.declared_at DESC,d2.declaration_id DESC LIMIT 1) AND d.practitioners>1)
  FROM erp_private.audit_files f JOIN erp_private.clients c ON c.client_id=f.client_id WHERE f.audit_file_id=p_file),false)
$$;

CREATE OR REPLACE FUNCTION erp_private.audit_eqcr_waive(p_file uuid,p_reasons text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;f erp_private.audit_files;c erp_private.clients;
BEGIN
 a:=erp_private.actor();
 IF a.staff_id IS NULL OR a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only the Partner can sign the Sole Practitioner Declaration' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM erp_private.audit_files WHERE audit_file_id=p_file AND erp_private.project_allowed(project_id) FOR UPDATE;
 IF f.audit_file_id IS NULL THEN RAISE EXCEPTION 'Audit file unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.clients WHERE client_id=f.client_id;
 IF erp_private.client_sacco_type(f.client_id)<>'NOT_SACCO' OR COALESCE(c.is_pie,false) THEN
  RAISE EXCEPTION 'The Sole Practitioner Exemption does not apply to SACCOs or public interest entities. An EQCR by a second reviewer is required.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.audit_eqcr_required(p_file) THEN RAISE EXCEPTION 'This file does not need an EQCR' USING ERRCODE='23514'; END IF;
 IF f.file_status<>'In Review' THEN RAISE EXCEPTION 'The declaration is signed while the file is In Review' USING ERRCODE='23514'; END IF;
 IF NOT COALESCE((SELECT s.value='true' AND s.updated_by IS NOT NULL FROM erp_private.system_settings s WHERE s.key='SOLE_PRACTITIONER_EXEMPTION'),false) THEN
  RAISE EXCEPTION 'The Sole Practitioner Exemption is not switched on in firm policy' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.audit_eqcr_waiver_allowed(p_file) THEN RAISE EXCEPTION 'The firm has more than one active Partner for this file. A second Partner gives the EQCR.' USING ERRCODE='23514'; END IF;
 IF NOT erp_private.sole_active_partner() THEN RAISE EXCEPTION 'You are not the firm''s only active Partner' USING ERRCODE='42501'; END IF;
 IF length(btrim(COALESCE(p_reasons,'')))<50 THEN RAISE EXCEPTION 'Record the reasons in at least 50 characters: why no independent reviewer is available and what you did instead' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.audit_quality_logs(audit_file_id,kind,note,created_by) VALUES(p_file,'EQCR waived',btrim(p_reasons),a.staff_id);
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
 VALUES(a.auth_user_id,current_user,'audit_files','SOLE_PRACTITIONER_OVERRIDE',p_file::text,jsonb_build_object('client_id',f.client_id,'reasons',btrim(p_reasons),'waived','EQCR'));
 RETURN jsonb_build_object('ok',true);
END $$;

-- The status shows the waiver as satisfying the gate only while it is still allowed. A second Partner, a SACCO or PIE classification, or the setting being switched off ends it.
CREATE OR REPLACE FUNCTION erp_private.audit_eqcr_status(p_file uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a erp_private.staff_members;f erp_private.audit_files;req boolean;last record;elig integer;mine text[];waived boolean;
BEGIN
 a:=erp_private.actor();
 SELECT * INTO f FROM erp_private.audit_files WHERE audit_file_id=p_file AND erp_private.project_allowed(project_id);
 IF f.audit_file_id IS NULL OR a.staff_id IS NULL THEN RETURN NULL; END IF;
 req:=erp_private.audit_eqcr_required(p_file);
 SELECT q.kind,q.created_at,q.note,s.full_name INTO last FROM erp_private.audit_quality_logs q LEFT JOIN erp_private.staff_members s ON s.staff_id=q.created_by
  WHERE q.audit_file_id=p_file AND q.kind LIKE 'EQCR%' ORDER BY q.created_at DESC,q.log_id DESC LIMIT 1;
 SELECT count(*)::integer INTO elig FROM erp_private.staff_members m WHERE m.category_code='PARTNER' AND m.access_status='Active'
  AND EXISTS(SELECT 1 FROM erp_private.staff_firm_access x WHERE x.staff_id=m.staff_id AND x.firm_id=f.handling_firm_id AND x.deleted_at IS NULL)
  AND cardinality(erp_private.audit_eqcr_conflicts(p_file,m.staff_id))=0;
 mine:=CASE WHEN a.category_code='PARTNER' THEN erp_private.audit_eqcr_conflicts(p_file,a.staff_id) ELSE NULL END;
 waived:=COALESCE(last.kind='EQCR waived',false) AND erp_private.audit_eqcr_waiver_allowed(p_file);
 RETURN jsonb_build_object('required',req,'approved',COALESCE(last.kind='EQCR approved',false) OR waived,'waived',waived,
  'waiver_available',req AND f.file_status='In Review' AND a.category_code='PARTNER' AND NOT waived AND erp_private.audit_eqcr_waiver_allowed(p_file),
  'waiver_blocked',req AND (erp_private.client_sacco_type(f.client_id)<>'NOT_SACCO' OR COALESCE((SELECT is_pie FROM erp_private.clients WHERE client_id=f.client_id),false)),
  'last_kind',last.kind,'last_at',last.created_at,'last_by',last.full_name,'last_note',last.note,
  'eligible_partners',elig,'can_act',a.category_code='PARTNER' AND cardinality(mine)=0 AND f.file_status='In Review','my_conflicts',to_jsonb(mine),'file_status',f.file_status);
END $$;

-- A waiver, like an approval, does not survive the file being returned for changes.
CREATE OR REPLACE FUNCTION erp_private.audit_eqcr_void() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NEW.file_status='Returned' AND OLD.file_status IS DISTINCT FROM 'Returned'
  AND COALESCE((SELECT q.kind FROM erp_private.audit_quality_logs q WHERE q.audit_file_id=NEW.audit_file_id AND q.kind LIKE 'EQCR%' ORDER BY q.created_at DESC,q.log_id DESC LIMIT 1),'') IN('EQCR approved','EQCR waived') THEN
  INSERT INTO erp_private.audit_quality_logs(audit_file_id,kind,note) VALUES(NEW.audit_file_id,'EQCR approval void','The file was returned for changes after the EQCR was given or waived.');
 END IF;
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION erp_private.audit_eqcr_waive(uuid,text),erp_private.audit_eqcr_waiver_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.audit_eqcr_waive(uuid,text),erp_private.audit_eqcr_waiver_allowed(uuid) TO erp_api;

-- 3. PEP status. Unknown is not the same as No: existing profiles keep an empty status until someone records it.
ALTER TABLE erp_private.client_compliance
 ADD COLUMN pep_status text CHECK(pep_status IN('Not a PEP','PEP','Family member or close associate of a PEP')),
 ADD COLUMN pep_screened_on date,
 ADD COLUMN pep_screened_by uuid REFERENCES erp_private.staff_members,
 ADD COLUMN pep_note text;
UPDATE erp_private.client_compliance SET pep_status='PEP' WHERE is_pep AND pep_status IS NULL;

-- A KYC profile cannot be verified by the Manager until a PEP status is recorded.
CREATE OR REPLACE FUNCTION erp_private.kyc_pep_required() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
 IF NEW.verified_by IS NOT NULL AND NEW.verified_by IS DISTINCT FROM OLD.verified_by AND NEW.pep_status IS NULL THEN
  RAISE EXCEPTION 'Record the PEP status before verifying this KYC file' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_kyc_pep_required ON erp_private.client_compliance;
CREATE TRIGGER zz_kyc_pep_required BEFORE UPDATE OF verified_by ON erp_private.client_compliance FOR EACH ROW EXECUTE FUNCTION erp_private.kyc_pep_required();
