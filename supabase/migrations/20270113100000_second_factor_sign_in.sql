BEGIN;

-- Two-step sign-in for Partners and Managers. Supabase Auth holds the authenticator secret and checks the code; this
-- schema records whether each staff session has passed that check, and actor() refuses a session that has not.
-- Nothing changes at release: the requirement starts only when a Partner who already uses two-step sign-in turns it on.
ALTER TABLE erp_private.pilot_sessions
 ADD COLUMN second_factor text NOT NULL DEFAULT 'Not needed'
 CONSTRAINT pilot_sessions_second_factor_check CHECK (second_factor IN ('Not needed','Pending','Passed'));

CREATE TABLE erp_private.second_factor_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 required_since timestamptz NOT NULL DEFAULT now(),
 changed_by uuid NOT NULL REFERENCES erp_private.staff_members(staff_id)
);
CREATE INDEX second_factor_policy_changed_by_idx ON erp_private.second_factor_policy(changed_by);

-- Only fingerprints are kept. A code can be used once, to replace a lost phone.
CREATE TABLE erp_private.second_factor_recovery_codes(
 code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
 staff_id uuid NOT NULL REFERENCES erp_private.staff_members(staff_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 used_at timestamptz
);
CREATE INDEX second_factor_recovery_codes_staff_idx ON erp_private.second_factor_recovery_codes(staff_id);

DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['second_factor_policy','second_factor_recovery_codes'] LOOP
  EXECUTE format('ALTER TABLE erp_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE erp_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON erp_private.%I FROM PUBLIC,anon,authenticated,service_role,erp_api',t);
  EXECUTE format('CREATE POLICY server_only_no_api_access ON erp_private.%I AS RESTRICTIVE FOR ALL TO anon, authenticated, erp_api USING (false) WITH CHECK (false)',t);
 END LOOP;
END$$;

-- Same checks as before, plus the second factor. People already signed in when the requirement is turned on keep that
-- session for at most 12 hours, so nobody loses unsaved work.
CREATE OR REPLACE FUNCTION erp_private.actor() RETURNS erp_private.staff_members
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s FROM erp_private.staff_members s
 JOIN erp_private.pilot_sessions p ON p.staff_id=s.staff_id
 JOIN auth.sessions a ON a.id=p.session_id AND a.user_id=s.auth_user_id
 WHERE auth.uid() IS NOT NULL AND s.auth_user_id=auth.uid()
  AND p.session_id=(auth.jwt()->>'session_id')::uuid
  AND s.access_status='Active' AND s.deleted_at IS NULL
  AND (s.contract_end_date IS NULL OR s.contract_end_date >= (now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND p.revoked_at IS NULL AND p.expires_at>now()
  AND p.last_seen_at>now()-interval '30 minutes'
  AND p.issued_at>=s.sessions_invalid_before
  AND CASE p.second_factor
   WHEN 'Passed' THEN true
   WHEN 'Pending' THEN false
   ELSE s.category_code NOT IN ('PARTNER','MANAGER') OR NOT EXISTS(
    SELECT 1 FROM erp_private.second_factor_policy f
    WHERE p.issued_at>=f.required_since OR now()>=f.required_since+interval '12 hours')
  END
 LIMIT 1
$$;

COMMIT;
