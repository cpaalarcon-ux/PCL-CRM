// Structured forms for the client-specific disclosures (ICPAK alignment, build 2). A preparer fills typed fields; the server checks them and writes the disclosure text from them, so the wording is the same
// every time and every figure is a number the reviewer can see. The text is what the existing disclosure approval (declared by one person, approved by another) reads, so nothing downstream changes.
// A form never invents a figure: it only restates what the preparer entered. Nothing here reads the ledger; ties to the ledger belong to the notes and schedules.
export const FORMS_VERSION='disclosure-forms-v1';
const COMPANY='Company';
const ROWS=6;
const field=(key,label,type,o={})=>({key,label,type,...o});
const kes=v=>'KES '+Number(v).toLocaleString('en-KE',{minimumFractionDigits:0,maximumFractionDigits:2});
const day=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||''));if(!m)return '';const N=['January','February','March','April','May','June','July','August','September','October','November','December'];return `${Number(m[3])} ${N[Number(m[2])-1]} ${m[1]}`;};
const sentence=t=>{const s=String(t||'').trim();return /[.!?]$/.test(s)?s:s+'.';};

export const DISCLOSURE_FORMS={
 DIVIDENDS:{
  fields:[field('paid','Dividends paid during the year (KES)','amount',{help:'Include interim dividends. Leave blank if none were paid.'}),
   field('proposed','Final dividend proposed after the year end (KES)','amount',{help:'Not recognised as a liability at the year end.'}),
   field('per_share','Proposed dividend per share (KES)','amount'),field('note','Anything the reader needs to know','longtext',{max:600})],
  check:d=>(Number(d.paid||0)>0||Number(d.proposed||0)>0)?null:'Enter an amount paid or proposed, or declare nothing to report.',
  render:d=>{const o=[];if(Number(d.paid||0)>0)o.push(`Dividends of ${kes(d.paid)} were paid during the year.`);
   if(Number(d.proposed||0)>0)o.push(`The directors propose a final dividend of ${kes(d.proposed)}${Number(d.per_share||0)>0?` (${kes(d.per_share)} per share)`:''}. It was proposed after the reporting date, so it is not recognised as a liability at that date.`);
   if(d.note)o.push(sentence(d.note));return o.join('\n');}
 },
 SHARE_CAPITAL:{
  fields:[field('share_class','Class of share','text',{required:true,max:60,default:'Ordinary'}),field('authorised','Authorised number of shares','integer',{required:true}),
   field('issued','Issued number of shares','integer',{required:true}),field('par','Par (nominal) value per share (KES)','amount',{required:true}),
   field('paid_up','Paid up','select',{required:true,options:['Fully paid','Partly paid']}),field('issued_in_year','Shares issued during the year','integer'),field('note','Rights attached, or anything else the reader needs','longtext',{max:600})],
  check:d=>Number(d.issued)>Number(d.authorised)?'The issued shares cannot be more than the authorised shares.':Number(d.issued)<=0?'Issued shares must be more than zero.':Number(d.par)<=0?'The par value must be more than zero.':Number(d.issued_in_year||0)>Number(d.issued)?'Shares issued in the year cannot be more than the shares in issue.':null,
  render:d=>{const c=String(d.share_class||'Ordinary').toLowerCase(),o=[`Authorised: ${Number(d.authorised).toLocaleString('en-KE')} ${c} shares of ${kes(d.par)} each.`,
   `Issued and ${d.paid_up==='Partly paid'?'partly paid':'fully paid'}: ${Number(d.issued).toLocaleString('en-KE')} ${c} shares of ${kes(d.par)} each, a share capital of ${kes(Number(d.issued)*Number(d.par))}.`];
   if(Number(d.issued_in_year||0)>0)o.push(`${Number(d.issued_in_year).toLocaleString('en-KE')} shares were issued during the year.`);else o.push('No shares were issued during the year.');
   if(d.note)o.push(sentence(d.note));return o.join('\n');}
 },
 COMMITMENTS:{
  fields:[{key:'rows',label:'Commitments',type:'rows',max:ROWS,columns:[field('kind','Kind','select',{options:['Operating lease payments','Capital expenditure','Other commitments']}),
    field('within_1y','Within one year (KES)','amount'),field('y1_5','Between one and five years (KES)','amount'),field('over_5','After five years (KES)','amount')]},
   field('note','Anything the reader needs to know','longtext',{max:600})],
  check:d=>{const r=d.rows||[];if(!r.length)return 'Enter at least one commitment, or declare nothing to report.';
   for(const x of r)if(!x.kind)return 'Each commitment needs its kind.';
   return r.some(x=>Number(x.within_1y||0)+Number(x.y1_5||0)+Number(x.over_5||0)>0)?null:'Enter an amount for at least one period.';},
  render:d=>{const o=[];for(const x of d.rows){const a=Number(x.within_1y||0),b=Number(x.y1_5||0),c=Number(x.over_5||0);
    o.push(`${x.kind}: within one year ${kes(a)}; between one and five years ${kes(b)}; after five years ${kes(c)}; total ${kes(a+b+c)}.`);}
   if(d.note)o.push(sentence(d.note));return o.join('\n');}
 },
 RELATED_PARTIES:{
  fields:[{key:'rows',label:'Related parties',type:'rows',max:ROWS,columns:[field('party','Related party','text',{max:120}),field('relationship','Relationship','text',{max:120}),field('nature','Nature of the transactions','text',{max:160}),
    field('amount','Amount in the year (KES)','amount'),field('balance','Balance at the year end (KES)','amount'),field('direction','Who owes the balance','select',{options:['Owed to the entity','Owed by the entity','No balance']})]},
   field('key_management','Key management compensation for the year (KES)','amount'),field('terms','Terms and security of the balances','text',{max:300,help:'For example: unsecured, interest free, repayable on demand.'}),
   field('impairment','Provisions against related party balances','select',{required:true,options:['No provision has been made','A provision has been made: see the receivables note']})],
  check:d=>{for(const x of d.rows||[]){if(!x.party||!x.relationship||!x.nature)return 'Each related party needs its name, relationship and the nature of the transactions.';
    if(Number(x.balance||0)>0&&(!x.direction||x.direction==='No balance'))return `Say who owes the balance with ${x.party}.`;}
   return (d.rows&&d.rows.length)||Number(d.key_management||0)>0?null:'Enter a related party or the key management compensation, or declare nothing to report.';},
  render:d=>{const o=[];for(const x of d.rows||[]){let s=`${x.party} (${x.relationship}): ${x.nature}`;if(Number(x.amount||0)>0)s+=`, ${kes(x.amount)} in the year`;
    if(Number(x.balance||0)>0)s+=`; balance at the year end ${kes(x.balance)}, ${x.direction==='Owed to the entity'?'owed to the entity':'owed by the entity'}`;o.push(s+'.');}
   if(Number(d.key_management||0)>0)o.push(`Compensation of key management for the year was ${kes(d.key_management)}.`);
   if(d.terms)o.push(sentence('Terms of the balances: '+d.terms));o.push(sentence(d.impairment));return o.join('\n');}
 },
 EVENTS_AFTER:{
  fields:[{key:'rows',label:'Events after the reporting period',type:'rows',max:ROWS,columns:[field('date','Date','date'),field('description','What happened','text',{max:300}),
    field('kind','Kind','select',{options:['Adjusting (already in the figures)','Non-adjusting (disclosed only)']}),field('estimate','Estimated effect (KES)','amount')]}],
  check:d=>{const r=d.rows||[];if(!r.length)return 'Enter at least one event, or declare nothing to report.';
   for(const x of r)if(!x.date||!x.description||!x.kind)return 'Each event needs its date, a description and its kind.';return null;},
  render:d=>d.rows.map(x=>`${day(x.date)}: ${sentence(x.description)} This is a${x.kind.startsWith('Adjusting')?'n adjusting event and the figures already reflect it':' non-adjusting event and is disclosed only'}${Number(x.estimate||0)>0?`; the estimated effect is ${kes(x.estimate)}`:'; the effect cannot be estimated'}.`).join('\n')
 },
 CONTINGENCIES:{
  fields:[{key:'rows',label:'Contingent items',type:'rows',max:ROWS,columns:[field('nature','Kind','select',{options:['Contingent liability','Contingent asset']}),field('description','Description','text',{max:300}),
    field('likelihood','Likelihood','select',{options:['Possible','Probable']}),field('estimate','Estimated amount (KES)','amount')]}],
  check:d=>{const r=d.rows||[];if(!r.length)return 'Enter at least one item, or declare nothing to report.';
   for(const x of r)if(!x.nature||!x.description||!x.likelihood)return 'Each item needs its kind, a description and its likelihood.';return null;},
  render:d=>d.rows.map(x=>`${x.nature}: ${sentence(x.description)} The outcome is ${x.likelihood.toLowerCase()}${Number(x.estimate||0)>0?`, and the estimated amount is ${kes(x.estimate)}`:', and the amount cannot be estimated reliably'}.`).join('\n')
 }
};
export const FORM_CODES=Object.keys(DISCLOSURE_FORMS);
export const formFor=code=>DISCLOSURE_FORMS[code]||null;
// What the screen needs to draw a form, without the functions.
export const formShape=code=>{const f=formFor(code);return f?{fields:f.fields,rows_max:ROWS}:null;};

const MAXAMT=1e13;
function cleanValue(def,raw,path){
 const v=typeof raw==='string'?raw.trim():raw;
 const blank=v===undefined||v===null||v==='';
 if(blank){if(def.required)return {error:`Enter ${def.label.charAt(0).toLowerCase()+def.label.slice(1)}.`};return {skip:true};}
 switch(def.type){
  case 'amount':{const n=Number(v);if(!Number.isFinite(n)||n<0||n>MAXAMT)return {error:`${def.label}: enter an amount that is zero or more.`};return {value:Math.round(n*100)/100};}
  case 'signed':{const n=Number(v);if(!Number.isFinite(n)||Math.abs(n)>MAXAMT)return {error:`${def.label}: enter an amount (a minus sign for a credit).`};return {value:Math.round(n*100)/100};}
  case 'integer':{const n=Number(v);if(!Number.isInteger(n)||n<0||n>1e12)return {error:`${def.label}: enter a whole number.`};return {value:n};}
  case 'date':if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v))||Number.isNaN(Date.parse(v+'T00:00:00Z')))return {error:`${def.label}: enter a valid date.`};return {value:String(v)};
  case 'select':if(!(def.options||[]).includes(v))return {error:`${def.label}: choose one of the options shown.`};return {value:v};
  case 'text':case 'longtext':{const s=String(v).replace(/[ \t]+\n/g,'\n').trim(),max=def.max||(def.type==='text'?200:1000);if(s.length>max)return {error:`${def.label} is too long (at most ${max} characters).`};
   if(/\{\{?[A-Za-z_]+\}\}?/.test(s))return {error:`${def.label} contains a placeholder in braces. Write the facts out.`};return {value:s};}
  default:return {error:'Unknown field.'};
 }
}
// Check what the preparer entered and write the disclosure text. Returns {error} or {fields,body}.
export function renderStructured(code,input,ctx=null){
 const f=formFor(code);if(!f)return {error:'That disclosure has no form.'};
 if(!input||typeof input!=='object'||Array.isArray(input))return {error:'The form is empty.'};
 const out={};
 for(const def of f.fields){
  if(def.type==='rows'){
   const src=Array.isArray(input[def.key])?input[def.key]:[],rows=[];
   if(src.length>def.max)return {error:`At most ${def.max} rows.`};
   for(const r of src){
    if(!r||typeof r!=='object')return {error:'A row is not valid.'};
    const row={};let any=false;
    for(const col of def.columns){const c=cleanValue(col,r[col.key]);if(c.error)return {error:c.error};if(!c.skip){row[col.key]=c.value;any=true;}}
    for(const k of Object.keys(r))if(!def.columns.some(c=>c.key===k))return {error:`"${k}" is not a column of this form.`};
    if(any)rows.push(row);
   }
   out[def.key]=rows;continue;
  }
  const c=cleanValue(def,input[def.key]);if(c.error)return {error:c.error};if(!c.skip)out[def.key]=c.value;
 }
 for(const k of Object.keys(input))if(!f.fields.some(d=>d.key===k))return {error:`"${k}" is not a field of this form.`};
 const bad=f.check(out,ctx);if(bad)return {error:bad};
 const body=f.render(out,ctx);
 if(body.length<10||body.length>4000)return {error:body.length<10?'The form gives too little to state.':'The text is too long: keep each entry shorter.'};
 return {fields:out,body};
}

// ---------------------------------------------------------------- income tax note (build 3)
// The note ties to the statements: the tax charge must equal the income tax expense on the face, the reconciliation must close, and the deferred tax must agree with the movement and the balance shown.
// ctx comes from the statements the server has just built (taxContext), in whole Kenya shillings; it is stored with the declaration so a later change in the statements is noticed.
const c100=v=>Math.round(Number(v||0)*100);
const rowsOf=d=>d.rows||[];
const taxMath=(d,ctx)=>{
 const rate=Number(d.rate),cur=c100(d.current_tax),prior=c100(d.prior_adjustment),def=c100(d.deferred_charge),total=cur+prior+def;
 const eff=rowsOf(d).map(r=>({description:r.description,effect:r.direct_effect!==undefined?c100(r.direct_effect):Math.round(c100(r.amount)*rate/100)}));
 const temp=(d.temporary||[]),close=temp.reduce((a,r)=>a+c100(r.closing),0),open=temp.reduce((a,r)=>a+c100(r.opening),0);
 const closeTax=Math.round(close*rate/100),openTax=Math.round(open*rate/100),equity=c100(d.through_equity);
 const theoretical=ctx?Math.round(c100(ctx.pbt_kes)*rate/100):null;
 return {rate,cur,prior,def,total,eff,temp,closeTax,openTax,equity,movementPl:closeTax-openTax-equity,theoretical,unexplained:ctx?total-theoretical-eff.reduce((a,e)=>a+e.effect,0):null};
};
DISCLOSURE_FORMS.TAX_NOTE={
 fields:[field('rate','Tax rate applied (per cent)','amount',{required:true,help:'The rate for the year, for example 30.'}),
  field('current_tax','Current tax charge for the year (KES)','signed',{required:true}),field('prior_adjustment','Adjustment for earlier years (KES, a minus sign for a credit)','signed'),
  field('deferred_charge','Deferred tax charged or credited to profit or loss (KES, a minus sign for a credit)','signed',{required:true}),
  {key:'rows',label:'Reconciling items between tax at the rate on the profit before tax and the tax charge',type:'rows',max:ROWS,columns:[field('description','Item','text',{max:160}),
    field('amount','Difference in profit (KES, a minus sign for income not taxed)','signed'),field('direct_effect','Or the tax effect directly (KES)','signed')]},
  {key:'temporary',label:'Temporary differences at the end of the year (carrying amount less tax base; a minus sign where the tax base is higher)',type:'rows',max:ROWS,columns:[field('description','Item','text',{max:160}),
    field('closing','At the end of this year (KES)','signed'),field('opening','At the end of last year (KES)','signed')]},
  field('through_equity','Deferred tax recognised in equity, not in profit or loss (KES)','signed'),field('note','Anything the reader needs to know','longtext',{max:600})],
 needs_context:true,
 check:(d,ctx)=>{
  if(!ctx)return 'The tax note can only be written against the statements for the year.';
  if(Number(d.rate)<=0||Number(d.rate)>100)return 'The tax rate must be more than 0 and not more than 100 per cent.';
  for(const r of d.rows||[]){if(!r.description)return 'Each reconciling item needs a description.';if(r.amount===undefined&&r.direct_effect===undefined)return `Enter an amount for "${r.description}".`;}
  for(const r of d.temporary||[]){if(!r.description)return 'Each temporary difference needs a description.';if(r.closing===undefined&&r.opening===undefined)return `Enter an amount for "${r.description}".`;}
  const m=taxMath(d,ctx),tol=Math.max(1,Number(ctx.tolerance_kes||1))*100,k=v=>kes(Math.abs(v)/100);
  if(Math.abs(m.total-c100(ctx.tax_kes))>tol)return `The tax charge in this note (${k(m.total)}) does not agree with the income tax expense in the statements (${k(c100(ctx.tax_kes))}).`;
  if(Math.abs(m.unexplained)>tol)return `The reconciliation does not close: ${k(m.unexplained)} is not explained. Add a reconciling item for it.`;
  if(Math.abs(m.movementPl-m.def)>tol)return `The deferred tax charge (${k(m.def)}) does not agree with the movement in the temporary differences (${k(m.movementPl)}).`;
  if(Math.abs(m.closeTax-c100(ctx.deftax_kes))>tol)return `The deferred tax in this note (${k(m.closeTax)}) does not agree with the deferred tax in the statement of financial position (${k(c100(ctx.deftax_kes))}).`;
  return null;
 },
 render:(d,ctx)=>{
  const m=taxMath(d,ctx),k=v=>kes(Math.abs(v)/100),sg=v=>(v<0?'(':'')+k(v)+(v<0?')':''),o=[];
  o.push(`Income tax expense for the year: ${k(m.total)}. It is made up of current tax of ${sg(m.cur)}, an adjustment for earlier years of ${sg(m.prior)} and deferred tax of ${sg(m.def)}.`);
  o.push(`Reconciliation: the profit before tax of ${sg(c100(ctx.pbt_kes))} at the rate of ${m.rate}% gives tax of ${sg(m.theoretical)}.`);
  for(const e of m.eff)o.push(`${e.description}: ${sg(e.effect)}.`);
  o.push(`The income tax expense is ${k(m.total)}.`);
  if(m.temp.length){o.push(`Deferred tax at the end of the year is a ${m.closeTax>=0?'liability':'asset'} of ${k(m.closeTax)}, measured at ${m.rate}% of temporary differences of ${sg(m.temp.reduce((a,r)=>a+c100(r.closing),0))}.`);
   for(const r of m.temp)o.push(`${r.description}: ${sg(c100(r.closing))} at the end of the year (${sg(c100(r.opening))} at the end of last year).`);
   o.push(`Movement in deferred tax: opening ${sg(m.openTax)}, charged to profit or loss ${sg(m.def)}${m.equity?`, recognised in equity ${sg(m.equity)}`:''}, closing ${sg(m.closeTax)}.`);}
  else o.push('There are no temporary differences, so no deferred tax is recognised.');
  if(d.note)o.push(sentence(d.note));return o.join('\n');
 }
};
FORM_CODES.push('TAX_NOTE');
// The figures the tax note ties to, from the statements the server has just built. Whole Kenya shillings.
export function taxContext(statements){
 const unit=statements?.presentation?.unit_label==='KES'?1:1000,rows=statements?.profit_or_loss?.rows||[],fp=statements?.financial_position?.rows||[];
 const totals=rows.filter(r=>r.kind==='total'),profit=totals.length?totals[totals.length-1]:null,tax=rows.find(r=>r.code==='PL.TAX'),def=fp.find(r=>r.code==='SFP.DEFTAX');
 if(!profit||profit.current===null||profit.current===undefined)return null;
 const t=tax&&tax.current!==null&&tax.current!==undefined?Number(tax.current)*unit:0;
 return {pbt_kes:Number(profit.current)*unit+t,tax_kes:t,deftax_kes:def&&def.current!==null&&def.current!==undefined?Number(def.current)*unit:0,tolerance_kes:unit};
}
// An approved tax note is stale when the statements it was written against have changed.
export const taxNoteStale=(tiedTo,ctx)=>!tiedTo||!ctx||['pbt_kes','tax_kes','deftax_kes'].some(k=>Math.abs(Number(tiedTo[k]||0)-Number(ctx[k]||0))>Math.max(1,Number(ctx.tolerance_kes||1)));

// ---------------------------------------------------------------- movement in provisions, and post-employment benefits (build 4)
// The provisions movement ties to the provisions on the statement of financial position: the closing total must equal the balance shown, and the opening total must equal last year's balance when the pack has one.
// Post-employment benefits are not a line of their own on the statements, so that form is held to its own arithmetic and the preparer states where the balance sits.
const PROV_ROWS=['Warranty','Legal claim','Restructuring','Onerous contract','Other provision'];
DISCLOSURE_FORMS.PROVISIONS_MOVEMENT={
 fields:[{key:'rows',label:'Movement in each provision',type:'rows',max:ROWS,columns:[field('description','Provision','text',{max:120}),field('kind','Kind','select',{options:PROV_ROWS}),field('opening','At the start of the year (KES)','amount'),
   field('additions','Charged in the year (KES)','amount'),field('utilised','Used in the year (KES)','amount'),field('reversed','Reversed because not needed (KES)','amount')]},
  field('note','Timing and uncertainty of the payments, and anything else the reader needs','longtext',{max:800,required:true})],
 needs_context:true,
 check:(d,ctx)=>{
  const r=d.rows||[];if(!r.length)return 'Enter at least one provision.';
  if(!ctx)return 'The provisions movement can only be written against the statements for the year.';
  let open=0,close=0;
  for(const x of r){if(!x.description||!x.kind)return 'Each provision needs a description and its kind.';
   const o=c100(x.opening),c=o+c100(x.additions)-c100(x.utilised)-c100(x.reversed);
   if(c<0)return `"${x.description}" would end below zero: more was used or reversed than the provision held.`;open+=o;close+=c;}
  const tol=Math.max(1,Number(ctx.tolerance_kes||1))*100,k=v=>kes(Math.abs(v)/100);
  if(Math.abs(close-c100(ctx.prov_kes))>tol)return `The provisions at the end of the year in this note (${k(close)}) do not agree with the provisions in the statement of financial position (${k(c100(ctx.prov_kes))}).`;
  if(ctx.prov_prior_kes!==null&&ctx.prov_prior_kes!==undefined&&Math.abs(open-c100(ctx.prov_prior_kes))>tol)return `The provisions at the start of the year in this note (${k(open)}) do not agree with last year's provisions in the statements (${k(c100(ctx.prov_prior_kes))}).`;
  return null;
 },
 render:d=>{const o=[];let t={open:0,add:0,use:0,rev:0};
  for(const x of d.rows){const op=c100(x.opening),ad=c100(x.additions),us=c100(x.utilised),rv=c100(x.reversed),cl=op+ad-us-rv;t={open:t.open+op,add:t.add+ad,use:t.use+us,rev:t.rev+rv};
   o.push(`${x.description} (${x.kind.toLowerCase()}): at the start of the year ${kes(op/100)}; charged ${kes(ad/100)}; used ${kes(us/100)}; reversed ${kes(rv/100)}; at the end of the year ${kes(cl/100)}.`);}
  o.push(`Total: at the start of the year ${kes(t.open/100)}; charged ${kes(t.add/100)}; used ${kes(t.use/100)}; reversed ${kes(t.rev/100)}; at the end of the year ${kes((t.open+t.add-t.use-t.rev)/100)}.`);
  o.push(sentence(d.note));return o.join('\n');}
};
// Borrowings: terms, security and repayment (the figures themselves come from the borrowings note and its schedule; this restates only what the preparer enters about the terms).
DISCLOSURE_FORMS.BORROWINGS_TERMS={
 fields:[{key:'rows',label:'Terms of each borrowing',type:'rows',max:ROWS,columns:[field('lender','Lender','text',{max:120}),field('kind','Kind','select',{options:['Bank loan','Other loan','Bank overdraft','Lease liability']}),
   field('currency','Currency','text',{max:10,default:'KES'}),field('rate','Interest rate and basis','text',{max:120,help:'For example: 14% a year, fixed; or the bank base rate plus 3%.'}),
   field('security','Security given','text',{max:200,help:'For example: a charge over the land and buildings, or unsecured.'}),field('repayment','Repayment terms','text',{max:200,help:'For example: 36 monthly instalments to March 2028.'})]},
  field('breaches','Defaults or breaches of terms during the year','select',{required:true,options:['There were no defaults or breaches of loan terms','There were defaults or breaches: see the note below']}),
  field('note','Anything else the reader needs, including the detail of any default','longtext',{max:600})],
 check:d=>{const r=d.rows||[];if(!r.length)return 'Enter the terms of at least one borrowing.';
  for(const x of r){if(!x.lender||!x.kind)return 'Each borrowing needs its lender and kind.';if(x.kind!=='Bank overdraft'&&!x.repayment)return `Give the repayment terms for ${x.lender}.`;if(!x.security)return `Say what security was given for ${x.lender}, or enter unsecured.`;}
  if(String(d.breaches||'').startsWith('There were defaults')&&!String(d.note||'').trim())return 'Describe the default or breach in the note.';
  return null;},
 render:d=>{const o=[];for(const x of d.rows){let s=`${x.lender} (${String(x.kind).toLowerCase()}${x.currency&&x.currency!=='KES'?`, in ${x.currency}`:''})`;
   if(x.rate)s+=`: interest ${String(x.rate).replace(/[.]$/,'')}`;s+=`; security: ${String(x.security).replace(/[.]$/,'')}`;if(x.repayment)s+=`; repayment: ${String(x.repayment).replace(/[.]$/,'')}`;o.push(s+'.');}
  o.push(sentence(d.breaches));if(d.note)o.push(sentence(d.note));return o.join('\n');}
};
DISCLOSURE_FORMS.POST_EMPLOYMENT={
 fields:[field('plan','Type of plan','select',{required:true,options:['Defined contribution only','Defined benefit']}),
  field('contributions','Contributions charged to profit or loss in the year (KES)','amount',{help:'For example the employer’s NSSF and any pension scheme contributions.'}),
  field('opening','Defined benefit obligation at the start of the year (KES)','amount'),field('service_cost','Cost of service in the year (KES)','amount'),field('interest','Interest on the obligation (KES)','amount'),
  field('paid','Benefits paid in the year (KES)','amount'),field('remeasurement','Remeasurement gain (minus) or loss (KES)','signed'),field('closing','Obligation at the end of the year (KES)','amount'),
  field('held_in','Where the obligation is held in the statements','text',{max:160,help:'For example: provisions, or accruals.'}),field('note','Basis of the calculation, and anything else the reader needs','longtext',{max:800})],
 check:d=>{
  if(d.plan==='Defined contribution only'){for(const k of ['opening','service_cost','interest','paid','remeasurement','closing'])if(d[k]!==undefined&&Number(d[k])!==0)return 'A defined contribution plan has no obligation to show. Choose Defined benefit, or clear the obligation figures.';
   return Number(d.contributions||0)>0?null:'Enter the contributions charged in the year.';}
  if(d.closing===undefined)return 'Enter the obligation at the end of the year.';
  if(!d.held_in)return 'Say where the obligation is held in the statements.';
  const calc=c100(d.opening)+c100(d.service_cost)+c100(d.interest)-c100(d.paid)+c100(d.remeasurement);
  return Math.abs(calc-c100(d.closing))>100?`The obligation does not add up: the start of the year plus service cost and interest, less benefits paid, plus remeasurement is ${kes(calc/100)}, but the end of the year is ${kes(d.closing)}.`:null;},
 render:d=>{const o=[];
  if(d.plan==='Defined contribution only')o.push(`The entity operates defined contribution plans only. Contributions of ${kes(d.contributions)} were charged to profit or loss for the year. The entity has no further obligation once the contributions are paid.`);
  else{if(Number(d.contributions||0)>0)o.push(`Contributions of ${kes(d.contributions)} to defined contribution plans were charged to profit or loss for the year.`);
   o.push(`Defined benefit obligation: at the start of the year ${kes(d.opening||0)}; cost of service ${kes(d.service_cost||0)}; interest ${kes(d.interest||0)}; benefits paid ${kes(d.paid||0)}; remeasurement ${Number(d.remeasurement||0)<0?'gain of '+kes(Math.abs(d.remeasurement)):'loss of '+kes(d.remeasurement||0)}; at the end of the year ${kes(d.closing)}.`);
   o.push(sentence(`The obligation is held in the statements under ${d.held_in}`));}
  if(d.note)o.push(sentence(d.note));return o.join('\n');}
};
FORM_CODES.push('PROVISIONS_MOVEMENT','POST_EMPLOYMENT');
// The figures a form ties to, from the statements the server has just built; null when a form has nothing to tie to.
export function provisionsContext(statements){
 const unit=statements?.presentation?.unit_label==='KES'?1:1000,fp=statements?.financial_position?.rows||[],r=fp.find(x=>x.code==='SFP.PROVISIONS');
 if(!r)return {prov_kes:0,prov_prior_kes:null,tolerance_kes:unit};
 return {prov_kes:Number(r.current||0)*unit,prov_prior_kes:r.prior===null||r.prior===undefined?null:Number(r.prior)*unit,tolerance_kes:unit};
}
export const CONTEXT_KEYS={TAX_NOTE:['pbt_kes','tax_kes','deftax_kes'],PROVISIONS_MOVEMENT:['prov_kes','prov_prior_kes']};
export function contextFor(code,statements){return code==='TAX_NOTE'?taxContext(statements):code==='PROVISIONS_MOVEMENT'?provisionsContext(statements):null;}
// A note written against figures is stale when those figures have changed.
export function contextStale(code,tiedTo,ctx){
 const keys=CONTEXT_KEYS[code];if(!keys)return false;if(!tiedTo||!ctx)return true;
 const tol=Math.max(1,Number(ctx.tolerance_kes||1));
 return keys.some(k=>{const a=tiedTo[k],b=ctx[k];if(a===null||a===undefined||b===null||b===undefined)return (a??null)!==(b??null);return Math.abs(Number(a)-Number(b))>tol;});
}

// ---------------------------------------------------------------- measurement-basis forms for three accounting policies (build 2910)
// Each text continues the sentence in the policy wording ("It is measured on the following basis: ..."), so it reads as one sentence with the approved frame. Choices are drop-downs; nothing is free-typed that can be chosen.
const METHODS=['Straight line','Reducing balance'];
const years=v=>`${Number(v)} year${Number(v)===1?'':'s'}`;
DISCLOSURE_FORMS.POLICY_INVPROP={
 fields:[field('basis','Measurement basis','select',{required:true,options:['Cost less accumulated depreciation and impairment','Fair value through profit or loss']}),
  field('method','Depreciation method','select',{options:METHODS}),field('life_years','Useful life (years)','integer',{help:'For land alone, which is not depreciated, leave this blank.'}),
  field('valuer','Fair value determined by','select',{options:['An independent valuer','The directors']}),field('valuation_basis','Basis of the fair value','text',{max:200,help:'For example: open market value, or income capitalisation.'}),
  field('note','Anything else the reader needs','longtext',{max:400})],
 check:d=>d.basis==='Fair value through profit or loss'?(!d.valuer?'Say who determined the fair value.':!d.valuation_basis?'Give the basis of the fair value.':null)
  :(!d.method&&!Number(d.life_years||0)?null:(!d.method?'Choose the depreciation method.':!Number(d.life_years||0)?'Enter the useful life in years.':null)),
 render:d=>{const o=[];
  if(d.basis==='Fair value through profit or loss')o.push(`at fair value through profit or loss, as determined by ${d.valuer.charAt(0).toLowerCase()+d.valuer.slice(1)} on ${String(d.valuation_basis).replace(/\.$/,'')}. Changes in fair value are recognised in profit or loss.`);
  else o.push(`at cost less accumulated depreciation and impairment${d.method?`, depreciated on the ${d.method.toLowerCase()} basis over ${years(d.life_years)}`:'; land is not depreciated'}.`);
  if(d.note)o.push(sentence(d.note));return o.join(' ');}
};
DISCLOSURE_FORMS.POLICY_INTANG={
 fields:[field('method','Amortisation method','select',{required:true,options:METHODS}),field('life_years','Useful life of other intangible assets (years)','integer',{required:true}),
  field('goodwill_years','Period over which goodwill is written off (years)','integer',{help:'Leave blank if the entity has no goodwill.'}),
  field('note','Anything else the reader needs','longtext',{max:400})],
 check:d=>Number(d.life_years)<=0?'Enter the useful life in years.':null,
 render:d=>{const o=[`on the ${d.method.toLowerCase()} basis over ${years(d.life_years)}.`];
  if(Number(d.goodwill_years||0)>0)o.push(`Goodwill is written off over ${years(d.goodwill_years)}.`);
  if(d.note)o.push(sentence(d.note));return o.join(' ');}
};
DISCLOSURE_FORMS.POLICY_INVEST={
 fields:[{key:'rows',label:'Kinds of investment held',type:'rows',max:ROWS,columns:[field('kind','Kind of investment','select',{options:['Shares in unquoted companies','Quoted shares','Associate','Debt instruments and deposits']}),
   field('basis','Measured at','select',{options:['Cost less impairment','Fair value through profit or loss','Equity method','Amortised cost']})]},
  field('note','Anything else the reader needs','longtext',{max:400})],
 check:d=>{const r=d.rows||[];if(!r.length)return 'Enter at least one kind of investment.';
  for(const x of r)if(!x.kind||!x.basis)return 'Each kind of investment needs how it is measured.';
  const seen=new Set();for(const x of r){if(seen.has(x.kind))return `${x.kind} is listed twice.`;seen.add(x.kind);}return null;},
 render:d=>{const o=[d.rows.map(x=>`${x.kind.charAt(0).toLowerCase()+x.kind.slice(1)} at ${x.basis.charAt(0).toLowerCase()+x.basis.slice(1)}`).join('; ')+'.'];
  if(d.note)o.push(sentence(d.note));return o.join(' ');}
};
FORM_CODES.push('POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST');
