// TB code checker: search the chart of accounts by item or expense name (for example "fuel", "diesel" or "laptop")
// and show the two codes staff type on a purchase or expenditure upload: the routing code (column M, the account's
// category code) and the TB item code (column N, the five-digit account code). Pure functions, no network.
// It reads the master chart only. It never maps, approves or posts anything, and it holds no client data.

// Everyday item words that do not appear in account names, pointed at words that do.
// Kept short on purpose: the chart's own names, groups, notes and asset classes do most of the work.
export const ITEM_WORDS={
 diesel:['fuel'],petrol:['fuel'],gas:['fuel'],lpg:['fuel'],paraffin:['fuel'],kerosene:['fuel'],oil:['fuel'],
 kplc:['electricity'],power:['electricity'],tokens:['electricity'],
 airtime:['telephone'],bundles:['internet'],data:['internet'],wifi:['internet'],phone:['telephone'],safaricom:['telephone'],
 laptop:['computers'],laptops:['computers'],computer:['computers'],desktop:['computers'],printer:['computers'],printers:['computers'],copier:['computers'],
 chair:['furniture'],chairs:['furniture'],desk:['furniture'],desks:['furniture'],table:['furniture'],tables:['furniture'],
 car:['motor vehicle'],vehicle:['motor vehicle'],lorry:['motor vehicle'],truck:['motor vehicle'],tyres:['motor vehicle'],tyre:['motor vehicle'],service:['maintenance'],
 paper:['stationery'],pens:['stationery'],toner:['stationery'],printing:['stationery'],
 hotel:['accommodation'],flight:['travel'],fare:['travel'],taxi:['travel'],
 guard:['security'],guards:['security'],detergent:['cleaning'],soap:['cleaning'],
 adverts:['advertising'],advert:['advertising'],branding:['marketing'],
 lawyer:['legal'],advocate:['legal'],
 mpesa:['mobile money'],'m-pesa':['mobile money'],
 salary:['salaries'],shif:['medical'],housing:['housing levy'],
 licence:['licences'],license:['licences'],permit:['permits'],stock:['goods for resale'],goods:['goods for resale']
};
const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9%\- ]+/g,' ').replace(/\s+/g,' ').trim();
export const routingCodeOf=a=>[1,2,3].includes(Number(a?.route))?String(a.category_code||'').toUpperCase():'';
function haystack(a){
 return norm([a.code,a.name,a.category_code,a.account_group,a.notes,a.tax_note,a.asset_class?.label,...(a.entity_types||[]),...(a.industry_packs||[])].filter(Boolean).join(' '));
}
// Words a query searches for: each typed word, plus the chart words it stands for.
export function searchTerms(query){
 const words=norm(query).split(' ').filter(w=>w&&w!=='-');
 return words.map(w=>[w,...(ITEM_WORDS[w]||[])]);
}
// Returns the matching accounts, best first, each with its TB code, routing code and whether uploads accept it.
export function itemCodeSearch(accounts,query,{limit=0}={}){
 const terms=searchTerms(query);
 if(!terms.length)return [];
 const exactCode=/^\d{5}$/.test(String(query).trim())?String(query).trim():'';
 const out=[];
 for(const a of accounts||[]){
  if(exactCode&&String(a.code)!==exactCode)continue;
  const hay=haystack(a),name=norm(a.name);
  if(!terms.every(alts=>alts.some(t=>hay.includes(t))))continue;
  let score=0;
  for(const alts of terms){if(alts.some(t=>name.split(' ').some(w=>w.startsWith(t))))score+=4;else if(alts.some(t=>name.includes(t)))score+=2;else score+=1;}
  const routing=routingCodeOf(a),usable=!!routing&&a.status==='Active'&&!a.is_legacy;
  if(usable)score+=3;if(a.is_legacy)score-=5;
  out.push({account:a,tb_code:String(a.code),routing_code:routing,usable,score,
   reason:a.is_legacy?'Legacy account: not used on uploads':a.status!=='Active'?'Draft account: a Partner must activate it first':routing?'':'Balance sheet account: not used on purchase or expenditure uploads'});
 }
 out.sort((x,y)=>y.score-x.score||x.tb_code.localeCompare(y.tb_code));
 return limit?out.slice(0,limit):out;
}
// One line that explains the search, for example: 'diesel' also searched fuel.
export function searchNote(query,count){
 const extra=searchTerms(query).flatMap(([w,...alts])=>alts.length?[`"${w}" also searched ${alts.join(', ')}`]:[]);
 return `${count} account${count===1?'':'s'} match${count===1?'es':''}`+(extra.length?` · ${extra.join(' · ')}`:'');
}
