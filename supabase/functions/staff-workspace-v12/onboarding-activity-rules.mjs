const aliases={
 agriculture:['agriculture','agriculture and agribusiness','farming'],
 construction:['construction','construction and building works','building and civil works'],
 education:['education','education and training'],
 financial:['financial and insurance services'],
 healthcare:['healthcare and medical services','pharmacy'],
 hospitality:['hsp','hospitality','hospitality and food services','hotel','restaurant'],
 ict:['ict','information and communications technology'],
 manufacturing:['manufacturing','manufacturing and processing'],
 fuel_gas:['fuel gas','fuel gas lpg and cylinder retail','fuel retail','filling station'],
 mining:['mining and quarrying'],
 nonprofit:['non profit and donor funded operations'],
 professional:['consultancy','consulting','professional','professional and consultancy services'],
 public:['public sector and infrastructure'],
 real_estate:['real estate','real estate and rental services','residential properties','residential rental','commercial rental'],
 retail:['retail','retail trade'],
 transport:['transport and logistics'],
 utilities:['utilities and energy'],
 wholesale:['wholesale','wholesale trade']
};
const normalize=value=>String(value??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const codes=new Map(Object.entries(aliases).flatMap(([code,names])=>[[normalize(code),code],...names.map(name=>[name,code])]));

export function activityFromSetupFacts(facts){
 const candidates=new Map();
 for(const fact of facts){
  const code=codes.get(normalize(fact.value));
  if(!code)return {problem:'The recorded business description or code does not have an exact activity match.'};
  if(!fact.source_reference?.trim())return {problem:'The recorded activity is missing a source reference.'};
  const peers=candidates.get(code)||[];
  candidates.set(code,[...peers,fact]);
 }
 if(candidates.size!==1)return {problem:candidates.size?'The recorded activity sources conflict. Review them together.':'No sourced business description or activity code is recorded.'};
 const [code,sources]=candidates.entries().next().value;
 const descriptions=new Set(sources.map(fact=>normalize(fact.value)));
 const rental=['residential properties','residential rental','commercial rental'].some(value=>descriptions.has(value));
 if(code==='real_estate'&&!rental)return {problem:'Confirm whether the real estate activity earns rental or other business income.'};
 return {activity_code:code,income_stream:rental?'Rental':descriptions.has('farming')?'Farming':'Business',evidence:[...new Set(sources.map(fact=>fact.source_reference.trim()))].join(', ')};
}
