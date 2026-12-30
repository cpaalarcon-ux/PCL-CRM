-- One exception register across clients (document "Intelligent Imports, Reconciliation and Approvals", 31 Dec 2026, section 4.2).
-- 1. Each exception carries the step it has reached, beside its status. The status still follows the records only: a step never closes an exception, and changes no client record, approval or posting.
-- 2. Exceptions of months that are not opened yet have no number. They are counted from the records, so the list never looks complete when it is not.
ALTER TABLE erp_private.work_exceptions
 ADD COLUMN step text NOT NULL DEFAULT 'New' CONSTRAINT work_exceptions_step_check CHECK(step IN('New','Assigned','Evidence requested','Correction proposed','Reviewed','Rejected','Deferred')),
 ADD COLUMN step_note text,ADD COLUMN step_by uuid REFERENCES erp_private.staff_members,ADD COLUMN step_at timestamptz,
 ADD CONSTRAINT work_exceptions_step_whole CHECK((step_by IS NULL)=(step_at IS NULL));
CREATE INDEX work_exceptions_step_by_idx ON erp_private.work_exceptions(step_by) WHERE step_by IS NOT NULL;
CREATE INDEX work_exceptions_open_idx ON erp_private.work_exceptions(on_date,exception_no) WHERE status='Open';
ALTER TABLE erp_private.work_exception_events DROP CONSTRAINT work_exception_events_event_check;
ALTER TABLE erp_private.work_exception_events ADD CONSTRAINT work_exception_events_event_check CHECK(event IN('Opened','Carried','Owner','Closed','Reopened','Step')),ADD COLUMN step text;

-- An item that comes back starts again. A new owner makes a new item an assigned one.
CREATE FUNCTION erp_private.work_exception_step_follows() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.status='Closed' AND NEW.status='Open' THEN NEW.step:='New';NEW.step_note:=NULL;NEW.step_by:=NULL;NEW.step_at:=NULL;
 ELSIF NEW.owner_id IS DISTINCT FROM OLD.owner_id AND NEW.step='New' THEN NEW.step:='Assigned'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER step_follows BEFORE UPDATE OF status,owner_id ON erp_private.work_exceptions FOR EACH ROW EXECUTE FUNCTION erp_private.work_exception_step_follows();

CREATE FUNCTION erp_private.work_exception_step(p_exception uuid,p_step text,p_note text,p_from text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members:=erp_private.actor(); x erp_private.work_exceptions; lead boolean; alone boolean; note text:=NULLIF(btrim(coalesce(p_note,'')),'');
BEGIN
 SELECT * INTO x FROM erp_private.work_exceptions WHERE exception_id=p_exception FOR UPDATE;
 IF a.staff_id IS NULL OR x.exception_id IS NULL OR NOT erp_private.project_allowed(x.project_id) THEN RAISE EXCEPTION 'This exception is unavailable to your account.' USING ERRCODE='42501'; END IF;
 lead:=a.category_code IN('SUPERVISOR','MANAGER','PARTNER');
 IF NOT lead AND x.owner_id<>a.staff_id THEN RAISE EXCEPTION 'The owner of the exception, a Supervisor, a Manager or a Partner records its step.' USING ERRCODE='42501'; END IF;
 IF x.status<>'Open' THEN RAISE EXCEPTION 'This exception is already closed.' USING ERRCODE='23514'; END IF;
 IF x.step IS DISTINCT FROM p_from THEN RAISE EXCEPTION 'Somebody else changed this exception. Load the list again.' USING ERRCODE='40001'; END IF;
 IF p_step IS NULL OR p_step NOT IN('Assigned','Evidence requested','Correction proposed','Reviewed','Rejected','Deferred') THEN RAISE EXCEPTION 'Choose a step.' USING ERRCODE='23514'; END IF;
 IF length(coalesce(note,''))<10 AND p_step<>'Assigned' THEN RAISE EXCEPTION 'Write what was asked, proposed or decided (at least 10 characters).' USING ERRCODE='23514'; END IF;
 IF p_step IN('Reviewed','Rejected','Deferred') AND NOT lead THEN RAISE EXCEPTION 'A Supervisor, Manager or Partner reviews, rejects or defers.' USING ERRCODE='42501'; END IF;
 IF p_step IN('Reviewed','Rejected') THEN
  IF x.step<>'Correction proposed' THEN RAISE EXCEPTION 'A correction is proposed first.' USING ERRCODE='23514'; END IF;
  alone:=erp_private.month_alone(a.staff_id,(SELECT p.handling_firm_id FROM erp_private.projects p WHERE p.project_id=x.project_id));
  IF x.step_by=a.staff_id AND NOT alone THEN RAISE EXCEPTION 'A person other than the one who proposed the correction reviews it.' USING ERRCODE='42501'; END IF;
 END IF;
 UPDATE erp_private.work_exceptions SET step=p_step,step_note=left(note,1000),step_by=a.staff_id,step_at=now() WHERE exception_id=p_exception;
 INSERT INTO erp_private.work_exception_events(exception_id,event,step,note,actor_id) VALUES(p_exception,'Step',p_step,left(note,1000),a.staff_id);
END $$;

-- The same rules as the numbered exceptions, for the months of a year in which monthly work is not open.
CREATE FUNCTION erp_private.work_exceptions_unopened(p_year integer) RETURNS TABLE(project_id uuid,month date,kind text,lines integer,amount numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH mine AS MATERIALIZED (SELECT p.project_id FROM erp_private.projects p WHERE p.deleted_at IS NULL AND p.status<>'Archived' AND (erp_private.actor()).staff_id IS NOT NULL AND erp_private.project_allowed(p.project_id)
   AND EXISTS(SELECT 1 FROM erp_private.workbook_batches b WHERE b.project_id=p.project_id AND b.archived_at IS NULL AND b.period_start<=make_date(p_year,12,31) AND b.period_end>=make_date(p_year,1,1)))
 SELECT m.project_id,date_trunc('month',x.on_date)::date,x.kind,count(*)::int,round(sum(x.amount),2)
 FROM mine m CROSS JOIN LATERAL erp_private.work_exceptions_now(m.project_id,make_date(p_year,1,1),make_date(p_year,12,31)) x
 WHERE NOT EXISTS(SELECT 1 FROM erp_private.month_work_meta k JOIN erp_private.project_work_periods w USING(work_period_id) WHERE w.project_id=m.project_id AND k.month_start=date_trunc('month',x.on_date)::date)
 GROUP BY 1,2,3
$$;
-- The name staff see for a colleague in these lists: first name and staff number, for signed-in staff only. A list never shows a person as "Nexus" or blank because the reader may not open that person's record.
CREATE FUNCTION erp_private.colleague_label(p_staff uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT concat_ws(' · ',split_part(btrim(s.full_name),' ',1),nullif(upper(btrim(s.login_id)),'')) FROM erp_private.staff_members s WHERE s.staff_id=p_staff AND (erp_private.actor()).staff_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION erp_private.colleague_label(uuid),erp_private.work_exception_step_follows(),erp_private.work_exception_step(uuid,text,text,text),erp_private.work_exceptions_unopened(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.colleague_label(uuid),erp_private.work_exception_step(uuid,text,text,text),erp_private.work_exceptions_unopened(integer) TO erp_api;
