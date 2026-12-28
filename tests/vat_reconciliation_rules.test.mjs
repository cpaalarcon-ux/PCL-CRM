// VAT reconciliation after filing, part 1 (27 Dec 2026): the specification's scenarios A to I with their own figures, then the rules behind them, wrong PIN, missing baseline and amended returns. All data is fictional.
import test from 'node:test';import assert from 'node:assert/strict';
import {buildReturn,claimDates,claimHistory,claimLedger,effectiveReturn,filedDetails,findingsCsv,looseKey,purchaseFindings,repeatedClaims,salesFindings,snapshotLines,totals} from '../supabase/functions/staff-workspace-v12/vat-recon-rules.mjs';
const RULE={limit_months:6,checkpoint_months:6},PIN='P000000001A';
const line=(invoice_no,net,o={})=>({invoice_no,party_pin:PIN,party_name:'Fictional party',invoice_date:'2026-07-10',net,vat:Math.round(net*16)/100,vat_category:'16%',document_type:'Invoice',original_invoice:null,...o});
const file=(lines,uploaded_on='2026-08-27',version=1)=>({version,uploaded_on,lines});
const ret=(month,o={})=>({month,amendment_no:0,source:'Recorded',label:'Original return',confirmed:true,filed_on:month==='2026-07'?'2026-08-18':'2026-09-18',claim_percentage:100,sections:{},sales:[],purchases:[],...o});
const sales=(files,filed,o={})=>salesFindings({month:'2026-07',lines:snapshotLines(files),filed,sectionsSeen:['B','C','D1','E'],...o});
function purchases(files,returns,{today='2026-09-25',books=[],rule=RULE,month='2026-07',...o}={}){
 const by=new Map(returns.map(r=>[r.month,r])),map=new Map();for(const b of books)map.set(looseKey(b),[...(map.get(looseKey(b))||[]),b]);
 return purchaseFindings({month,lines:snapshotLines(files),claims:claimLedger(by),books:map,historyFor:m=>claimHistory(by,m,today),ruleFor:()=>rule,today,clientPin:'P099999999Z',sectionsSeen:['F','G','H','I'],recorded:[],...o});
}
const eligible=l=>({...l,decision:'Eligible',deductible_percentage:100}),one=r=>{assert.equal(r.findings.length,1,JSON.stringify(r.findings));return r.findings[0];};

test('specification scenarios A to I, with the figures it gives',()=>{
 const nov=(o={})=>ret('2026-11',{filed_on:'2026-12-15',...o}),dec=(o={})=>ret('2026-12',{filed_on:'2027-01-18',...o}),at={invoice_date:'2026-11-10'},seen='2026-12-23';
 const sold=line('A1',300000,at),S=(l,filed)=>one(salesFindings({month:'2026-11',lines:snapshotLines([file([l],seen)]),filed,sectionsSeen:[]}));
 const P=(l,returns,today,books=[eligible(l)],notes=[])=>purchases([file([l,...notes],seen)],returns,{month:'2026-11',today,books});
 const A=S(sold,nov());assert.equal(A.rule,'S02');assert.equal(A.month,'2026-11');assert.equal(A.output_vat,48000);
 const B=S(sold,nov({sections:{B:{net:300000,vat:48000,lump_net:300000,lump_vat:48000}}}));assert.equal(B.outcome,'Check the evidence','the sale goes to review until the evidence of the lump sum is approved');assert.equal(B.output_vat,0);
 const bought=line('C1',500000,at),C=one(P(bought,[nov()],'2026-12-27'));assert.equal(C.outcome,'Claim');assert.equal(C.available,80000);assert.equal(C.target_month,'2026-12');assert.equal(C.checkpoint,'2027-05-10');assert.equal(C.limit,'2027-05-31');
 assert.deepEqual(P(bought,[nov(),dec({purchases:[bought]})],'2027-01-19').findings,[],'D: already claimed in December');
 const shared=line('E1',100000,at),E=one(P(shared,[nov()],'2026-12-27',[{...shared,decision:'Eligible',deductible_percentage:60}]));assert.equal(E.rule,'P05');assert.equal(E.available,9600);assert.match(E.action,/6400\.00 is not/);
 const whole=line('F1',50000,at),F=one(P(whole,[nov({purchases:[whole]})],'2026-12-27',[],[line('F2',-50000,{...at,document_type:'Credit note',original_invoice:'F1'})]));assert.equal(F.rule,'P07');assert.equal(F.reversal,8000);assert.equal(F.available,0);
 const all=[nov(),...['2026-12','2027-01','2027-02','2027-03'].map(m=>ret(m))],G=one(P(bought,all,'2027-05-15'));assert.equal(G.outcome,'Refer to the Tax Lead');assert.equal(G.at_risk,80000);assert.equal(one(P(bought,[...all,ret('2027-04')],'2027-06-01')).outcome,'Expired');
 const H=snapshotLines([file([bought],seen),file([{...bought,net:400000,vat:64000}],'2026-12-26',2)]);assert.equal(H.length,1,'H: a changed amount is a change to the same invoice');assert.deepEqual(H[0].changed_from,{net:500000,vat:80000});
 const I=S(line('I1',150000,{...at,vat:0,vat_category:'0%'}),nov());assert.equal(I.rule,'S07');assert.equal(I.outcome,'Amend the return');assert.equal(I.output_vat,0);
});
test('a sale KRA shows late that was already declared is matched, not reported',()=>{
 const s=line('S1',1000),r=sales([file([],'2026-08-10'),file([s],'2026-08-27',2)],ret('2026-07',{sales:[s]}));
 assert.deepEqual(r.findings,[]);assert.equal(r.matched.lines,1);assert.equal(r.matched.late,1);assert.equal(r.matched.keys.length,1);
 const lump=one(sales([file([s])],ret('2026-07',{sales:[line('S9',5)],sections:{B:{net:5005,vat:800.8,lump_net:5000,lump_vat:800}}}),{sectionsSeen:[]}));
 assert.equal(lump.rule,'S01');assert.equal(lump.outcome,'Check the evidence');assert.equal(lump.output_vat,0,'a sale that may be in the lump sum is never counted as omitted');
});
test('a taxable sale left out of the return asks for an amendment of its own month',()=>{
 const f=one(sales([file([line('S2',1000)])],ret('2026-07')));
 assert.equal(f.rule,'S02');assert.equal(f.outcome,'Amend the return');assert.equal(f.output_vat,160);assert.match(f.action,/Do not add the sale to the current month/);assert.equal(f.month,'2026-07');
 const zero=one(sales([file([line('S3',1000,{vat:0,vat_category:'0%'})])],ret('2026-07')));assert.equal(zero.rule,'S07');assert.equal(zero.output_vat,0);
});
test('a missed purchase is a claim once, in the next open return, and only with a full history',()=>{
 const p=line('P1',1000),r=purchases([file([p])],[ret('2026-07'),ret('2026-08')],{books:[eligible(p)]}),f=one(r);
 assert.equal(f.rule,'P01');assert.equal(f.outcome,'Claim');assert.equal(f.available,160);assert.equal(f.target_month,'2026-09');assert.equal(f.limit,'2027-01-31');assert.equal(f.checkpoint,'2027-01-10');
 const done=purchases([file([p])],[ret('2026-07'),ret('2026-08',{purchases:[p]})],{books:[eligible(p)]});assert.deepEqual(done.findings,[]);assert.equal(done.matched.lines,1);
 const twice=one(purchases([file([p])],[ret('2026-07',{purchases:[p]}),ret('2026-08',{purchases:[p]})],{books:[eligible(p)]}));
 assert.equal(twice.rule,'P02');assert.equal(twice.outcome,'Reverse a claim');assert.equal(twice.reversal,160);
 const inOne=one(purchases([file([p])],[ret('2026-07',{purchases:[p,p]})],{today:'2026-08-20'}));assert.equal(inOne.reversal,160,'the same line listed twice in one return is two claims');
});
test('the legal limit and the six months from the invoice date are kept apart',()=>{
 assert.deepEqual(claimDates('2026-08-31',RULE),{limit:'2027-02-28',checkpoint:'2027-02-28'});assert.deepEqual(claimDates('2026-07-10',RULE),{limit:'2027-01-31',checkpoint:'2027-01-10'});
 const p=line('P2',1000),months=['2026-07','2026-08','2026-09','2026-10','2026-11'].map(m=>ret(m));
 const between=one(purchases([file([p])],months,{books:[eligible(p)],today:'2027-01-12'}));
 assert.equal(between.outcome,'Refer to the Tax Lead');assert.equal(between.available,0);assert.equal(between.at_risk,160);
 const late=one(purchases([file([p])],months,{books:[eligible(p)],today:'2027-02-01'}));assert.equal(late.outcome,'Expired');assert.equal(late.available,0);
 const early=one(purchases([file([p])],months,{books:[eligible(p)],today:'2026-12-10'}));assert.equal(early.outcome,'Refer to the Tax Lead','the December return is planned for 20 January, after 10 January');
});
test('a purchase credit note reverses the claim, or lowers what is left to claim',()=>{
 const p=line('P3',1000),c=line('CN1',-400,{document_type:'Credit note',original_invoice:'P3'});
 const f=one(purchases([file([p,c])],[ret('2026-07',{purchases:[p]}),ret('2026-08')]));assert.equal(f.rule,'P07');assert.equal(f.outcome,'Reverse a claim');assert.equal(f.reversal,64);
 const open=purchases([file([p,c])],[ret('2026-07'),ret('2026-08')],{books:[eligible(p)]}).findings;assert.equal(open.find(x=>x.rule==='P01').available,96);assert.equal(open.find(x=>x.rule==='P07').reversal,0);
});
test('a sales credit note missing from the return is checked against its own month',()=>{
 const f=one(sales([file([line('CN2',-100,{document_type:'Credit note',original_invoice:'S1'})])],ret('2026-07')));assert.equal(f.rule,'S06');assert.equal(f.output_vat,0);assert.match(f.action,/original invoice S1/);
});
test('a sale in the return that KRA does not show stays declared',()=>{
 const f=one(sales([file([])],ret('2026-07',{sales:[line('S4',1000)]})));assert.equal(f.rule,'S03');assert.match(f.action,/The declaration stands/);assert.equal(f.output_vat,0);
 assert.deepEqual(sales([],ret('2026-07',{sales:[line('S4',1000)]}),{sectionsSeen:[]}).findings,[],'no file is not proof that KRA has no sale');
});
test('later files keep the first sighting, and a line missing from a partial file is not a cancellation',()=>{
 const a=line('S5',1000),b=line('S6',500),l=snapshotLines([file([a,b],'2026-08-10'),file([{...a,net:1100,vat:176}],'2026-08-27',2)]);
 assert.equal(l.length,2);assert.equal(l[0].first_seen,'2026-08-10');assert.deepEqual(l[0].changed_from,{net:1000,vat:160});assert.equal(l[1].latest,false);
 const f=one(sales([file([a,b],'2026-08-10'),file([{...a,net:1100,vat:176}],'2026-08-27',2)],ret('2026-07',{sales:[a,b]})));assert.equal(f.rule,'S05');assert.equal(f.output_vat,16);
});
test('nothing is ready to claim without evidence, history, a valid PIN and an approved limit',()=>{
 const p=line('P4',1000),both=[ret('2026-07'),ret('2026-08')];
 const none=(r,rule)=>{const f=one(r);assert.equal(f.rule,rule);assert.equal(f.available,0);assert.notEqual(f.outcome,'Claim');return f;};
 none(purchases([file([p])],both),'P03');none(purchases([file([p])],both,{books:[{...p,decision:null}]}),'P03');
 assert.match(none(purchases([file([p])],[ret('2026-08')],{books:[eligible(p)]}),'P09').action,/2026-07/);
 none(purchases([file([p])],[],{books:[eligible(p)]}),'P09');
 none(purchases([file([p])],both,{books:[eligible(p)],rule:null}),'P06');
 for(const party_pin of ['','BAD','P099999999Z'])none(purchases([file([{...p,party_pin}])],both,{books:[eligible({...p,party_pin})]}),'P04');
 none(purchases([file([p])],[ret('2026-07'),ret('2026-08',{confirmed:false})],{books:[eligible(p)]}),'P01');
 none(purchases([file([p])],both,{books:[{...p,decision:'Excluded'}]}),'P05');
 const shared=one(purchases([file([p])],both,{books:[{...p,decision:'Eligible',deductible_percentage:60}]}));assert.equal(shared.rule,'P05');assert.equal(shared.available,96);
});
test('a claim under another category or without a PIN stops a second claim',()=>{
 const p=line('P5',1000);
 for(const claimed of [{...p,vat_category:'8%',vat:80},{...p,party_pin:''}]){const f=one(purchases([file([p])],[ret('2026-07'),ret('2026-08',{purchases:[claimed]})],{books:[eligible(p)]}));assert.equal(f.rule,'P02');assert.equal(f.outcome,'Check the evidence');assert.equal(f.available,0);}
 const other=one(purchases([file([p])],[ret('2026-07'),ret('2026-08',{purchases:[{...p,party_pin:'P000000002B'}]})],{books:[eligible(p)]}));assert.equal(other.outcome,'Claim','another supplier may use the same number');
});
test('the latest amendment is the return that counts, and Nexus claims add up by invoice',()=>{
 const p=line('P6',1000),first=ret('2026-07',{purchases:[p]}),second=ret('2026-07',{amendment_no:1,label:'Amendment 1',purchases:[]});
 assert.equal(effectiveReturn([first,second]).label,'Amendment 1');assert.equal(claimLedger(new Map([['2026-07',effectiveReturn([first,second])]])).size,0);
 const split=[{...p,net:600,vat:96,claimed:96},{...p,net:400,vat:64,claimed:32}],by=new Map([['2026-07',ret('2026-07',{source:'Nexus',sales:null,purchases:split})]]);
 assert.equal([...claimLedger(by).values()][0][0].claimed,12800);
 const dup=new Map([['2026-07',ret('2026-07',{purchases:[p]})],['2026-08',ret('2026-08',{purchases:[p]})]]),r=repeatedClaims(claimLedger(dup),new Set(),filedDetails(dup));assert.equal(r.length,1);assert.equal(r[0].reversal,160);
});
test('a return with totals only is inferred, and the category totals are compared',()=>{
 const filed=ret('2026-07',{source:'Nexus',sales:null,sections:{B:{net:1000,vat:160,lump_net:0,lump_vat:0}}}),r=sales([file([line('S7',1000),line('S8',500)],'2026-08-27')],filed);
 assert(r.findings.every(f=>f.inferred));const t=r.findings.find(f=>f.total);assert.equal(t.net,500);assert.equal(totals(r.findings).output_vat,0);
});
test('a recorded return must add up to the acknowledgment',()=>{
 const parsed={B:{lines:[line('S1',1000)]},F:{lines:[line('P1',500)]}};
 assert.deepEqual(buildReturn({parsed,lumps:{B:{net:100,vat:16}},output_vat:176,input_vat:80}).issues,[]);
 assert.match(buildReturn({parsed,output_vat:176,input_vat:80}).issues[0],/Output VAT does not agree/);
 assert.match(buildReturn({parsed,output_vat:160,input_vat:40}).issues[0],/Input VAT does not agree/);assert.deepEqual(buildReturn({parsed,output_vat:160,input_vat:40,claim_percentage:50}).issues,[]);
});
test('the download is safe to open and says a claim is not filed',()=>{
 const f=one(sales([file([line('S2',1000,{party_name:'=1+1, "x"'})])],ret('2026-07'))),csv=findingsCsv({company_name:'Fictional client',kra_pin:PIN},[f]);
 assert.match(csv,/"'=1\+1, ""x"""/);assert.match(csv,/not filed/);
});
