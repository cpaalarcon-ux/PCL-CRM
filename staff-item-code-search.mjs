// TB code checker: search the chart of accounts by item or expense name (for example "fuel", "diesel" or "laptop")
// and show the two codes staff type on a purchase or expenditure upload: the routing code (column M, the account's
// category code) and the TB item code (column N, the five-digit account code). Pure functions, no network.
// It reads the master chart only. It never maps, approves or posts anything, and it holds no client data.

// Everyday item words that do not appear in account names, pointed at words that do.
// Kept short on purpose: the chart's own names, groups, notes and asset classes do most of the work.
export const ITEM_WORDS={
 // Fuel and power
 diesel:['fuel'],petrol:['fuel'],gas:['fuel'],lpg:['fuel'],paraffin:['fuel'],kerosene:['fuel'],oil:['fuel'],lubricants:['fuel'],charcoal:['fuel'],firewood:['fuel'],
 kplc:['electricity'],power:['electricity'],tokens:['electricity'],bill:['electricity','water','telephone'],generator:['fuel','machinery'],
 nawasco:['water'],borehole:['water'],
 // Phone and internet
 airtime:['telephone'],bundles:['internet'],data:['internet'],wifi:['internet'],phone:['telephone'],safaricom:['telephone','internet'],airtel:['telephone','internet'],telkom:['telephone','internet'],zuku:['internet'],faiba:['internet'],
 // Computers and furniture
 laptop:['computers'],laptops:['computers'],computer:['computers'],desktop:['computers'],printer:['computers'],printers:['computers'],copier:['computers'],photocopier:['computers'],monitor:['computers'],ups:['computers'],
 chair:['furniture'],chairs:['furniture'],desk:['furniture'],desks:['furniture'],table:['furniture'],tables:['furniture'],shelves:['furniture'],cabinet:['furniture'],
 // Vehicles, transport and travel
 car:['motor vehicle'],vehicle:['motor vehicle'],lorry:['motor vehicle'],truck:['motor vehicle'],motorbike:['motor vehicle'],tyres:['motor vehicle'],tyre:['motor vehicle'],garage:['motor vehicle repairs'],mechanic:['repairs'],spares:['repairs'],service:['maintenance'],servicing:['maintenance'],
 matatu:['travel','transport'],fare:['travel','transport'],bodaboda:['transport','travel'],boda:['transport','travel'],taxi:['travel'],uber:['travel'],bolt:['travel'],flight:['travel'],ticket:['travel'],sgr:['travel'],parking:['transport'],delivery:['transport','courier'],
 hotel:['accommodation'],lodging:['accommodation'],meals:['entertainment','welfare'],lunch:['welfare','entertainment'],tea:['welfare'],
 // Office
 paper:['stationery'],pens:['stationery'],toner:['stationery'],ink:['stationery'],printing:['stationery'],photocopy:['stationery'],files:['stationery'],envelopes:['stationery'],
 // Premises
 rent:['rent'],landlord:['rent'],premises:['rent'],plumbing:['repairs'],painting:['repairs'],renovation:['repairs'],
 guard:['security'],guards:['security'],watchman:['security'],cctv:['security'],detergent:['cleaning'],soap:['cleaning'],sanitiser:['cleaning'],garbage:['waste'],
 // Sales and marketing
 adverts:['advertising'],advert:['advertising'],branding:['marketing'],posters:['advertising'],banners:['advertising'],facebook:['advertising'],
 // Professional fees
 lawyer:['legal'],advocate:['legal'],auditor:['audit'],accountant:['accounting'],consultant:['consulting'],
 // Bank and M-Pesa
 mpesa:['mobile money'],'m-pesa':['mobile money'],paybill:['mobile money'],till:['mobile money'],charges:['fees','charges'],
 // Staff costs
 salary:['salaries'],salaries:['salaries'],casuals:['casual wages'],casual:['casual wages'],
 nssf:['nssf'],shif:['medical insurance'],nhif:['medical insurance'],housing:['housing levy'],levy:['housing levy','nita'],nita:['nita'],
 uniforms:['staff welfare'],welfare:['welfare'],
 // Licences and permits
 licence:['licences'],license:['licences'],permit:['permits'],county:['licences','permits'],
 // Stock
 stock:['goods for resale'],goods:['goods for resale'],merchandise:['goods for resale','merchandise'],
 // Other
 insurance:['insurance'],cover:['insurance'],donation:['donations'],gift:['gifts'],penalty:['penalties'],interest:['interest'],loan:['loan']
};
const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9%\- ]+/g,' ').replace(/\s+/g,' ').trim();
export const routingCodeOf=a=>[1,2,3].includes(Number(a?.route))?String(a.category_code||'').toUpperCase():'';
function haystack(a){
 return norm(String([a.code,a.name,a.category_code,a.account_group,a.notes,a.tax_note,a.asset_class?.label,...(a.entity_types||[]),...(a.industry_packs||[])].filter(Boolean).join(' ')).replace(/-/g,' '));
}
// Words a query searches for: each typed word, plus the chart words it stands for.
export function searchTerms(query){
 const words=norm(query).split(' ').filter(w=>w&&w!=='-');
 return words.map(w=>[w,...(ITEM_WORDS[w]||[])]);
}
// Each search word must match the start of a word in the account (so "rent" does not match "current").
// Returns the matching accounts, best first, each with its TB code, routing code and whether uploads accept it.
export function itemCodeSearch(accounts,query,{limit=0}={}){
 const terms=searchTerms(query);
 if(!terms.length)return [];
 const exactCode=/^\d{5}$/.test(String(query).trim())?String(query).trim():'';
 const out=[];
 for(const a of accounts||[]){
  if(exactCode&&String(a.code)!==exactCode)continue;
  const hay=' '+haystack(a),name=norm(a.name),has=t=>hay.includes(' '+t);
  if(!terms.every(alts=>alts.some(has)))continue;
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
