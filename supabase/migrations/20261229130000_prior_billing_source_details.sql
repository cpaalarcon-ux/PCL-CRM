-- Preserve previous-system invoice wording, order references and allocation evidence.
-- These details do not change balances, issue documents or create transactions.
ALTER TABLE erp_private.prior_billing_documents ADD COLUMN source_detail jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK (jsonb_typeof(source_detail)='object');

CREATE OR REPLACE FUNCTION erp_private.prior_billing_decide(p_batch_ref text,p_decision text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE a record;b record;note text:=btrim(COALESCE(p_note,''));n integer;
BEGIN
 a:=erp_private.actor();
 IF a.category_code<>'PARTNER' THEN RAISE EXCEPTION 'Only a Partner can approve or discard a previous-system billing file' USING ERRCODE='42501'; END IF;
 IF p_decision NOT IN('Approve','Discard') THEN RAISE EXCEPTION 'Choose Approve or Discard' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM erp_private.prior_billing_batches WHERE batch_ref=p_batch_ref FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'That file is not on record' USING ERRCODE='22023'; END IF;
 IF b.status<>'Staged' THEN RAISE EXCEPTION 'This file is already %',lower(b.status) USING ERRCODE='23514'; END IF;
 IF p_decision='Discard' THEN
  IF length(note)<10 THEN RAISE EXCEPTION 'Give the reason for discarding in at least 10 characters' USING ERRCODE='22023'; END IF;
  UPDATE erp_private.prior_billing_batches SET status='Discarded',decided_by=a.staff_id,decided_at=now(),decision_note=note WHERE batch_id=b.batch_id AND b.staged_by<>a.staff_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'A different Partner discards a file you staged' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('ok',true,'batch_ref',b.batch_ref,'status','Discarded');
 END IF;
 IF b.staged_by=a.staff_id THEN RAISE EXCEPTION 'A different Partner approves a file you staged' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.prior_billing_documents(batch_id,source,kind,reference,client_id,firm_id,doc_date,due_date,net_amount,vat_amount,total_amount,amount_due,prior_status,reverses_reference,method,source_detail)
  SELECT b.batch_id,b.source,r->>'kind',r->>'reference',(r->>'client_id')::uuid,NULLIF(r->>'firm_id','')::uuid,(r->>'doc_date')::date,NULLIF(r->>'due_date','')::date,
   NULLIF(r->>'net_amount','')::numeric,NULLIF(r->>'vat_amount','')::numeric,(r->>'total_amount')::numeric,COALESCE(NULLIF(r->>'amount_due','')::numeric,0),r->>'prior_status',NULLIF(r->>'reverses_reference',''),NULLIF(r->>'method',''),COALESCE(r->'source_detail','{}'::jsonb)
  FROM jsonb_array_elements(b.rows) r;
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE erp_private.prior_billing_batches SET status='Loaded',decided_by=a.staff_id,decided_at=now(),decision_note=NULLIF(note,'') WHERE batch_id=b.batch_id;
 RETURN jsonb_build_object('ok',true,'batch_ref',b.batch_ref,'status','Loaded','documents',n);
END $$;
REVOKE EXECUTE ON FUNCTION erp_private.prior_billing_decide(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION erp_private.prior_billing_decide(text,text,text) TO erp_api;
