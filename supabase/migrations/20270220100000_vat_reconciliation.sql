-- Post-filing VAT reconciliation, part 1 (person's request, 27 Dec 2026). The KRA files are already kept, version by version, in kra_csv_batches and kra_csv_lines.
-- This adds what was missing: the return as it was filed (its files, invoice lines, lump sums and acknowledgment number), confirmed by a second person and then never changed,
-- and the claim time limit as a dated tax rule that a Partner or Tax Lead approves. Nothing here files a return, posts a journal or changes a register.
CREATE TABLE erp_private.vat_filed_returns(
 return_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 period_month date NOT NULL CHECK(date_trunc('month',period_month)::date=period_month),amendment_no integer NOT NULL DEFAULT 0 CHECK(amendment_no BETWEEN 0 AND 50),
 filed_on date NOT NULL,itax_reference text NOT NULL CHECK(length(btrim(itax_reference)) BETWEEN 3 AND 100),
 output_vat numeric(16,2) NOT NULL,input_vat numeric(16,2) NOT NULL,claim_percentage numeric(6,3) NOT NULL DEFAULT 100 CHECK(claim_percentage BETWEEN 0 AND 100),
 sections jsonb NOT NULL CHECK(jsonb_typeof(sections)='object'),note text,
 status text NOT NULL DEFAULT 'Recorded' CHECK(status IN('Recorded','Confirmed','Rejected','Withdrawn')),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members,prepared_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES erp_private.staff_members,decided_at timestamptz,decision_note text,sole_practitioner boolean NOT NULL DEFAULT false,
 withdrawn_by uuid REFERENCES erp_private.staff_members,withdrawn_at timestamptz,withdrawn_reason text,
 CHECK((status='Recorded')=(decided_by IS NULL)),CHECK((decided_by IS NULL)=(decided_at IS NULL)),
 CHECK(decided_by IS NULL OR decided_by<>prepared_by OR (sole_practitioner AND length(btrim(coalesce(decision_note,'')))>=10)),
 CHECK(status<>'Rejected' OR length(btrim(coalesce(decision_note,'')))>=10),
 CHECK((status='Withdrawn')=(withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL AND length(btrim(coalesce(withdrawn_reason,'')))>=10)));
CREATE UNIQUE INDEX vat_filed_returns_one ON erp_private.vat_filed_returns(client_id,period_month,amendment_no) WHERE status IN('Recorded','Confirmed');
CREATE INDEX vat_filed_returns_project_idx ON erp_private.vat_filed_returns(project_id);
CREATE INDEX vat_filed_returns_prepared_idx ON erp_private.vat_filed_returns(prepared_by);
CREATE INDEX vat_filed_returns_decided_idx ON erp_private.vat_filed_returns(decided_by) WHERE decided_by IS NOT NULL;
CREATE INDEX vat_filed_returns_withdrawn_idx ON erp_private.vat_filed_returns(withdrawn_by) WHERE withdrawn_by IS NOT NULL;
CREATE TABLE erp_private.vat_filed_files(
 return_id uuid NOT NULL REFERENCES erp_private.vat_filed_returns,client_id uuid NOT NULL REFERENCES erp_private.clients,
 section text NOT NULL CHECK(section IN('B','C','D1','E','F','G','H','I')),file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 200),
 content_text text NOT NULL CHECK(length(content_text) BETWEEN 1 AND 4000000),content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),PRIMARY KEY(return_id,section));
CREATE INDEX vat_filed_files_client_idx ON erp_private.vat_filed_files(client_id);
CREATE TABLE erp_private.vat_filed_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),return_id uuid NOT NULL REFERENCES erp_private.vat_filed_returns,client_id uuid NOT NULL REFERENCES erp_private.clients,
 section text NOT NULL,line_no integer NOT NULL,invoice_no text NOT NULL CHECK(length(invoice_no) BETWEEN 1 AND 100),original_invoice text,invoice_date date,party_pin text,party_name text,
 net numeric(16,2) NOT NULL,vat numeric(16,2) NOT NULL,vat_category text NOT NULL CHECK(vat_category IN('16%','8%','0%','Exempt')),document_type text NOT NULL CHECK(document_type IN('Invoice','Credit note')),
 UNIQUE(return_id,section,line_no),FOREIGN KEY(return_id,section) REFERENCES erp_private.vat_filed_files);
CREATE INDEX vat_filed_lines_client_idx ON erp_private.vat_filed_lines(client_id,invoice_no);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['vat_filed_returns','vat_filed_files','vat_filed_lines'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.client_allowed(client_id) AND (erp_private.actor()).category_code NOT IN(''INTERN'',''ADMIN''))',t||'_read',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 END LOOP;
END $$;
CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.vat_filed_returns FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('return_id');
-- A filed return is history. Only the decision on it can be added, once, in order.
CREATE FUNCTION erp_private.vat_filed_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE free text[]:=ARRAY['status','decided_by','decided_at','decision_note','sole_practitioner','withdrawn_by','withdrawn_at','withdrawn_reason'];
BEGIN
 IF TG_TABLE_NAME<>'vat_filed_returns' THEN RAISE EXCEPTION 'A filed return is never edited.' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-free) IS DISTINCT FROM (to_jsonb(OLD)-free) THEN RAISE EXCEPTION 'A filed return is never edited.' USING ERRCODE='23514'; END IF;
 IF NOT ((OLD.status='Recorded' AND NEW.status IN('Confirmed','Rejected')) OR (OLD.status='Confirmed' AND NEW.status='Withdrawn'
   AND (NEW.decided_by,NEW.decided_at,NEW.decision_note,NEW.sole_practitioner) IS NOT DISTINCT FROM (OLD.decided_by,OLD.decided_at,OLD.decision_note,OLD.sole_practitioner))) THEN RAISE EXCEPTION 'This return was already decided.' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER vat_filed_guard BEFORE UPDATE ON erp_private.vat_filed_returns FOR EACH ROW EXECUTE FUNCTION erp_private.vat_filed_guard();
CREATE TRIGGER vat_filed_guard BEFORE UPDATE ON erp_private.vat_filed_files FOR EACH ROW EXECUTE FUNCTION erp_private.vat_filed_guard();
CREATE TRIGGER vat_filed_guard BEFORE UPDATE ON erp_private.vat_filed_lines FOR EACH ROW EXECUTE FUNCTION erp_private.vat_filed_guard();

CREATE FUNCTION erp_private.vat_return_record(p_project uuid,p_return jsonb,p_files jsonb,p_lines jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me erp_private.staff_members:=erp_private.actor(); pr erp_private.projects; m date:=(p_return->>'period_month')::date; f date:=(p_return->>'filed_on')::date; n int:=(p_return->>'amendment_no')::int; r uuid;
BEGIN
 SELECT * INTO pr FROM erp_private.projects WHERE project_id=p_project AND deleted_at IS NULL AND status<>'Archived';
 IF me.staff_id IS NULL OR me.category_code IN('INTERN','ADMIN') OR pr.project_id IS NULL OR NOT erp_private.project_allowed(p_project) THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(pr.client_id||':vat-return:'||m,0));
 IF f>(now() AT TIME ZONE 'Africa/Nairobi')::date OR f<=(m+interval '1 month')::date-1 THEN RAISE EXCEPTION 'The filing date must be after the month ended and not in the future.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.vat_filed_returns x WHERE x.client_id=pr.client_id AND x.period_month=m AND x.amendment_no=n AND x.status IN('Recorded','Confirmed')) THEN RAISE EXCEPTION 'This return is already on record. Record an amended return under its own number, or have the earlier record rejected or withdrawn first.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.vat_filed_returns x WHERE x.client_id=pr.client_id AND x.period_month=m AND x.status IN('Recorded','Confirmed') AND ((x.amendment_no<n AND x.filed_on>f) OR (x.amendment_no>n AND x.filed_on<f))) THEN RAISE EXCEPTION 'Amended returns must follow each other by filing date.' USING ERRCODE='23514'; END IF;
 INSERT INTO erp_private.vat_filed_returns(client_id,project_id,period_month,amendment_no,filed_on,itax_reference,output_vat,input_vat,claim_percentage,sections,note,prepared_by)
  VALUES(pr.client_id,p_project,m,n,f,btrim(p_return->>'itax_reference'),(p_return->>'output_vat')::numeric,(p_return->>'input_vat')::numeric,(p_return->>'claim_percentage')::numeric,p_return->'sections',nullif(btrim(coalesce(p_return->>'note','')),''),me.staff_id) RETURNING return_id INTO r;
 INSERT INTO erp_private.vat_filed_files(return_id,client_id,section,file_name,content_text,content_sha256)
  SELECT r,pr.client_id,x.section,x.file_name,x.content_text,encode(sha256(convert_to(x.content_text,'UTF8')),'hex') FROM jsonb_to_recordset(p_files) x(section text,file_name text,content_text text);
 INSERT INTO erp_private.vat_filed_lines(return_id,client_id,section,line_no,invoice_no,original_invoice,invoice_date,party_pin,party_name,net,vat,vat_category,document_type)
  SELECT r,pr.client_id,x.section,x.line_no,x.invoice_no,x.original_invoice,x.invoice_date,x.party_pin,x.party_name,x.net,x.vat,x.vat_category,x.document_type
  FROM jsonb_to_recordset(p_lines) x(section text,line_no int,invoice_no text,original_invoice text,invoice_date date,party_pin text,party_name text,net numeric,vat numeric,vat_category text,document_type text);
 RETURN r;
END $$;
CREATE FUNCTION erp_private.vat_return_decide(p_return uuid,p_decision text,p_note text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r erp_private.vat_filed_returns; me erp_private.staff_members:=erp_private.actor(); alone boolean:=false; why text:=nullif(btrim(coalesce(p_note,'')),'');
BEGIN
 IF me.staff_id IS NULL OR me.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR') THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner decides on a recorded return.' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM erp_private.vat_filed_returns WHERE return_id=p_return FOR UPDATE;
 IF r.return_id IS NULL OR NOT erp_private.client_allowed(r.client_id) THEN RAISE EXCEPTION 'This return is unavailable to your account.' USING ERRCODE='42501'; END IF;
 IF p_decision='Withdrawn' THEN
  IF me.category_code='SUPERVISOR' THEN RAISE EXCEPTION 'A Manager or Partner withdraws a confirmed return.' USING ERRCODE='42501'; END IF;
  IF r.status<>'Confirmed' THEN RAISE EXCEPTION 'Only a confirmed return can be withdrawn.' USING ERRCODE='23514'; END IF;
  IF length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
  UPDATE erp_private.vat_filed_returns SET status='Withdrawn',withdrawn_by=me.staff_id,withdrawn_at=now(),withdrawn_reason=why WHERE return_id=p_return;RETURN 'Withdrawn';
 END IF;
 IF p_decision NOT IN('Confirmed','Rejected') THEN RAISE EXCEPTION 'Choose confirm or reject.' USING ERRCODE='23514'; END IF;
 IF r.status<>'Recorded' THEN RAISE EXCEPTION 'This return was already decided.' USING ERRCODE='23514'; END IF;
 IF me.staff_id=r.prepared_by THEN
  alone:=erp_private.month_alone(me.staff_id,(SELECT handling_firm_id FROM erp_private.projects WHERE project_id=r.project_id));
  IF NOT alone AND p_decision='Confirmed' THEN RAISE EXCEPTION 'A different Supervisor, Manager or Partner confirms this return.' USING ERRCODE='42501'; END IF;
  IF NOT alone THEN RAISE EXCEPTION 'A different Supervisor, Manager or Partner decides on this return.' USING ERRCODE='42501'; END IF;
 END IF;
 IF (alone OR p_decision='Rejected') AND length(coalesce(why,''))<10 THEN RAISE EXCEPTION 'Give the reason (at least 10 characters).' USING ERRCODE='23514'; END IF;
 UPDATE erp_private.vat_filed_returns SET status=p_decision,decided_by=me.staff_id,decided_at=now(),decision_note=why,sole_practitioner=alone WHERE return_id=p_return;
 RETURN p_decision;
END $$;
-- VAT returns filed through Nexus, for any engagement of the client: a claim made in an engagement the reader cannot open must still stop a second claim. Lines only, no names of staff or engagements.
CREATE FUNCTION erp_private.vat_nexus_returns(p_client uuid,p_lines boolean) RETURNS TABLE(period_month date,amendment_no integer,filed_on date,itax_reference text,sales jsonb,purchases jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c.starts_on,c.amendment_no::int,f.filed_on,f.itax_reference,
  CASE WHEN p_lines THEN coalesce((SELECT jsonb_agg(jsonb_build_object('category',coalesce(x->'normalized'->>'vat_category',CASE WHEN x->'applied_rate'->'parameters'->>'treatment'='Exempt' THEN 'Exempt' WHEN x->'applied_rate'->'parameters'->>'rate' IS NOT NULL THEN (x->'applied_rate'->'parameters'->>'rate')||'%' END),'net',x->'normalized'->'amount','vat',x->'normalized'->'vat'))
   FROM jsonb_array_elements(c.review_snapshot->'rows') x WHERE x->>'dataset'='Sales' AND x->>'decision'='Confirmed'),'[]') END,
  CASE WHEN p_lines THEN coalesce((SELECT jsonb_agg(jsonb_build_object('category',coalesce(nullif(x->'normalized'->>'vat_category','Unconfirmed'),(x->'applied_rate'->'parameters'->>'rate')||'%'),'invoice',x->'normalized'->>'invoice','pin',x->'normalized'->>'party_pin','party',x->'normalized'->>'party','date',x->'normalized'->>'date','net',x->'normalized'->'amount','vat',x->'normalized'->'vat','claimed',x->'claimed_vat'))
   FROM jsonb_array_elements(c.review_snapshot->'rows') x WHERE x->>'dataset' IN('Purchases','Expenditure') AND x->>'decision'='Eligible'),'[]') END
 FROM erp_private.tax_cases c JOIN erp_private.projects p USING(project_id) JOIN erp_private.tax_filings f USING(case_id)
 WHERE p.client_id=p_client AND c.kind='VAT' AND c.status='Filed' AND c.deleted_at IS NULL AND c.starts_on=date_trunc('month',c.starts_on)::date AND c.ends_on=(c.starts_on+interval '1 month')::date-1
  AND erp_private.client_allowed(p_client) AND (erp_private.actor()).category_code NOT IN('INTERN','ADMIN')
$$;
-- Whether the client has open engagements this person cannot see, so that a register comparison can say it may be incomplete. It names nothing.
CREATE FUNCTION erp_private.vat_recon_partial(p_client uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT erp_private.client_allowed(p_client) AND EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.client_id=p_client AND p.deleted_at IS NULL AND p.status<>'Archived' AND NOT erp_private.project_allowed(p.project_id))
$$;
CREATE FUNCTION erp_private.vat_recon_exported(p_client uuid,p_details jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT erp_private.client_allowed(p_client) OR (erp_private.actor()).category_code IN('INTERN','ADMIN') THEN RAISE EXCEPTION 'This client is unavailable to your account.' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
  VALUES(erp_private.request_actor_id(),current_user,'vat_filed_returns','VAT_RECON_EXPORTED',p_client::text,p_details||jsonb_build_object('actor_id',(erp_private.actor()).staff_id));
END $$;
REVOKE ALL ON FUNCTION erp_private.vat_filed_guard(),erp_private.vat_return_record(uuid,jsonb,jsonb,jsonb),erp_private.vat_return_decide(uuid,text,text),erp_private.vat_nexus_returns(uuid,boolean),erp_private.vat_recon_partial(uuid),erp_private.vat_recon_exported(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.vat_return_record(uuid,jsonb,jsonb,jsonb),erp_private.vat_return_decide(uuid,text,text),erp_private.vat_nexus_returns(uuid,boolean),erp_private.vat_recon_partial(uuid),erp_private.vat_recon_exported(uuid,jsonb) TO erp_api;

-- The time limit for claiming input VAT, as a dated rule. It is a draft: no claim is proposed until the legal confirmation and the approval are recorded under Accounting & Tax Rules.
ALTER TABLE erp_private.tax_rates DROP CONSTRAINT tax_rates_tax_type_check;
ALTER TABLE erp_private.tax_rates ADD CONSTRAINT tax_rates_tax_type_check CHECK(tax_type IN ('VAT','PAYE','Corporation tax','Individual income tax','Withholding tax','Levy','Turnover tax','Rental income tax','Capital gains tax','NSSF','Relief / deduction','Interest benchmark','Significant economic presence tax','Registration threshold','Excise duty','Claim time limit'));
INSERT INTO erp_private.tax_rates(rate_key,tax_type,label,effective_from,effective_to,parameters,source_url,source_note,legal_citation,status,legal_review_status,legal_review_note)
SELECT 'KE_VAT_INPUT_LIMIT','Claim time limit','Time limit for claiming input VAT',DATE '2026-01-01',DATE '2027-06-30','{"limit_months":6,"checkpoint_months":6}'::jsonb,
 'https://www.kra.go.ke/images/publications/Value-Added-Tax-Act-2026.pdf','Value Added Tax Act, section 17(2): input tax is claimed within six months after the end of the tax period in which the supply or importation occurred. The second figure is the KRA guidance of July 2024 on the pre-filled VAT return, which counts six months from the invoice date. Applies by invoice date.',
 'Value Added Tax Act (Cap. 476), section 17(2)','Draft','Pending','Confirm the six-month limit against section 17(2) as amended, and how iTax applies it to an invoice older than six months from its date but still inside the limit in the Act.'
WHERE NOT EXISTS(SELECT 1 FROM erp_private.tax_rates WHERE rate_key='KE_VAT_INPUT_LIMIT');
