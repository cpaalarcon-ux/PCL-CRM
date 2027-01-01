// The single review list (1 Jan 2027): one vocabulary of states and reasons for the records that are prepared by one person and decided by another.
// Pure rules, no database. The state follows the record each time; nothing here decides, approves, posts or files anything.
export const STATES=['Needs information','Ready for review','Returned','Pending Partner','Approved','Applied or posted','Closed'];
export const OPEN_STATES=STATES.slice(0,4);
export const KINDS={journal:'Journal',import:'Sales or payroll summary',lines:'Purchase lines',exception:'Monthly exception',routing:'Stock and routing code',account:'Account mapping',chart:'Chart of accounts',setup:'Client activity change',taxprofile:'Tax profile',taxcase:'Tax return',stock:'Year-end stock',report:'Report',closure:'Closing the year',rule:'Tax rule'};
// The states of each record, in the words of this list. A state that is not listed (withdrawn, replaced, ended) has left the list.
const STATE={
 journal:{Draft:0,Submitted:1,Returned:2,Posted:5},import:{Draft:0,Submitted:1,Returned:2,Confirmed:4},lines:{Open:0},exception:{Open:0,Closed:6},routing:{Draft:3,Active:5},account:{Draft:1,Active:5},
 chart:{Draft:1,Returned:2,Approved:4},setup:{Draft:0,'Pending review':1,Returned:2,Approved:5},taxprofile:{Draft:1,Verified:4},taxcase:{Draft:0,Submitted:1,Returned:2,Locked:4,Filed:6},stock:{Draft:0,Submitted:1,Returned:2,Approved:4},
 report:{Submitted:1,Returned:2,Approved:4},closure:{Submitted:1,Returned:2,Reopened:0,Approved:6},rule:{Draft:1,Submitted:1,Returned:2}};
// Reasons a record cannot move on, in the order they are shown.
export const BLOCKERS={account:'No account or no approved code',code:'Code in the file is not valid',vat:'VAT not known',evidence:'Evidence of VAT missing',credit:'Credit note without its invoice',rule:'Tax rule not approved',locked:'Period closed',method:'Stock method not set',source:'Source missing or not approved',check:'Check needed before approval',independent:'Another person must decide'};
const LINE={STOCK_METHOD_DIFFERS:['account','The code in the file belongs to the other stock method. A Manager proposes the change and a Partner approves it.'],MAPPING_REFUSED:['account','The code has no mapping that can be used. Propose one in the routing map.'],SUGGESTED_AWAITING_APPROVAL:['account','A mapping is suggested and waits for approval.'],
 CODES_INVALID:['code','The routing code and item code do not belong together.'],ROUTE_DIFFERS:['code','The routing code does not fit the item code.'],TB_CODE_UNKNOWN:['code','The item code is not in the chart.'],TB_CODE_INACTIVE:['code','The item code is no longer used.'],TB_CODE_LEGACY:['code','The item code is an old code.'],CATEGORY_DIFFERS:['code','The category does not fit the code.'],
 NOT_IN_CHART:['account','The account is not in the client’s approved chart.'],NO_APPROVED_CHART:['account','No approved chart covers these dates.'],VAT_CATEGORY_NOT_SOLD:['vat','The VAT category does not fit what this client sells.'],VALUATION_PENDING:['method','The stock method of the client is not set.']};
export const lineReason=code=>LINE[code]||['account','No account yet.'];
const EXC={'Line not mapped':'account','VAT not confirmed':'vat','Credit note waiting':'credit','Duplicate waiting':'source','Stock valuation':'method','Bank statement missing':'source','Sales not approved':'source','Payroll not approved':'source'};
/** r: {kind,state,blocker,why,needs_partner,needs_check,checked_by,preparer_id,locked,support,vat_calculated,rule_open}. me: the signed-in staff id. Returns the row with status, blocker and why, or null when it has left the list. */
export function reviewRow(r,me){
 const i=STATE[r.kind]?.[r.state];if(i===undefined)return null;
 let status=STATES[i],blocker=r.blocker||'',why=r.why||'';const stop=(b,w)=>{if(!blocker){blocker=b;why=w;}};
 if(r.kind==='closure'&&i===1&&r.needs_partner)status='Pending Partner';
 if(r.kind==='lines')[blocker,why]=lineReason(r.code);
 if(r.kind==='exception'&&i===0){blocker=EXC[r.code]||'source';why=r.code+'.';}
 if(i<4){
  if(r.locked)stop('locked','The accounting year of this record is closed. A Partner reopens it first.');
  if(r.support)stop(/approved VAT rate/.test(r.support)?'rule':'evidence',r.support);
  if(r.rule_open)stop('rule','The tax rule of this return is not approved yet.');
  if(r.kind==='import'&&r.vat_calculated)stop('evidence','The file had net sales only and Nexus worked out the VAT. Record the evidence before its journals are posted.');
 }
 if(i===1||i===3){
  if(r.needs_check&&!r.checked_by)stop('check','An Assistant prepared this. A Supervisor, Manager or Partner checks it, then a different Manager or Partner approves.');
  if(r.preparer_id&&r.preparer_id===me)stop('independent','You prepared this, so a different person decides it.');
 }
 return {...r,status,blocker,why};
}
const hit=(r,f,skip='')=>(skip==='status'||!f.status||(f.status==='open'?OPEN_STATES.includes(r.status):r.status===f.status))&&(!f.client||r.client_id===f.client)&&(!f.project||r.project_id===f.project)&&(!f.month||r.from<=f.month&&r.to>=f.month)&&(!f.preparer||(r.preparer||'')===(f.preparer==='-'?'':f.preparer))&&(!f.reviewer||(r.reviewer||'')===(f.reviewer==='-'?'':f.reviewer))
 &&(!f.kind||r.kind===f.kind)&&(skip==='blocker'||!f.blocker||r.blocker===f.blocker)&&(!f.search||[r.title,r.client_name,r.project_name,r.why,r.preparer].join(' ').toLowerCase().includes(f.search));
// The counts beside the states and the reasons use every other filter, so that pressing one shows exactly the number it had.
export function pageOf(rows,f,size){
 const count=(list,key)=>{const o={};for(const r of list)if(r[key])o[r[key]]=(o[r[key]]||0)+1;return o;},found=rows.filter(r=>hit(r,f)),rank=r=>STATES.indexOf(r.status);
 found.sort((a,b)=>rank(a)-rank(b)||(a.at||'9999').localeCompare(b.at||'9999')||a.title.localeCompare(b.title));
 const names=k=>[...new Set(rows.map(r=>r[k]||''))].sort(),pairs=(id,name)=>[...new Map(rows.filter(r=>r[id]).map(r=>[r[id],r[name]]))].map(([i,n])=>({id:i,name:n})).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
 const from=Math.min(Math.max(0,f.from||0),Math.max(0,Math.ceil(found.length/size)-1)*size);
 return {total:found.length,from,page:size,rows:found.slice(from,from+size),states:count(rows.filter(r=>hit(r,f,'status')),'status'),blockers:count(rows.filter(r=>hit(r,f,'blocker')),'blocker'),
  options:{clients:pairs('client_id','client_name'),projects:pairs('project_id','project_name').filter(x=>!f.client||rows.some(r=>r.project_id===x.id&&r.client_id===f.client)),preparers:names('preparer'),reviewers:names('reviewer'),kinds:names('kind')}};
}
