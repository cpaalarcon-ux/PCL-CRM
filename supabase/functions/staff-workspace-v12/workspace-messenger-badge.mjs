// This helper never loads the external integration credential vault,
// tokens, message bodies or account details. The caller must authorize
// the existing Client Inbox view right under the authenticated RLS invoker.
export async function socialUnreadBadge(tx){
 const [row]=await tx`select coalesce(sum(c.unread),0)::int unread
  from erp_private.social_conversations c
  join erp_private.social_accounts a using(account_id)`;
 return {unread:Number(row?.unread||0)};
}
