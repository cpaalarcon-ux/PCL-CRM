const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
export const mappingPeriod=row=>day(row.normalized?.return_month||row.period_start||row.normalized?.date);
export const mappingPeriods=(rows,snapshot)=>[...new Set((snapshot?.mapping_periods||rows.map(mappingPeriod)).map(x=>day(typeof x==='string'?x:x.period)).filter(Boolean))].sort();
export const mappingDates=(rows,snapshot)=>[...new Set(snapshot?.mapping_dates||rows.map(r=>day(r.normalized?.date||r.period_start||r.normalized?.return_month)).filter(Boolean))].sort();
const resaleActivities=new Set(['wholesale','retail','fuel_gas']);
const expenseActivities=new Set(['professional','real_estate','education','financial','ict','transport','nonprofit','public','utilities']);
const inventoryActivities=new Set(['hospitality','manufacturing','agriculture','healthcare']);
export function solePurchaseActivity(activities,dates){
 const covers=(a,d)=>day(a.effective_from)<=d&&(!a.effective_to||day(a.effective_to)>=d);
 const matching=activities.filter(a=>dates.some(d=>covers(a,d)));
 return matching.length===1&&dates.every(d=>covers(matching[0],d))?matching[0]:null;
}
export function purchaseActivityDefault(activity){
 const code=activity?.activity_code;
 if(resaleActivities.has(code))return {route:1,use:'Goods for resale',label:'Goods bought for resale go to inventory. Operating supplies and equipment can use a different route.'};
 if(code==='construction')return {route:1,use:'Construction raw materials',label:'Unused materials go to raw materials. For eligible WIP, choose Other inventory and enter a job reference. Use the expense or PPE route where appropriate.'};
 if(inventoryActivities.has(code))return {use:'Other inventory',label:'Use inventory for goods or materials held in stock. Classify operating supplies and equipment according to their use.'};
 if(expenseActivities.has(code))return {route:2,label:'Routine operating purchases usually go to expenditure. Choose inventory or PPE when the purchase qualifies.'};
 return null;
}
const construction=a=>!a||['construction','con'].includes(String(a.activity_code||'').toLowerCase())||a.pack_code==='Construction';
const activityOf=(data,id)=>id?(data.activities||[]).find(x=>x.activity_id===id):null;
export function purchaseInventoryDefault(data,activityId,accountCode=''){
 // Raw materials of a business that does not build are ordinary stock: no construction job is asked for.
 if(['10200','50010'].includes(String(accountCode))&&!construction(activityOf(data,activityId)))return 'Other inventory';
 if(accountCode)return inventoryAccountAllowed(accountCode,'Goods for resale')?'Goods for resale':inventoryAccountAllowed(accountCode,'Construction raw materials')?'Construction raw materials':'Other inventory';
 if(!activityId)return '';
 const uses=[...new Set((data.stock_categories||[]).filter(x=>x.activity_id===activityId).map(x=>x.inventory_use).filter(Boolean))];
 return uses.length===1?uses[0]:uses.length?'':purchaseActivityDefault((data.activities||[]).find(x=>x.activity_id===activityId))?.use||'';
}
export const purchaseJobRequired=(use,code,activity)=>use==='Construction raw materials'||String(code)==='10210'&&activity?.activity_code==='construction';
export function inventoryMethod(data,activityId,dates){
 const versions=(data.policies||[]).filter(p=>p.activity_id===activityId).sort((a,b)=>day(b.effective_from).localeCompare(day(a.effective_from)));
 if(!dates.length)return {error:'Refresh the purchase selection to confirm its invoice dates.'};
 const activity=(data.activities||[]).find(a=>a.activity_id===activityId);
 if(activityId&&(!activity||dates.some(d=>day(activity.effective_from)>d||activity.effective_to&&day(activity.effective_to)<d)))return {error:'The selected activity does not cover every invoice date. Choose a valid activity or map the affected rows separately.'};
 const methods=dates.map(d=>(versions.length?versions.find(v=>day(v.effective_from)<=d):data.policy)?.inventory_method);
 if(methods.some(m=>!['Periodic','Perpetual'].includes(m)))return {error:'A Manager must configure the inventory method effective on each invoice date.'};
 if(new Set(methods).size!==1)return {error:'The selected invoices use different inventory methods. Map one effective policy period at a time.'};
 return {method:methods[0]};
}
// The same goods under the other stock method (31 Dec 2026): a Periodic purchase account and its Perpetual inventory account. Kept equal to STOCK_PAIRS on the server.
export const STOCK_PAIRS=[['50000','10190'],['50010','10200']];
export function stockTranslation(code,method){
 const pair=STOCK_PAIRS.find(x=>x.includes(String(code)));if(!pair)return null;
 const to=method==='Perpetual'?pair[1]:method==='Periodic'?pair[0]:null;
 return to&&to!==String(code)?to:null;
}
// A change between a purchase account and an inventory account is a change of stock code: it is used only when a Partner has approved it for the client (1 Jan 2027).
// Which of the two inventory or two purchase accounts a single line belongs to stays a correction of that line, with a reason.
export const stockCodeChanges=(from,to)=>{const side=c=>STOCK_PAIRS.findIndex(x=>x.includes(String(c)))<0?-1:STOCK_PAIRS.find(x=>x.includes(String(c))).indexOf(String(c));return side(from)>=0&&side(to)>=0&&side(from)!==side(to);};
// The approved mapping that lets a line with this file code use an account of the other stock method on its invoice date, or null. Kept equal to erp_private.stock_code_guard.
export function stockChangeApproval(maps,{routing_code,tb_code,to,date}){
 const rc=String(routing_code??'').trim().toUpperCase(),tb=String(tb_code??'').trim(),at=String(date||'').slice(0,10),d=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
 const fits=(maps||[]).filter(m=>m.status==='Active'&&stockCodeChanges(tb,m.erp_account_code)&&(m.item_code?String(m.item_code)===tb:String(m.routing_code).toUpperCase()===rc)&&d(m.effective_from)<=at&&(!m.effective_to||d(m.effective_to)>=at));
 return fits.find(m=>String(m.erp_account_code)===String(to))||fits[0]||null;
}
export function inventoryAccountAllowed(code,use,activity){
 if(use==='Other inventory'&&activity&&!construction(activity)&&['10200','50010'].includes(String(code)))return true;
 if(use==='Construction raw materials')return ['10200','50010'].includes(code);
 if(use==='Goods for resale')return ['10190','10240','50000','50020','50030','50040','50050','50060','50090'].includes(code);
 return !['10190','50000','10200','50010'].includes(code);
}
export function stockChoices(data,activityId,use,currentRows=[]){
 const entries=[...(data.stock_categories||[]),...currentRows.filter(r=>r.review_details?.stock_class).map(r=>({stock_class:r.review_details.stock_class,activity_id:r.review_details.activity_id||null,inventory_use:r.review_details.inventory_use||(['10200','50010'].includes(r.account_code)?'Construction raw materials':['10190','50000'].includes(r.account_code)?'Goods for resale':'Other inventory')}))];
 return [...new Set(entries.filter(x=>(!x.activity_id||x.activity_id===activityId)&&(!x.inventory_use||x.inventory_use===use)).map(x=>x.stock_class).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
}
