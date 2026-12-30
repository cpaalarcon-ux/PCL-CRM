-- Client payroll and P9 cards (30 Dec 2026).
-- 1. Value of quarters (P9 column C, P10 housing benefit) is held apart from the other taxable benefits it is part of.
-- 2. P9 cards of a year are prepared as one set, checked by a different Manager or Partner, and kept for five years with every version.
-- 3. Each download is recorded with the person it was made for.
ALTER TABLE erp_private.client_payroll_pay ADD COLUMN quarters numeric(14,2) NOT NULL DEFAULT 0,ADD COLUMN quarters_type text;
ALTER TABLE erp_private.client_payroll_pay ADD CONSTRAINT client_payroll_pay_quarters_check CHECK(quarters>=0 AND quarters<=taxable_benefits),
 ADD CONSTRAINT client_payroll_pay_quarters_type_check CHECK((quarters=0 AND quarters_type IS NULL) OR (quarters>0 AND quarters_type IS NOT NULL AND quarters_type IN('Employer''s Owned House','Employer''s Rented House','Agriculture Farm','House to Non full time service Director')));

CREATE TABLE erp_private.p9_sets(
 set_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 project_id uuid NOT NULL REFERENCES erp_private.projects ON DELETE RESTRICT,
 tax_year integer NOT NULL CHECK(tax_year BETWEEN 2015 AND 2100),
 version integer CHECK(version>0),
 status text NOT NULL DEFAULT 'In review' CHECK(status IN('In review','Returned','Released','Superseded')),
 layout text NOT NULL CHECK(char_length(layout) BETWEEN 3 AND 40),
 change_reason text CHECK(change_reason IS NULL OR char_length(btrim(change_reason)) BETWEEN 10 AND 500),
 sources jsonb NOT NULL CHECK(jsonb_typeof(sources)='array'),
 empty_months jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(empty_months)='array'),
 no_pin jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(no_pin)='array'),
 no_pin_note text CHECK(no_pin_note IS NULL OR char_length(btrim(no_pin_note)) BETWEEN 10 AND 1000),
 coverage jsonb NOT NULL DEFAULT '[]'::jsonb,
 employee_count integer NOT NULL CHECK(employee_count BETWEEN 1 AND 5000),
 total_chargeable_pay numeric(16,2) NOT NULL CHECK(total_chargeable_pay>=0),
 total_paye numeric(16,2) NOT NULL CHECK(total_paye>=0),
 paye_without_pin numeric(16,2) NOT NULL DEFAULT 0 CHECK(paye_without_pin>=0),
 payroll_paye numeric(16,2) NOT NULL CHECK(payroll_paye=total_paye+paye_without_pin),
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 prepared_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 prepared_at timestamptz NOT NULL DEFAULT now(),
 reviewed_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 reviewed_at timestamptz,
 review_note text CHECK(review_note IS NULL OR char_length(btrim(review_note)) BETWEEN 5 AND 1000),
 keep_until date,
 revision bigint NOT NULL DEFAULT 1,
 CHECK((status IN('Released','Superseded'))=(version IS NOT NULL AND keep_until IS NOT NULL)),
 CHECK((status='In review')=(reviewed_by IS NULL AND reviewed_at IS NULL)),
 CHECK(reviewed_by IS NULL OR reviewed_by<>prepared_by),
 CHECK(jsonb_array_length(no_pin)=0 OR no_pin_note IS NOT NULL),
 UNIQUE(client_id,tax_year,version)
);
CREATE UNIQUE INDEX p9_sets_one_open ON erp_private.p9_sets(client_id,tax_year) WHERE status='In review';
CREATE UNIQUE INDEX p9_sets_one_released ON erp_private.p9_sets(client_id,tax_year) WHERE status='Released';
CREATE INDEX p9_sets_project_idx ON erp_private.p9_sets(project_id);
CREATE INDEX p9_sets_prepared_idx ON erp_private.p9_sets(prepared_by);
CREATE INDEX p9_sets_reviewed_idx ON erp_private.p9_sets(reviewed_by);

CREATE TABLE erp_private.p9_cards(
 card_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 set_id uuid NOT NULL REFERENCES erp_private.p9_sets ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 employee_pin text NOT NULL CHECK(employee_pin ~ '^[A-Z][0-9]{9}[A-Z]$'),
 employee_name text NOT NULL CHECK(char_length(btrim(employee_name)) BETWEEN 1 AND 160),
 months_on_payroll integer NOT NULL CHECK(months_on_payroll BETWEEN 1 AND 12),
 total_chargeable_pay numeric(14,2) NOT NULL CHECK(total_chargeable_pay>=0),
 total_paye numeric(14,2) NOT NULL CHECK(total_paye>=0),
 changed boolean NOT NULL DEFAULT true,
 card jsonb,
 csv text,
 content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
 cleared_at timestamptz,
 cleared_by uuid REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 CHECK((cleared_at IS NULL AND card IS NOT NULL AND csv IS NOT NULL) OR (cleared_at IS NOT NULL AND cleared_by IS NOT NULL AND card IS NULL AND csv IS NULL)),
 UNIQUE(set_id,employee_pin)
);
CREATE INDEX p9_cards_client_idx ON erp_private.p9_cards(client_id);
CREATE INDEX p9_cards_cleared_idx ON erp_private.p9_cards(cleared_by);

CREATE TABLE erp_private.p9_downloads(
 download_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 set_id uuid NOT NULL REFERENCES erp_private.p9_sets ON DELETE RESTRICT,
 card_id uuid NOT NULL REFERENCES erp_private.p9_cards ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES erp_private.clients ON DELETE RESTRICT,
 purpose text NOT NULL CHECK(purpose IN('One employee','Employer file','Archive copy')),
 given_to text NOT NULL CHECK(char_length(btrim(given_to)) BETWEEN 3 AND 160),
 pdf_sha256 text NOT NULL CHECK(pdf_sha256 ~ '^[0-9a-f]{64}$'),
 downloaded_by uuid NOT NULL REFERENCES erp_private.staff_members ON DELETE RESTRICT,
 downloaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX p9_downloads_set_idx ON erp_private.p9_downloads(set_id,downloaded_at DESC);
CREATE INDEX p9_downloads_card_idx ON erp_private.p9_downloads(card_id);
CREATE INDEX p9_downloads_client_idx ON erp_private.p9_downloads(client_id);
CREATE INDEX p9_downloads_by_idx ON erp_private.p9_downloads(downloaded_by);

-- Who may see the kept cards: staff with access to the client, never Interns or Administrators.
CREATE FUNCTION erp_private.p9_allowed(c uuid) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
BEGIN RETURN coalesce((erp_private.actor()).category_code IN('PARTNER','MANAGER','SUPERVISOR','ASSISTANT'),false) AND erp_private.client_allowed(c); END $$;
REVOKE ALL ON FUNCTION erp_private.p9_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION erp_private.p9_allowed(uuid) TO erp_api;

CREATE FUNCTION erp_private.p9_set_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE a erp_private.staff_members; fixed text[]:=ARRAY['status','version','reviewed_by','reviewed_at','review_note','keep_until','revision'];
BEGIN
 a:=erp_private.actor();
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM erp_private.projects p WHERE p.project_id=NEW.project_id AND p.client_id=NEW.client_id) THEN RAISE EXCEPTION 'The project must belong to the same client as the P9 cards.' USING ERRCODE='23514'; END IF;
  IF NEW.status<>'In review' OR NEW.prepared_by IS DISTINCT FROM a.staff_id THEN RAISE EXCEPTION 'P9 cards start in review, under the name of the person who prepared them.' USING ERRCODE='23514'; END IF;
  NEW.prepared_at:=now();NEW.revision:=1;RETURN NEW;
 END IF;
 IF to_jsonb(NEW)-fixed IS DISTINCT FROM to_jsonb(OLD)-fixed THEN RAISE EXCEPTION 'Prepared P9 cards are never edited. Prepare a new set.' USING ERRCODE='23514'; END IF;
 IF OLD.status='In review' AND NEW.status IN('Released','Returned') THEN
  IF NEW.reviewed_by IS DISTINCT FROM a.staff_id OR a.category_code NOT IN('PARTNER','MANAGER') OR a.staff_id=OLD.prepared_by THEN RAISE EXCEPTION 'A different Manager or Partner checks the P9 cards.' USING ERRCODE='42501'; END IF;
  NEW.reviewed_at:=now();
  IF NEW.status='Released' THEN
   SELECT coalesce(max(s.version),0)+1 INTO NEW.version FROM erp_private.p9_sets s WHERE s.client_id=OLD.client_id AND s.tax_year=OLD.tax_year;
   -- Five years from the release or from the end of the tax year, whichever is later.
   NEW.keep_until:=(greatest((now() AT TIME ZONE 'Africa/Nairobi')::date,make_date(OLD.tax_year,12,31))+interval '5 years')::date;
  END IF;
 ELSIF OLD.status='Released' AND NEW.status='Superseded' THEN
  IF to_jsonb(NEW)-ARRAY['status','revision'] IS DISTINCT FROM to_jsonb(OLD)-ARRAY['status','revision'] OR a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Released P9 cards are only replaced by a newer released version.' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'P9 cards cannot move from % to %.',OLD.status,NEW.status USING ERRCODE='23514'; END IF;
 NEW.revision:=OLD.revision+1;RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON erp_private.p9_sets FOR EACH ROW EXECUTE FUNCTION erp_private.p9_set_guard();

CREATE FUNCTION erp_private.p9_card_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE a erp_private.staff_members; s erp_private.p9_sets; wiped text[]:=ARRAY['card','csv','cleared_at','cleared_by'];
BEGIN
 a:=erp_private.actor();SELECT * INTO s FROM erp_private.p9_sets x WHERE x.set_id=NEW.set_id;
 IF TG_OP='INSERT' THEN
  IF s.set_id IS NULL OR s.client_id<>NEW.client_id OR s.status<>'In review' OR s.prepared_by<>a.staff_id THEN RAISE EXCEPTION 'Cards are added only while their set is being prepared.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF to_jsonb(NEW)-wiped IS DISTINCT FROM to_jsonb(OLD)-wiped OR OLD.cleared_at IS NOT NULL OR NEW.cleared_at IS NULL THEN RAISE EXCEPTION 'A P9 card is never edited.' USING ERRCODE='23514'; END IF;
 -- The personal data of a card is cleared when its set is returned, or by a Partner once the five years are over.
 IF NOT(s.status='Returned' OR a.category_code='PARTNER' AND s.keep_until<(now() AT TIME ZONE 'Africa/Nairobi')::date) THEN RAISE EXCEPTION 'This P9 card must be kept until %.',s.keep_until USING ERRCODE='23514'; END IF;
 NEW.cleared_at:=now();NEW.cleared_by:=a.staff_id;RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON erp_private.p9_cards FOR EACH ROW EXECUTE FUNCTION erp_private.p9_card_guard();

CREATE FUNCTION erp_private.p9_download_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE a erp_private.staff_members; s erp_private.p9_sets;
BEGIN
 a:=erp_private.actor();SELECT x.* INTO s FROM erp_private.p9_sets x JOIN erp_private.p9_cards c ON c.set_id=x.set_id WHERE c.card_id=NEW.card_id;
 IF s.set_id IS DISTINCT FROM NEW.set_id OR s.client_id IS DISTINCT FROM NEW.client_id OR NEW.downloaded_by IS DISTINCT FROM a.staff_id THEN RAISE EXCEPTION 'The download record does not match the card.' USING ERRCODE='23514'; END IF;
 IF s.status NOT IN('Released','Superseded') OR (NEW.purpose='Archive copy' OR s.status='Superseded') AND a.category_code NOT IN('PARTNER','MANAGER') THEN RAISE EXCEPTION 'Only released P9 cards are given out, and only a Manager or Partner opens an earlier version.' USING ERRCODE='42501'; END IF;
 NEW.downloaded_at:=now();RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE INSERT ON erp_private.p9_downloads FOR EACH ROW EXECUTE FUNCTION erp_private.p9_download_guard();
REVOKE ALL ON FUNCTION erp_private.p9_set_guard(),erp_private.p9_card_guard(),erp_private.p9_download_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['p9_sets','p9_cards','p9_downloads'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT,INSERT ON erp_private.%I TO erp_api',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR SELECT TO erp_api USING(erp_private.p9_allowed(client_id))',t||'_read',t);
  EXECUTE format('CREATE POLICY %I ON erp_private.%I FOR INSERT TO erp_api WITH CHECK(erp_private.p9_allowed(client_id))',t||'_insert',t);
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON erp_private.%I FOR EACH ROW EXECUTE FUNCTION erp_private.reject_delete()',t);
 END LOOP;
END $$;
GRANT UPDATE ON erp_private.p9_sets,erp_private.p9_cards TO erp_api;
CREATE POLICY p9_sets_update ON erp_private.p9_sets FOR UPDATE TO erp_api USING(erp_private.p9_allowed(client_id)) WITH CHECK(erp_private.p9_allowed(client_id));
CREATE POLICY p9_cards_update ON erp_private.p9_cards FOR UPDATE TO erp_api USING(erp_private.p9_allowed(client_id)) WITH CHECK(erp_private.p9_allowed(client_id));
CREATE TRIGGER p9_downloads_no_update BEFORE UPDATE ON erp_private.p9_downloads FOR EACH ROW EXECUTE FUNCTION erp_private.reject_audit_change();
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON erp_private.p9_sets FOR EACH ROW EXECUTE FUNCTION erp_private.log_change('set_id');
COMMENT ON TABLE erp_private.p9_sets IS 'P9 tax deduction cards of one client and year: prepared, checked by a different Manager or Partner, and released as a numbered version.';
COMMENT ON TABLE erp_private.p9_cards IS 'The card of one employee in a set. Kept for five years after release, then cleared by a Partner. Its changes are not copied into the audit log, because the card holds pay.';
COMMENT ON TABLE erp_private.p9_releases IS 'P9 cards released before this change without a kept copy: totals and a hash of the file. Newer cards are in p9_sets and p9_cards.';
