-- Incoming review stopped at its latest 300 files, so older filed and archived files could not be found there, counted or exported.
-- The list keeps its own text on the day this runs, so who may see a file does not change; only the row limit does. The server sends one page at a time.
DO $patch$
DECLARE d text:=pg_get_functiondef('erp_private.incoming_list(boolean)'::regprocedure);lim text:='LIMIT 300';
BEGIN
 IF length(d)-length(replace(d,lim,''))<>length(lim) THEN RAISE EXCEPTION 'incoming_list has an unexpected shape; the row limit was not opened.'; END IF;
 EXECUTE replace(d,lim,'LIMIT 20001');
END $patch$;
