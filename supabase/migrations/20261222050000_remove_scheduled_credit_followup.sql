-- A corrected Purchases upload resolves a pending supplier credit. Retire the
-- schedule and task generator while retaining prior requests and audit history.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job WHERE jobname = 'orphan-credit-alerts';
  END IF;
END;
$$;

DROP FUNCTION erp_private.run_orphan_credit_alerts();
DROP FUNCTION erp_private.outstanding_pending_credits();
