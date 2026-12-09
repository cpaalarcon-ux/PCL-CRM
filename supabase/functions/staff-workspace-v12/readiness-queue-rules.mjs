export const ACTION = 'readiness_confirmation';
export const SHEET = 'Missing items';
export const HEADERS = ['Client', 'Client ID', 'Area', 'Nexus value at export', 'Baseline', 'Evidence on file', 'Staff confirmation', 'Evidence ref supplied'];
export const isReadinessHeld = client => client?.state !== 'Active' || client?.held === true;

export const AREAS = Object.freeze({
  identity: 'Legal identity', registration: 'Registration', ownership: 'Ownership and directors',
  contacts: 'Contacts', activities: 'Business activities', year_end: 'Financial year-end',
  permanent_file: 'Permanent File', engagement: 'Engagement and staffing',
  tax: 'KRA PIN and tax', kyc: 'KYC', edd: 'EDD / PEP flag', aml: 'POCAMLA',
  stock: 'Stock policy and categories', vat: 'VAT categories sold', chart: 'Chart of accounts',
  letter: 'Signed engagement letter', project: 'Project and service dates',
  activation: 'Project activation', schedule: 'Schedule and team', lead: 'Project lead',
  tasks: 'Initial tasks', handoff: 'Service handoff', opening: 'Opening Trial Balance',
});
const norm = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const areaNames = new Map(Object.entries(AREAS).flatMap(([key, label]) => [[norm(key),key],[norm(label),key]]));
const fields = value => Array.isArray(value) ? value.map(String).join(', ') : String(value ?? '');
const show = (...parts) => parts.flat().filter(x => x !== null && x !== '' && x !== undefined).join(' · ');
export const areaCode = value => areaNames.get(norm(value)) || '';
const stockPacks = new Set(['Wholesale','Retail','Agriculture','Manufacturing','Construction','Hospitality','Fuel and gas']);
const plainCell = value => value instanceof Date ? value.toISOString().slice(0,10) : typeof value === 'object' && value !== null ? null : String(value ?? '').trim();

export function worksheetRows(sheet) {
  const header = new Map();
  let start = 0;
  for (let i = 1; i <= Math.min(12, sheet.rowCount); i++) {
    const row = new Map();
    for (let j = 1; j <= sheet.columnCount; j++) row.set(norm(plainCell(sheet.getRow(i).getCell(j).value)), j);
    if (['client','area','staff confirmation','evidence ref supplied'].every(k => row.has(k))) {
      start = i;
      for (const [key,col] of row) if (key) header.set(key,col);
      break;
    }
  }
  if (!start) throw new Error('Use the Missing items sheet from the Nexus readiness workbook.');
  const read = (row,key) => header.has(key) ? plainCell(sheet.getRow(row).getCell(header.get(key)).value) : '';
  if (sheet.rowCount-start > 3000) throw new Error('Use a workbook with no more than 3,000 readiness rows.');
  const rows = [];
  for(let row=start+1;row<=sheet.rowCount;row++){
    const proposed=read(row,'staff confirmation'), evidence=read(row,'evidence ref supplied');
    if(proposed==='' && evidence==='')continue;
    const client=read(row,'client'), id=read(row,'client id'), area=read(row,'area'), baseline=read(row,'baseline');
    const exportedValue=read(row,'nexus value at export')||read(row,'nexus status');
    rows.push({row,client,id,area,baseline,proposed,evidence,exportedValue,invalid:[client,id,area,baseline,proposed,evidence].includes(null)});
  }
  return rows;
}

export function readinessItems(c, today) {
  const out=[];
  const add=(area,value,evidence=[],detail=null)=>out.push({area,value,evidence:evidence.filter(Boolean),detail});
  const sec=c.sections||{}, facts=c.facts||{}, refs=c.refs||[], letter=c.letters||[], projects=c.projects||[], setup=c.setup||[];
  const tax=c.tax||[], stock=c.stock||[], aml=c.aml||{}, kyc=c.kyc||{};
  const liveTax=tax.filter(t=>t.from<=today&&(!t.to||t.to>=today));
  const v=liveTax.find(x=>x.status==='Verified');
  const sectionAreas=['identity','registration','ownership','contacts','activities','year_end','permanent_file','engagement'];
  for(const area of sectionAreas){
    const ss=sec[area];
    if(ss?.status==='Approved'&&(ss.current===ss.approved||c.visibility==='preparer'&&['ownership','permanent_file','engagement'].includes(area)))continue;
    const value=show(ss?.status||'Not submitted', facts[area]);
    add(area,value,refs,ss?.current);
  }
  if(!v||sec.tax?.status!=='Approved'||sec.tax.current!==sec.tax.approved){
    add('tax',show(sec.tax?.status||'Section not submitted',liveTax.map(t=>show(t.status,fields(t.obligations),t.from,t.to))),[...refs.filter(r=>/-PIN-/i.test(r)),...(c.taxRefs||[])],{digest:sec.tax?.current,tax:liveTax});
  }
  if(!kyc.verified||!kyc.due||kyc.due<today)add('kyc',show(kyc.verified?'KYC renewal needed':c.visibility==='preparer'?'Reviewer to confirm KYC status':'Verification missing',kyc.due),refs,kyc);
  if(kyc.edd&&!kyc.eddOk)add('edd','EDD sign-off is missing',refs,kyc);
  if(aml.decision!=='Accept'||aml.edd||aml.due&&aml.due<today)
    add('aml',show(aml.stage||'No profile',aml.decision,aml.screening,aml.due),refs,aml);
  const carriesStock=stock.filter(s=>stockPacks.has(s.pack)||/petroleum|LPG|filling station/i.test(s.name));
  const stockGaps=carriesStock.filter(s=>!s.policy||!s.categories?.length);
  if(stockGaps.length)add('stock',stockGaps.map(s=>show(s.name,!s.policy?'No stock policy':'Policy on file',!s.categories?.length?'No categories':fields(s.categories))).join('\n'),c.openingRefs||[],stock);
  if(!c.vat?.length&&(carriesStock.length||liveTax.some(t=>t.obligations?.includes('VAT'))))add('vat','No VAT categories sold are recorded',c.taxRefs||[],c.vat);
  if(!c.chart||c.chart.status!=='Approved')add('chart',show(c.chart?.status||'No chart',c.chart?.effective),[c.chart?.id],c.chart);
  if(!letter.some(l=>l.confirmed&&l.signed&&(!l.expires||l.expires>=today)))add('letter',letter.length?show(letter.map(l=>show(l.ref,l.signed,l.expires))):'No current confirmed letter',letter.map(l=>l.ref),letter);
  if(!projects.length)add('project','No Draft or Active project',letter.map(l=>l.ref),{projects,letter});
  for(const [area,subset] of [
    ['activation',projects.filter(p=>p.status==='Draft')],
    ['schedule',projects.filter(p=>!p.enabled||!p.from||!p.to||!p.preparer||!p.reviewer)],
    ['lead',projects.filter(p=>!p.owner)],
    ['tasks',projects.filter(p=>p.status==='Active'&&!p.hasTasks)],
  ])if(subset.length)add(area,subset.map(p=>show(p.service,p.status,p.from,p.to,p.preparer,p.reviewer)).join('\n'),[...subset.map(p=>p.id),...letter.map(l=>l.ref)],subset);
  if(setup.length)add('handoff',setup.map(s=>show(s.service,s.from,s.to,'Waiting')).join('\n'),letter.map(l=>l.ref),setup);
  const openings=c.openings||[];
  if(c.openingStatus!=='No opening balances'&&!openings.some(j=>j.status==='Posted'))
    add('opening',show(openings.map(j=>show(j.status,j.ref,j.on)))||'No Opening TB journal', [...(c.openingRefs||[]),...openings.map(j=>j.ref)],openings);
  return out;
}

// An export fingerprint represents the server record at download, not a client-editable
// display cell. Check it against the live snapshot at preview, queue, check and approval.
export async function fingerprint(value) {
  const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])) : v;
  const input=value instanceof Uint8Array?value:new TextEncoder().encode(JSON.stringify(canonical(value)));
  const bytes = await crypto.subtle.digest('SHA-256',input);
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}

export async function makeSnapshot(client, today) {
  const entries = await Promise.all(readinessItems(client,today).map(async item=>{
    const linkedSection = {
      kyc:'permanent_file',edd:'permanent_file',permanent_file:'permanent_file',ownership:'ownership',
      registration:'registration',letter:'engagement',project:'engagement',activation:'engagement',
      schedule:'engagement',lead:'engagement',tasks:'engagement',opening:'year_end',
    }[item.area];
    const sources = {
      registration:['registration'],ownership:['ownership'],permanent_file:['evidence'],kyc:['evidence','compliance'],
      edd:['evidence','compliance'],letter:['letters'],project:['projects','letters'],activation:['projects'],
      schedule:['projects','schedules'],lead:['projects'],tasks:['projects','tasks'],opening:['opening'],
    }[item.area] || [];
    const shared = linkedSection
      ? [client.sections?.[linkedSection]?.revision, ...sources.map(source=>client.stamps?.versions?.[source])]
      : [item.value,item.detail];
    const common=await fingerprint([client.id,client.revision,item.area,shared]);
    const visible=await fingerprint([item.value,item.detail,linkedSection ? item.evidence : []]);
    const baseline=[common,linkedSection ? client.visibility : 'shared',visible].join('.');
    return [item.area,{...item,baseline}];
  }));
  return {id:client.id,name:client.name,held:isReadinessHeld(client),items:Object.fromEntries(entries)};
}

export function currentBaseline(recorded, live) {
  if (!recorded || !live) return false;
  const [revision,visibility,view]=recorded.split('.');
  const [currentRevision,currentVisibility,currentView]=live.split('.');
  return Boolean(view && currentView && revision===currentRevision && (visibility!==currentVisibility || view===currentView));
}

export function previewRows(rows, snapshots) {
  const byId=new Map(snapshots.map(s=>[s.id,s]));
  const byName=new Map();
  for(const s of snapshots){const key=norm(s.name);byName.set(key,[...(byName.get(key)||[]),s]);}
  const counts = new Map();
  const prepared=rows.map(r=>{
    const candidates=byName.get(norm(r.client))||[];
    const client=r.id?byId.get(r.id.toLowerCase()):candidates.length===1?candidates[0]:null;
    const area=areaCode(r.area);
    const item=client?.items[area];
    const key=client&&area?client.id+':'+area:'';
    if(key)counts.set(key,(counts.get(key)||0)+1);
    return {...r,clientName:client?.name||r.client,clientId:client?.id||'',area,areaLabel:AREAS[area]||r.area,item,key,held:client?.held,matches:client&&norm(client.name)===norm(r.client)};
  });
  return prepared.map(r=>{
    const status=r.invalid?'Invalid cell':!r.matches?'Client unavailable or ambiguous':r.held?'Held or excluded':!r.area?'Unsupported area':
      counts.get(r.key)>1?'Duplicate workbook rows':!r.item?'No longer pending':!r.proposed||!r.evidence?'Confirmation or evidence missing':
      r.proposed.length>1200||r.evidence.length>500?'Entry too long':!r.baseline?'Refresh required':!currentBaseline(r.baseline,r.item.baseline)?'Stale record':'Ready';
    const {item,key,held,matches,invalid,id,client,...result}=r;
    return {...result,status,oldValue:item?.value||'',currentBaseline:item?.baseline||'',onFile:item?.evidence||[]};
  });
}
