// A name and a reachable channel must belong to the same active contact.
export async function clientsWithUsableContact(tx:any,ids:string[]):Promise<Set<string>>{
 if(!ids.length)return new Set();
 const rows=await tx`select distinct client_id from erp_private.client_contacts
   where client_id=any(${ids}::uuid[]) and deleted_at is null
     and full_name ~ '[[:alnum:]]'
     and (btrim(email_address) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       or regexp_replace(phone_number,'[[:space:]()-]','','g') ~ '^([+]254|254|0)?[17][0-9]{8}$')`;
 return new Set(rows.map((row:any)=>row.client_id));
}

export const CONTACT_REQUIRED='Record a named client contact with a valid email address or Kenyan telephone number.';
