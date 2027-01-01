// What a document is and which months it covers, read from its name (1 Jan 2027). A suggestion only: a person confirms it. An unclear name gives no suggestion instead of a guess.
export const DOC_TYPES=['Opening trial balance','Purchases','Sales','Payroll','Bank statement','Stock count','Fixed assets','VAT return','PAYE return','Income tax return','KRA acknowledgement','KRA notice','Withholding certificate','Financial statements','Engagement letter','Identity and registration','Contract','Correspondence','Other'];
// One file is expected for a client, type and period. Two that are both in use are shown as a conflict until a person chooses.
export const ONE_FILE=['Opening trial balance','Purchases','Sales','Payroll','Stock count','VAT return','PAYE return','Income tax return','Financial statements'];
const WORDS=[['KRA acknowledgement',/\back(nowledge?ment)?\b|\backnowledg/],['Withholding certificate',/withhold|\bwh(t|vat)\b/],['Opening trial balance',/opening.*(tb|trial|balance)|(tb|trial balance).*opening/],['PAYE return',/\bpaye\b|\bp10\b/],['VAT return',/\bvat\b.*(return|\bvat ?3\b)|(return|\bvat ?3\b).*\bvat\b|\bvat ?3\b/],['Income tax return',/income tax|\bit ?2c\b|\bitr\b|self.?assess/],
 ['Payroll',/payroll|salar|wages/],['Bank statement',/\bbank\b|m-?pesa|statement of account/],['Purchases',/purchase|expens/],['Sales',/\bsales?\b/],['Stock count',/stock|inventory/],['Fixed assets',/fixed asset|asset register|\bppe\b|log ?book/],['Financial statements',/financial statement|final accounts|audited|\bfs\b/],['Engagement letter',/engagement/],['Identity and registration',/certificate of (inc|reg)|\bcr ?12\b|\bpin cert|passport|national id/],['KRA notice',/\bnotice\b|assessment|demand/],['Contract',/contract|agreement|lease/]];
const CATEGORY={'Signed Engagement Letters':'Engagement letter','KRA Notices':'KRA notice','Correspondence':'Correspondence','Final Reports':'Financial statements'};
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],M='(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)',Y='(20\\d\\d)';
const mi=w=>MONTHS.indexOf(w.slice(0,3))+1,pad=n=>String(n).padStart(2,'0'),first=(y,m)=>`${y}-${pad(m)}-01`,last=(y,m)=>new Date(Date.UTC(+y,m,0)).toISOString().slice(0,10);
const span=(y1,m1,y2,m2)=>first(y1,m1)<=last(y2,m2)?{from:first(y1,m1),to:last(y2,m2)}:null;
/** The months a file name states, or null. A bare year gives the financial year that ends in it. */
export function periodFromName(name,yearEnd=12){
 const t=String(name||'').toLowerCase().replace(/\.[a-z0-9]{2,5}$/,'').replace(/[_,.]+/g,' ').replace(/\s+/g,' ')
  // A full date says when a file was made, not which months it covers.
  .replace(/\b20\d\d[- ]?\d\d[- ]?\d\d\b|\b\d{1,2}[- ]\d{1,2}[- ]20\d\d\b/g,' ');let m;
 if(m=t.match(new RegExp(`\\b${M}\\s*(?:${Y})?\\s*(?:-|–|to)\\s*${M}[\\s-]*${Y}`)))return span(m[2]||m[4],mi(m[1]),m[4],mi(m[3]));
 const named=[...t.matchAll(new RegExp(`\\b${M}[\\s-]*${Y}\\b`,'g'))].map(x=>[x[2],mi(x[1])]),turned=[...t.matchAll(new RegExp(`\\b${Y}[\\s-]*${M}\\b`,'g'))].map(x=>[x[1],mi(x[2])]);
 const all=[...new Set((named.length?named:turned).map(x=>x.join('-')))];
 if(all.length>1)return null;
 if(all.length){const [y,mm]=all[0].split('-');return span(y,+mm,y,+mm);}
 if(m=t.match(new RegExp(`\\bq([1-4])[\\s-]*${Y}\\b`)))return span(m[2],m[1]*3-2,m[2],m[1]*3);
 if(m=t.match(/\b(20\d\d)[- ](0[1-9]|1[0-2])\b(?![- ]\d)/))return span(m[1],+m[2],m[1],+m[2]);
 if(m=t.match(/(?<![\d-])(0[1-9]|1[0-2])[- ](20\d\d)\b/))return span(m[2],+m[1],m[2],+m[1]);
 const years=[...new Set([...t.matchAll(/\b(?:fy ?)?(20\d\d)\b/g)].map(x=>x[1]))];
 if(years.length!==1)return null;
 const y=+years[0];return yearEnd===12?span(y,1,y,12):span(y-1,yearEnd+1,y,yearEnd);
}
/** f: {file_name, category, import_purpose, batches:[{dataset,from,to}], pin, year_end_month} */
export function suggestIndex(f){
 const name=String(f.file_name||''),words=name.toLowerCase().replace(/[_.]+/g,' '),b=f.batches||[],set=[...new Set(b.map(x=>x.dataset))],why=[];
 let type=null,period=null;
 if(f.import_purpose==='Opening TB')type='Opening trial balance';
 else if(set.length===1&&['Sales','Purchases','Bank'].includes(set[0])){type=set[0]==='Bank'?'Bank statement':set[0];why.push('the import');}
 if(!type){const hit=WORDS.find(([,re])=>re.test(words));if(hit){type=hit[0];why.push('the file name');}}
 if(!type&&CATEGORY[f.category]){type=CATEGORY[f.category];why.push('the category');}
 if(b.length)period={from:b.map(x=>x.from).sort()[0],to:b.map(x=>x.to).sort().at(-1)};
 else period=periodFromName(name,f.year_end_month||12);
 const v=words.match(/\b(?:v|ver|version|rev|revision) ?(\d{1,2})\b/),pins=[...new Set(name.toUpperCase().match(/(?<![A-Z0-9])[AP]\d{9}[A-Z](?![A-Z0-9])/g)||[])];
 return {doc_type:type,period_from:period?.from||null,period_to:period?.to||null,version_no:v&&+v[1]>=1?+v[1]:1,why:[...new Set(why)].join(' and '),
  other_pin:pins.length&&f.pin&&!pins.includes(String(f.pin).toUpperCase())?pins[0]:null};
}
