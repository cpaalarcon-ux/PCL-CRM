-- Reminder outbox (Partner decision 4 Dec 2026): staff-only email and WhatsApp reminders, queue only. No provider is connected, so nothing is sent; rows stay Queued until a sender is added.
-- A staff member sets their own contact details and chooses channels. Every in-app notice for them is then queued once per chosen channel.
CREATE TABLE erp_private.staff_reminder_prefs(
 staff_id uuid PRIMARY KEY REFERENCES erp_private.staff_members ON DELETE CASCADE,
 email text CHECK(email IS NULL OR email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(email)<=200),
 whatsapp text CHECK(whatsapp IS NULL OR whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
 email_on boolean NOT NULL DEFAULT false,whatsapp_on boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(NOT email_on OR email IS NOT NULL),CHECK(NOT whatsapp_on OR whatsapp IS NOT NULL)
);
CREATE TABLE erp_private.reminder_outbox(
 outbox_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 notification_id uuid NOT NULL REFERENCES erp_private.notifications ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES erp_private.staff_members,
 channel text NOT NULL CHECK(channel IN ('Email','WhatsApp')),
 address text NOT NULL,body text NOT NULL,
 status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Sent','Failed','Cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,error text,
 UNIQUE(notification_id,channel)
);
CREATE INDEX reminder_outbox_queue_idx ON erp_private.reminder_outbox(created_at) WHERE status='Queued';
ALTER TABLE erp_private.staff_reminder_prefs ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.staff_reminder_prefs FORCE ROW LEVEL SECURITY;
ALTER TABLE erp_private.reminder_outbox ENABLE ROW LEVEL SECURITY;ALTER TABLE erp_private.reminder_outbox FORCE ROW LEVEL SECURITY;
REVOKE ALL ON erp_private.staff_reminder_prefs,erp_private.reminder_outbox FROM PUBLIC,anon,authenticated,service_role,erp_api;

-- Queue a copy of each new notice for the recipient's chosen channels.
CREATE FUNCTION erp_private.reminder_queue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pr erp_private.staff_reminder_prefs;
BEGIN
 SELECT * INTO pr FROM erp_private.staff_reminder_prefs WHERE staff_id=NEW.recipient_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF pr.email_on AND pr.email IS NOT NULL THEN INSERT INTO erp_private.reminder_outbox(notification_id,recipient_id,channel,address,body) VALUES(NEW.notification_id,NEW.recipient_id,'Email',pr.email,left(NEW.message,1000)) ON CONFLICT DO NOTHING; END IF;
 IF pr.whatsapp_on AND pr.whatsapp IS NOT NULL THEN INSERT INTO erp_private.reminder_outbox(notification_id,recipient_id,channel,address,body) VALUES(NEW.notification_id,NEW.recipient_id,'WhatsApp',pr.whatsapp,left(NEW.message,1000)) ON CONFLICT DO NOTHING; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reminder_queue AFTER INSERT ON erp_private.notifications FOR EACH ROW EXECUTE FUNCTION erp_private.reminder_queue();

CREATE FUNCTION erp_private.reminder_prefs_get() RETURNS TABLE(email text,whatsapp text,email_on boolean,whatsapp_on boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.email,p.whatsapp,p.email_on,p.whatsapp_on FROM erp_private.staff_reminder_prefs p WHERE p.staff_id=(erp_private.actor()).staff_id
$$;
CREATE FUNCTION erp_private.reminder_prefs_save(p_email text,p_whatsapp text,p_email_on boolean,p_whatsapp_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid=(erp_private.actor()).staff_id;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE='42501'; END IF;
 INSERT INTO erp_private.staff_reminder_prefs(staff_id,email,whatsapp,email_on,whatsapp_on) VALUES(me,nullif(btrim(p_email),''),nullif(replace(btrim(coalesce(p_whatsapp,'')),' ',''),''),coalesce(p_email_on,false),coalesce(p_whatsapp_on,false))
 ON CONFLICT(staff_id) DO UPDATE SET email=EXCLUDED.email,whatsapp=EXCLUDED.whatsapp,email_on=EXCLUDED.email_on,whatsapp_on=EXCLUDED.whatsapp_on,updated_at=now();
END $$;
-- Leaders see the counts and the newest rows. Addresses are masked.
CREATE FUNCTION erp_private.reminder_outbox_summary() RETURNS TABLE(channel text,status text,n bigint,oldest timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT o.channel,o.status,count(*),min(o.created_at) FROM erp_private.reminder_outbox o WHERE erp_private.is_leader() GROUP BY 1,2 ORDER BY 1,2
$$;
GRANT EXECUTE ON FUNCTION erp_private.reminder_prefs_get(),erp_private.reminder_prefs_save(text,text,boolean,boolean),erp_private.reminder_outbox_summary() TO erp_api;
