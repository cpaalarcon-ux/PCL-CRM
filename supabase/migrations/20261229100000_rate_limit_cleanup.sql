-- Rate-limit counters are now kept per person and per network address instead of one shared counter, so old rows are cleared daily.
-- A row is only useful for 15 minutes; anything a day old is removed.
SELECT cron.schedule('pcl-rate-limit-cleanup','25 2 * * *','delete from erp_private.auth_limits where window_start < now() - interval ''1 day''');
