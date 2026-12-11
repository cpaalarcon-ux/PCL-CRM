// Service clients that hold no stock (11 Dec 2026). Pure rules, used by the server, the browser and the tests; the database trigger
// erp_private.no_stock_account_guard applies the same rule so nothing can bypass it.
// A client holds no stock on a date when it has at least one business activity in force on that date and every one of them is a
// service pack (Consultancy: consultancy, audit, law, security and other professional firms). A client with no activity set up is
// not judged here: the existing activity and stock steps ask for it first.
// For such a client, purchases go to expenditure (EXP codes) or a capital asset (PPE codes). The stock route (route 1: STOCK purchases
// 50000-50140 and the inventory balances 10190-10240) is closed, except 50150 Cost of services supplied, which is where costs billed
// directly to a client go. Holding unbilled costs in 10290 (Unbilled fees - work in progress) is a later build.
export const SERVICE_PACKS=['Consultancy'];
export const NO_STOCK_ALLOWED=['50150'];
export const NO_STOCK_CODE='NO_STOCK_CLIENT';
const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);

export function activitiesOn(activities,date){
 const at=day(date);
 return (activities||[]).filter(a=>day(a.effective_from)<=at&&(!a.effective_to||day(a.effective_to)>=at));
}
export function holdsNoStock(activities,date){
 const live=activitiesOn(activities,date);
 return live.length>0&&live.every(a=>SERVICE_PACKS.includes(a.pack_code));
}
export function stockAccountClosed(account,activities,date){
 if(!account||Number(account.route)!==1||NO_STOCK_ALLOWED.includes(String(account.code)))return false;
 return holdsNoStock(activities,date);
}
export function noStockReason(code,date){
 return `This client is a service business with no stock on ${day(date)}, so account ${code} (stock) cannot be used. Map it to an expense (EXP codes), a fixed asset (PPE codes), or 50150 Cost of services supplied for costs billed to a client.`;
}
// The accounts a routing map or a mapping picker offers for a service client today: the stock route is left out, except 50150.
export function purchaseAccountsFor(accounts,activities,date){
 if(!holdsNoStock(activities,date))return accounts||[];
 return (accounts||[]).filter(a=>!stockAccountClosed(a,activities,date));
}
