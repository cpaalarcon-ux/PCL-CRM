-- Staff can create chat groups and manage the groups they created.
-- Before: only a System Administrator could create a group or change its members. Everyone else saw an empty Groups tab.
-- Now: any active staff member except an Intern can create a group. The creator is a member and can add or remove members of that group.
-- Rules that stay: a group needs at least two other members; people are chosen from the colleagues the creator can already chat with
-- (the same list as a one-to-one chat); a System Administrator still creates and manages any group, and is not made a member of a group
-- they did not join. Nobody can read a group they are not in.

CREATE OR REPLACE FUNCTION erp_private.chat_staff_directory() RETURNS TABLE(staff_id uuid,full_name text,category_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.staff_id,s.full_name,s.category_code FROM erp_private.staff_members s
 WHERE s.deleted_at IS NULL AND s.access_status='Active' AND (s.contract_end_date IS NULL OR s.contract_end_date>=(now() AT TIME ZONE 'Africa/Nairobi')::date)
  AND (
   erp_private.is_admin()
   OR ((erp_private.actor()).category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')
       AND s.staff_id<>(erp_private.actor()).staff_id
       AND s.staff_id IN (SELECT c.staff_id FROM erp_private.discussion_candidates() c))
  )
 ORDER BY s.full_name
$$;

CREATE OR REPLACE FUNCTION erp_private.chat_group_create(p_title text,p_members uuid[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;cid uuid;n integer;admin boolean;
BEGIN
 a:=erp_private.actor();admin:=(a.category_code='ADMIN');
 IF auth.uid() IS NULL OR a.staff_id IS NULL OR NOT (admin OR a.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT')) THEN
  RAISE EXCEPTION 'Only staff other than Interns can create a chat group' USING ERRCODE='42501';
 END IF;
 IF p_title IS NULL OR length(btrim(p_title))<2 OR length(p_title)>100 THEN RAISE EXCEPTION 'Name the group (2 to 100 characters)' USING ERRCODE='22023'; END IF;
 SELECT count(DISTINCT s.staff_id) INTO n FROM erp_private.staff_members s
  WHERE s.staff_id=ANY(coalesce(p_members,'{}')) AND s.staff_id<>a.staff_id AND s.deleted_at IS NULL AND s.access_status='Active'
   AND (admin OR s.staff_id IN (SELECT c.staff_id FROM erp_private.discussion_candidates() c));
 IF n<2 THEN RAISE EXCEPTION 'Choose at least two active members' USING ERRCODE='22023'; END IF;
 INSERT INTO erp_private.discussion_channels(kind,title,created_by) VALUES('Group',btrim(p_title),a.staff_id) RETURNING channel_id INTO cid;
 INSERT INTO erp_private.discussion_group_members(channel_id,staff_id,added_by)
  SELECT DISTINCT cid,s.staff_id,a.staff_id FROM erp_private.staff_members s
  WHERE s.staff_id=ANY(p_members) AND s.staff_id<>a.staff_id AND s.deleted_at IS NULL AND s.access_status='Active'
   AND (admin OR s.staff_id IN (SELECT c.staff_id FROM erp_private.discussion_candidates() c));
 IF NOT admin THEN
  INSERT INTO erp_private.discussion_group_members(channel_id,staff_id,added_by) VALUES(cid,a.staff_id,a.staff_id);
 END IF;
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT m.staff_id,'You were added to the chat group “'||btrim(p_title)||'”. Open the chat button at the top.',gen_random_uuid()::text
  FROM erp_private.discussion_group_members m WHERE m.channel_id=cid AND m.staff_id<>a.staff_id;
 RETURN cid;
END;$$;

CREATE OR REPLACE FUNCTION erp_private.chat_group_members_set(p_channel uuid,p_add uuid[],p_remove uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a erp_private.staff_members;c erp_private.discussion_channels;admin boolean;
BEGIN
 a:=erp_private.actor();admin:=(a.category_code='ADMIN');
 IF auth.uid() IS NULL OR a.staff_id IS NULL THEN RAISE EXCEPTION 'Only a group creator or a System Administrator can change a chat group' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM erp_private.discussion_channels WHERE channel_id=p_channel AND kind='Group';
 IF c.channel_id IS NULL OR NOT (admin OR (c.created_by=a.staff_id AND a.category_code IN ('PARTNER','MANAGER','SUPERVISOR','ASSISTANT'))) THEN
  RAISE EXCEPTION 'Only a group creator or a System Administrator can change a chat group' USING ERRCODE='42501';
 END IF;
 -- The creator stays in their own group; an administrator can still remove anyone.
 UPDATE erp_private.discussion_group_members SET removed_at=now(),removed_by=a.staff_id
  WHERE channel_id=p_channel AND staff_id=ANY(coalesce(p_remove,'{}')) AND removed_at IS NULL AND (admin OR staff_id<>c.created_by);
 WITH ins AS (
  INSERT INTO erp_private.discussion_group_members(channel_id,staff_id,added_by)
  SELECT p_channel,s.staff_id,a.staff_id FROM erp_private.staff_members s
  WHERE s.staff_id=ANY(coalesce(p_add,'{}')) AND s.deleted_at IS NULL AND s.access_status='Active'
   AND (admin OR s.staff_id IN (SELECT x.staff_id FROM erp_private.discussion_candidates() x))
  ON CONFLICT(channel_id,staff_id) DO UPDATE SET removed_at=NULL,removed_by=NULL,added_by=excluded.added_by,added_at=now() WHERE erp_private.discussion_group_members.removed_at IS NOT NULL
  RETURNING staff_id)
 INSERT INTO erp_private.notifications(recipient_id,message,event_key)
  SELECT staff_id,'You were added to the chat group “'||c.title||'”. Open the chat button at the top.',gen_random_uuid()::text FROM ins WHERE staff_id<>a.staff_id;
END;$$;
