// Home uses the same scoped Finance invoice summary as the register, never a
// cached or paginated client-side sum. Missing/invalid results are not zero.
const currency=new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',minimumFractionDigits:2});
export function financeSummaryValues(summary){
 const value=k=>{const raw=summary?.[k];return (typeof raw==='number'||typeof raw==='string'&&raw.trim()!=='')&&Number.isFinite(Number(raw))?Number(raw):null;};
 return {postedGross:value('postedGross'),billedNetYtd:value('billedNetYtd'),outstanding:value('outstanding'),overdue:value('overdue'),overdueCount:value('overdueCount')};
}
export function homeFinanceHtml(summary,failed=false){
 const v=financeSummaryValues(summary),label=n=>n===null?'Unavailable':currency.format(n);
 if(!summary&&!failed)return '<p role="status">Loading finance totals…</p>';
 if(failed||[v.postedGross,v.outstanding,v.overdue,v.overdueCount].some(x=>x===null))return '<p role="status">Finance totals unavailable. <button type="button" data-landing-finance-retry>Retry</button></p>';
 return '<div class="home-summary-metrics" aria-label="Finance register totals">'+[
 ['Invoice net (YTD, before credits)',label(v.billedNetYtd)],['Posted invoices (gross, all dates)',label(v.postedGross)],['Outstanding receivables',label(v.outstanding)],['Overdue receivables',label(v.overdue)]
 ].map(([name,amount])=>'<div class="card metric"><b>'+amount+'</b><span>'+name+'</span></div>').join('')+'</div><p class="muted">'+v.overdueCount+' overdue invoices · Same access and balance basis as Finance &amp; Billing. Net YTD is unavailable if a historical invoice has no net split.</p>';
}
export function homeFinanceAllowed(me){
 return ['PARTNER','MANAGER'].includes(me?.category_code)&&me.allowed_areas?.includes('billing_wip')&&!me.restricted_rights?.includes('invoice.view');
}
export const homeFinanceRequest=firm=>({action:'workspace_section',section:'finance_registers',kind:'invoice_page',page:0,query:'',firm_id:firm||null,summary_only:true});
