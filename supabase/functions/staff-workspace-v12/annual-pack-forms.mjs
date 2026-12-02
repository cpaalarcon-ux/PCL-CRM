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
  case 'integer':{const n=Number(v);if(!Number.isInteger(n)||n<0||n>1e12)return {error:`${def.label}: enter a whole number.`};return {value:n};}
  case 'date':if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v))||Number.isNaN(Date.parse(v+'T00:00:00Z')))return {error:`${def.label}: enter a valid date.`};return {value:String(v)};
  case 'select':if(!(def.options||[]).includes(v))return {error:`${def.label}: choose one of the options shown.`};return {value:v};
  case 'text':case 'longtext':{const s=String(v).replace(/[ \t]+\n/g,'\n').trim(),max=def.max||(def.type==='text'?200:1000);if(s.length>max)return {error:`${def.label} is too long (at most ${max} characters).`};
   if(/\{\{?[A-Za-z_]+\}\}?/.test(s))return {error:`${def.label} contains a placeholder in braces. Write the facts out.`};return {value:s};}
  default:return {error:'Unknown field.'};
 }
}
// Check what the preparer entered and write the disclosure text. Returns {error} or {fields,body}.
export function renderStructured(code,input){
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
 const bad=f.check(out);if(bad)return {error:bad};
 const body=f.render(out);
 if(body.length<10||body.length>4000)return {error:body.length<10?'The form gives too little to state.':'The text is too long: keep each entry shorter.'};
 return {fields:out,body};
}
