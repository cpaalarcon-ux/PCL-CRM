// What is still outstanding for one client, as separate items for staff to follow up. Pure rules, no database.
// who: the people who can close the item. go: the screen where it is done.
const L='Manager or Partner',P='Preparer';
export const GROUPS=['Client details','Chart and stock','Tax and KYC','Uploaded information','Project'];
const NEEDS={STOCK_SETTINGS:['Chart and stock','client'],STOCK_CATEGORIES:['Chart and stock','client'],VAT_CATEGORIES:['Chart and stock','client'],TAX_PROFILE:['Tax and KYC','client'],KYC:['Tax and KYC','client'],LEGAL_IDENTITY:['Client details','client']};
export function outstandingItems(c,{seesProjects=true}={}){
 const out=[],add=(group,item,detail,who,go)=>out.push({group,item,detail,who,go});
 if(!c.legal_structure)add('Client details','Legal structure','Not set. It decides the chart of accounts and what the client file asks for.',P,'client');
 if(c.pending)add('Client details','Legal form','A Partner has to classify it.','Partner','client');
 if(!c.legal_entity_type)add('Client details','Legal entity type','Not confirmed.',P,'client');
 if(!c.year_end_month||!c.year_end_day)add('Client details','Financial year end','Not set.',P,'client');
 if(!c.linked)add('Client details','Handling firm','The client is not linked to a firm.',L,'client');
 for(const n of c.needs||[]){const [g,go]=NEEDS[n.code]||['Client details','client'];add(g,n.label,n.detail,n.code==='KYC'||n.code==='TAX_PROFILE'?'Preparer, then a different reviewer':P,go);}
 if(c.provisional&&!(c.needs||[]).length)add('Chart and stock','Provisional chart','Nothing is outstanding now. Make the chart final.',L,'bulk-setup');
 else if(c.chart==='Draft')add('Chart and stock','Chart of accounts','Waiting for a Manager or Partner who did not prepare it.',L,'bulk-setup');
 else if(c.chart!=='Approved')add('Chart and stock','Chart of accounts',c.chart==='Returned'?'Returned for correction.':'Not prepared yet.',P,'chart');
 if(c.unverified)add('Uploaded information',`${c.unverified} recorded detail${c.unverified===1?'':'s'} to verify`,'A different Supervisor, Manager or Partner checks each one against its source.','Supervisor, Manager or Partner','master-list');
 if(c.differences)add('Uploaded information',`${c.differences} difference${c.differences===1?'':'s'} to decide`,'An uploaded value differs from the one on file.',L,'onboarding-match');
 if(seesProjects){
  const ps=c.projects||[];
  if(!ps.length)add('Project','No project','Create the draft project once the client details and the chart are ready.',L,'bulk-setup');
  for(const p of ps.filter(x=>x.status==='Draft'))add('Project','Draft project not active',`${p.project_name}. Its engagement checks are still open.${p.service_code==='TAX-COMP'&&!p.obligations?' No tax work is scheduled on it yet.':''}`,L,'bulk-setup');
 }
 return out;
}
