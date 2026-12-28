-- Withholding certificates as evidence of sales, for clients who do not sell every day (contractors and professionals). A certificate is entered once: the customer,
-- the income it covers and the tax withheld. The tax withheld goes to the tax credit register and never reduces the sales. Income with no eTIMS invoice can be
-- counted in the typed sales of its month once; the reviewer who confirms those sales accepts it. Nothing here files a return or posts to the ledger.
CREATE TABLE erp_private.sales_certificates(
 certificate_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 tax_kind text NOT NULL CHECK(tax_kind IN('WHT_VAT','WHT_INCOME_TAX')),
 certificate_no text NOT NULL CHECK(length(btrim(certificate_no)) BETWEEN 3 AND 60),certificate_date date NOT NULL,
 customer_pin text NOT NULL CHECK(customer_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),customer_name text NOT NULL CHECK(length(btrim(customer_name)) BETWEEN 2 AND 200),
 document_id uuid REFERENCES erp_private.documents,credit_id uuid NOT NULL UNIQUE REFERENCES erp_private.tax_credit_entries,
 status text NOT NULL DEFAULT 'Active' CHECK(status IN('Active','Void')),void_reason text,voided_by uuid REFERENCES erp_private.staff_members,voided_at timestamptz,
 entered_by uuid NOT NULL REFERENCES erp_private.staff_members,entered_at timestamptz NOT NULL DEFAULT now(),
 CHECK((status='Void')=(voided_by IS NOT NULL AND voided_at IS NOT NULL AND length(btrim(coalesce(void_reason,'')))>=10)));
CREATE UNIQUE INDEX sales_certificate_once ON erp_private.sales_certificates(client_id,tax_kind,lower(btrim(certificate_no))) WHERE status='Active';
CREATE INDEX sales_certificate_project_idx ON erp_private.sales_certificates(project_id);
CREATE INDEX sales_certificate_document_idx ON erp_private.sales_certificates(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX sales_certificate_entered_idx ON erp_private.sales_certificates(entered_by);
CREATE INDEX sales_certificate_voided_idx ON erp_private.sales_certificates(voided_by) WHERE voided_by IS NOT NULL;
CREATE TABLE erp_private.sales_certificate_lines(
 line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),certificate_id uuid NOT NULL REFERENCES erp_private.sales_certificates,
 client_id uuid NOT NULL REFERENCES erp_private.clients,project_id uuid NOT NULL REFERENCES erp_private.projects,
 sale_date date NOT NULL,invoice_no text CHECK(length(btrim(invoice_no)) BETWEEN 1 AND 40),
 net numeric(16,2) NOT NULL CHECK(net>0),vat_category text NOT NULL CHECK(vat_category IN('16%','8%','0%','Exempt')),tax_withheld numeric(16,2) NOT NULL CHECK(tax_withheld>0 AND tax_withheld<=net),
 -- Set when the staff say, with a reason, that this income is in the sales already (for example an eTIMS invoice with another number).
 in_sales_reason text CHECK(length(btrim(in_sales_reason)) BETWEEN 10 AND 1000),in_sales_by uuid REFERENCES erp_private.staff_members,in_sales_at timestamptz,
 entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((in_sales_reason IS NULL)=(in_sales_by IS NULL) AND (in_sales_by IS NULL)=(in_sales_at IS NULL)));
CREATE INDEX sales_certificate_line_parent_idx ON erp_private.sales_certificate_lines(certificate_id);
CREATE INDEX sales_certificate_line_client_idx ON erp_private.sales_certificate_lines(client_id,sale_date);
CREATE INDEX sales_certificate_line_project_idx ON erp_private.sales_certificate_lines(project_id,sale_date);
CREATE INDEX sales_certificate_line_marked_idx ON erp_private.sales_certificate_lines(in_sales_by) WHERE in_sales_by IS NOT NULL;

-- An invoice number compared without spaces, signs, capitals or leading zeros.
CREATE FUNCTION erp_private.sales_invoice_key(p_no text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT ltrim(regexp_replace(lower(coalesce(p_no,'')),'[^a-z0-9]','','g'),'0') $$;

-- What each certificate line is, worked out from the records every time. The first of two certificates for one sale (one for VAT, one for income tax) stands for it.
CREATE FUNCTION erp_private.sales_certificate_facts(p_client uuid) RETURNS TABLE(line_id uuid,project_id uuid,sale_date date,net numeric,certificate_no text,customer_name text,state text,detail text,counted_in uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH l AS MATERIALIZED (SELECT x.*,c.tax_kind,c.certificate_no,c.customer_pin,c.customer_name,erp_private.sales_invoice_key(x.invoice_no) AS k,
   row_number() OVER(PARTITION BY c.tax_kind,c.customer_pin,date_trunc('month',x.sale_date),round(x.net) ORDER BY x.entered_at,x.line_id) AS n
   FROM erp_private.sales_certificate_lines x JOIN erp_private.sales_certificates c USING(certificate_id) WHERE x.client_id=p_client AND c.status='Active'),
 e AS MATERIALIZED (SELECT erp_private.sales_invoice_key(v.invoice_no) AS k,v.invoice_no,v.invoice_date::text AS on_date,v.net FROM erp_private.kra_csv_lines v JOIN erp_private.kra_csv_batches b USING(batch_id)
    WHERE v.client_id=p_client AND b.side='Sales' AND v.document_type='Invoice' AND NOT EXISTS(SELECT 1 FROM erp_private.kra_csv_batches s WHERE s.supersedes_batch_id=b.batch_id) AND EXISTS(SELECT 1 FROM l)
  UNION ALL SELECT erp_private.sales_invoice_key(r.normalized->>'invoice'),r.normalized->>'invoice',coalesce(nullif(r.normalized->>'date',''),b.period_start::text),CASE WHEN r.normalized->>'amount' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (r.normalized->>'amount')::numeric END
    FROM erp_private.projects q JOIN erp_private.workbook_rows r ON r.project_id=q.project_id JOIN erp_private.workbook_batches b USING(batch_id) WHERE q.client_id=p_client AND r.dataset='Sales' AND b.archived_at IS NULL AND NOT r.is_split_parent AND EXISTS(SELECT 1 FROM l))
 SELECT l.line_id,l.project_id,l.sale_date,l.net,l.certificate_no,l.customer_name,
  CASE WHEN l.in_sales_at IS NOT NULL THEN 'Already in sales' WHEN m.invoice_no IS NOT NULL THEN 'On eTIMS' WHEN d.certificate_no IS NOT NULL THEN 'Same sale as another certificate' ELSE 'No eTIMS invoice' END,
  CASE WHEN l.in_sales_at IS NOT NULL THEN l.in_sales_reason WHEN m.invoice_no IS NOT NULL THEN 'eTIMS invoice '||m.invoice_no||' of '||left(m.on_date,10) WHEN d.certificate_no IS NOT NULL THEN 'Certificate '||d.certificate_no||' covers the same sale'
   WHEN s.invoice_no IS NOT NULL THEN 'eTIMS invoice '||s.invoice_no||' of '||left(s.on_date,10)||' has the same amount. Check that it is not this sale.' ELSE '' END,
  (SELECT i.import_id FROM erp_private.period_imports i WHERE i.client_id=p_client AND i.kind='Sales' AND i.status IN('Submitted','Confirmed') AND i.payload->'certificates' @> jsonb_build_array(jsonb_build_object('line_id',l.line_id)) ORDER BY i.status='Confirmed' DESC,i.created_at DESC LIMIT 1)
 FROM l
 LEFT JOIN LATERAL (SELECT e.* FROM e WHERE l.k<>'' AND e.k=l.k AND left(e.on_date,4) BETWEEN (extract(year FROM l.sale_date)-1)::text AND (extract(year FROM l.sale_date)+1)::text ORDER BY e.on_date LIMIT 1) m ON true
 LEFT JOIN LATERAL (SELECT o.certificate_no FROM l o WHERE o.tax_kind<>l.tax_kind AND o.customer_pin=l.customer_pin AND date_trunc('month',o.sale_date)=date_trunc('month',l.sale_date) AND round(o.net)=round(l.net) AND o.n=l.n
   AND (o.k='' OR l.k='' OR o.k=l.k) AND (o.entered_at,o.line_id)<(l.entered_at,l.line_id) LIMIT 1) d ON true
 LEFT JOIN LATERAL (SELECT e.* FROM e WHERE abs(e.net-l.net)<=1 AND left(e.on_date,7)=to_char(l.sale_date,'YYYY-MM') ORDER BY e.on_date LIMIT 1) s ON true
$$;
CREATE FUNCTION erp_private.sales_certificate_states(p_project uuid) RETURNS TABLE(line_id uuid,state text,detail text,counted_in uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT f.line_id,f.state,f.detail,f.counted_in FROM erp_private.projects p CROSS JOIN LATERAL erp_private.sales_certificate_facts(p.client_id) f WHERE p.project_id=p_project AND erp_private.project_allowed(p_project)
$$;

CREATE FUNCTION erp_private.sales_certificate_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); k erp_private.tax_credit_entries;
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff enter the certificates.' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  NEW.entered_by:=a.staff_id;NEW.entered_at:=now();NEW.status:='Active';NEW.void_reason:=NULL;NEW.voided_by:=NULL;NEW.voided_at:=NULL;
  SELECT * INTO k FROM erp_private.tax_credit_entries WHERE credit_id=NEW.credit_id;
  IF k.credit_id IS NULL OR k.client_id<>NEW.client_id OR k.project_id<>NEW.project_id OR k.credit_type<>NEW.tax_kind OR k.status='REJECTED' OR NEW.client_id IS DISTINCT FROM (SELECT client_id FROM erp_private.projects WHERE project_id=NEW.project_id AND deleted_at IS NULL) THEN
   RAISE EXCEPTION 'The certificate and its tax credit must belong to the same client.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='Void' OR NEW.status<>'Void' OR (NEW.certificate_id,NEW.client_id,NEW.project_id,NEW.tax_kind,NEW.certificate_no,NEW.certificate_date,NEW.customer_pin,NEW.customer_name,NEW.document_id,NEW.credit_id,NEW.entered_by,NEW.entered_at)
   IS DISTINCT FROM (OLD.certificate_id,OLD.client_id,OLD.project_id,OLD.tax_kind,OLD.certificate_no,OLD.certificate_date,OLD.customer_pin,OLD.customer_name,OLD.document_id,OLD.credit_id,OLD.entered_by,OLD.entered_at) THEN
  RAISE EXCEPTION 'A certificate is not edited. Cancel it with a reason and enter it again.' USING ERRCODE='23514'; END IF;
 IF a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'A Manager or Partner cancels a certificate.' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.sales_certificate_facts(OLD.client_id) f JOIN erp_private.sales_certificate_lines l USING(line_id) WHERE l.certificate_id=OLD.certificate_id AND f.counted_in IS NOT NULL) THEN
  RAISE EXCEPTION 'This certificate is counted in the sales. Key in the sales without it first, then cancel it.' USING ERRCODE='23514'; END IF;
 IF (SELECT status FROM erp_private.tax_credit_entries WHERE credit_id=OLD.credit_id)<>'REJECTED' THEN RAISE EXCEPTION 'Reject the tax credit of this certificate first.' USING ERRCODE='23514'; END IF;
 NEW.voided_by:=a.staff_id;NEW.voided_at:=now();RETURN NEW;
END $$;
CREATE TRIGGER certificate_guard BEFORE INSERT OR UPDATE ON erp_private.sales_certificates FOR EACH ROW EXECUTE FUNCTION erp_private.sales_certificate_guard();
CREATE FUNCTION erp_private.sales_certificate_line_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); c erp_private.sales_certificates;
BEGIN
 IF a.staff_id IS NULL OR a.category_code NOT IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') THEN RAISE EXCEPTION 'Accounting staff enter the certificates.' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.sales_certificates WHERE certificate_id=NEW.certificate_id;
 IF TG_OP='INSERT' THEN
  NEW.entered_at:=clock_timestamp();NEW.in_sales_reason:=NULL;NEW.in_sales_by:=NULL;NEW.in_sales_at:=NULL;
  IF c.status<>'Active' OR (c.client_id,c.project_id) IS DISTINCT FROM (NEW.client_id,NEW.project_id) THEN RAISE EXCEPTION 'This line belongs to another certificate.' USING ERRCODE='23514'; END IF;
  IF NEW.sale_date>c.certificate_date THEN RAISE EXCEPTION 'The sale cannot be dated after its certificate.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.in_sales_at IS NOT NULL OR NEW.in_sales_reason IS NULL OR c.status<>'Active' OR (NEW.line_id,NEW.certificate_id,NEW.client_id,NEW.project_id,NEW.sale_date,NEW.invoice_no,NEW.net,NEW.vat_category,NEW.tax_withheld,NEW.entered_at)
   IS DISTINCT FROM (OLD.line_id,OLD.certificate_id,OLD.client_id,OLD.project_id,OLD.sale_date,OLD.invoice_no,OLD.net,OLD.vat_category,OLD.tax_withheld,OLD.entered_at) THEN
  RAISE EXCEPTION 'A certificate is not edited. Cancel it with a reason and enter it again.' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM erp_private.sales_certificate_facts(OLD.client_id) f WHERE f.line_id=OLD.line_id AND f.counted_in IS NOT NULL) THEN
  RAISE EXCEPTION 'This certificate is counted in the sales. Key in the sales without it first.' USING ERRCODE='23514'; END IF;
 NEW.in_sales_by:=a.staff_id;NEW.in_sales_at:=now();RETURN NEW;
END $$;
CREATE TRIGGER certificate_line_guard BEFORE INSERT OR UPDATE ON erp_private.sales_certificate_lines FOR EACH ROW EXECUTE FUNCTION erp_private.sales_certificate_line_guard();

DO $$ DECLARE t text; k text; BEGIN
 FOR t,k IN VALUES('sales_certificates','certificate_id'),('sales_certificate_lines','line_id') LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);EXECUTE format('GRANT SELECT,INSERT,UPDATE ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
  EXECUTE format('CREATE TRIGGER change_audit AFTER INSERT OR UPDATE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.log_change(%L)',t,k);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.project_allowed(project_id))',t||'_read',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.project_allowed(project_id))',t||'_add',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR UPDATE TO erp_api USING(erp_private.project_allowed(project_id)) WITH CHECK(erp_private.project_allowed(project_id))',t||'_change',t);
 END LOOP;
END $$;

-- The exceptions of a month say which certificates have no eTIMS invoice and which were counted while an invoice is on eTIMS. Both are for review: they hold nothing.
DO $do$ DECLARE d text; n text; BEGIN
 SELECT pg_get_functiondef('erp_private.work_reviews_now(uuid,date,date)'::regprocedure) INTO d;
 n:=replace(d,' UNION ALL SELECT k.kind,''risk:''',' UNION ALL SELECT CASE WHEN f.state=''No eTIMS invoice'' THEN ''Certificate without an eTIMS invoice'' ELSE ''Sale counted twice'' END,''certificate:''||f.line_id,''Review'',f.sale_date,f.net,
  CASE WHEN f.state<>''No eTIMS invoice'' THEN ''Certificate ''||f.certificate_no||'' of ''||f.customer_name||'' is counted in the typed sales, but: ''||f.detail||''. Key in the sales without it.''
   WHEN f.counted_in IS NULL THEN ''Certificate ''||f.certificate_no||'' of ''||f.customer_name||'' has no eTIMS invoice and is not in the sales yet.'' ELSE ''Certificate ''||f.certificate_no||'' of ''||f.customer_name||'' is counted in the sales. The client still has to raise the eTIMS invoice.'' END
  FROM erp_private.projects q CROSS JOIN LATERAL erp_private.sales_certificate_facts(q.client_id) f WHERE q.project_id=p_project AND f.project_id=p_project AND f.sale_date BETWEEN p_from AND p_to AND (f.state=''No eTIMS invoice'' OR f.state<>''Already in sales'' AND f.counted_in IS NOT NULL)
 UNION ALL SELECT k.kind,''risk:''');
 IF n=d THEN RAISE EXCEPTION 'work_reviews_now: the high-risk part was not found'; END IF;
 EXECUTE n;
END $do$;

REVOKE ALL ON FUNCTION erp_private.sales_invoice_key(text),erp_private.sales_certificate_facts(uuid),erp_private.sales_certificate_states(uuid),erp_private.sales_certificate_guard(),erp_private.sales_certificate_line_guard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.sales_certificate_states(uuid) TO erp_api;
