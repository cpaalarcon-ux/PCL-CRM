// The approval matrix: what one client's month looks like, from the records only. "Ready" means a different reviewer can look at it; nothing is approved here.
export const BLOCKS=['Line not mapped','VAT not confirmed','Stock valuation','Credit note waiting','Duplicate waiting'];
const summary=(list,declared)=>{
 const has=s=>(list||[]).includes(s);
 if(has('Returned'))return {state:'Returned for correction',ok:false};
 if(has('Draft'))return {state:'Draft, not submitted',ok:false};
 if(has('Submitted'))return {state:'Waiting for approval',ok:true};
 if(has('Confirmed'))return {state:'Approved',ok:true,done:true};
 return declared?{state:'None, declared',ok:true,done:true}:{state:'No source',ok:false,missing:true};
};
export function matrixRow(r){
 const declared=r.declared||[],items=r.open_items||{},open=BLOCKS.reduce((n,k)=>n+Number(items[k]||0),0),known=Array.isArray(r.obligations);
 const purchases=open?{state:`${open} to resolve`,ok:false,open}:r.purchase_lines?{state:'In, nothing open',ok:true,done:true}:declared.includes('purchases')?{state:'None, declared',ok:true,done:true}:{state:'No source',ok:false,missing:true};
 const sales=summary(r.sales,declared.includes('sales')),payroll=!(r.payroll||[]).length&&!declared.includes('payroll')&&known&&!r.obligations.includes('PAYE')?{state:'Not registered',ok:true,done:true}:summary(r.payroll,declared.includes('payroll'));
 const why=[['Purchases',purchases],['Sales',sales],['Payroll',payroll]].filter(([,x])=>!x.ok).map(([n,x])=>`${n}: ${x.state.toLowerCase()}`);
 if(!known)why.push('No verified tax profile for this month');
 const gap=!r.filed&&!r.work_open,ready=r.filed?'Filed':why.length?'No':[purchases,sales,payroll].every(x=>x.done)?'Yes':'Waiting for approval';
 return {...r,purchases,sales,payroll,ready,why,gap};
}
export const matrixCounts=rows=>({all:rows.length,ready:rows.filter(r=>r.ready==='Yes').length,waiting:rows.filter(r=>r.ready==='Waiting for approval').length,held:rows.filter(r=>r.ready==='No').length,filed:rows.filter(r=>r.ready==='Filed').length,missing:rows.filter(r=>r.ready!=='Filed'&&(r.purchases.missing||r.sales.missing||r.payroll.missing)).length,gaps:rows.filter(r=>r.gap).length});
