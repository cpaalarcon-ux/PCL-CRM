// The iTax VAT ZIP read once (2 Jan 2027): control totals, blank VAT, self-supply, credit notes and the panel. Fictional data only.
import test from 'node:test';import assert from 'node:assert/strict';import {OWN,X,Y,SUP,sale,buy,itaxZip} from './helpers/itax-zip.mjs';
import {assertArchiveClient,archivePins,matchCredits,readArchive,sectionFile} from '../supabase/functions/staff-workspace-v12/itax-archive-rules.mjs';
import {archiveMembers,readSourceSheet} from '../supabase/functions/staff-workspace-v12/source-reader.mjs';
import {detectImportProfile,salesTotals} from '../supabase/functions/staff-workspace-v12/import-profiles.mjs';
import {classify,coverage,readLine,sectionValues,templateLines} from '../supabase/functions/staff-workspace-v12/etims-week-rules.mjs';
import {readExport} from '../supabase/functions/staff-workspace-v12/etims-week-actions.ts';
import {archiveHtml} from '../staff-etims-week.mjs';
const open=async(pin,x)=>{const m=await archiveMembers(await itaxZip(pin,x),`2-1-2027_${OWN}_VAT.zip`);return {...m,a:readArchive(m.entries,m.kept)};};
test('the ZIP is read whole: every file, signed totals once, and what is not there',async()=>{
 const {a}=await open();
 assert.deepEqual([a.month,a.sales.lines,a.sales.positive,a.sales.credits,a.sales.net],['2026-12',6,1840.1,-150,1690.1]);
 assert.deepEqual([a.purchases.lines,a.purchases.net,a.purchases.by_rate.map(r=>[r.rate,r.net])],[4,1870,[['16%',1770],['8%',100]]]);
 assert.deepEqual([a.sales.self_supply.net,a.vat_blank,a.files.length,a.kept],[40,10,5,[`VAT3_Return_${OWN}.xls`]]);
 assert.ok(a.absent.some(s=>/zero-rated sales/.test(s)),'a missing section is said, not taken as nil');
 assert.equal(sectionFile('x / SEC_B_WITHOUT_PIN_AND_NON-VAT_PIN1.CSV').part,'No PIN, or not registered for VAT');assert.equal(readArchive([{name:'bank.csv',rows:[['a']]}]),null);
 const odd=await open(OWN,{'SEC_K_ADVANCE.CSV':['1,2'],'SEC_B_WITH_VAT_PIN1.CSV':[sale(X,'001','02/12/2026','1.00'),sale(X,'001','02/12/2026','1.00'),sale(X,'001','02/12/2026','9.00')]});
 assert.equal(odd.a.files.find(f=>f.section==='K').read,false);assert.deepEqual(odd.a.sales.repeated,{same:1,different:1});
});
test('a file of another client is refused; a file that names nobody is not',()=>{
 const names=[`2-1-2027_${X}_VAT.zip`,`z / VAT3_Return_${X}.xls`];assert.deepEqual(archivePins(names),[X]);
 assert.throws(()=>assertArchiveClient(names,OWN),/is for KRA PIN P000000002B, but this client is P000000001A/);assertArchiveClient(names,X.toLowerCase());assertArchiveClient(['december.zip / SEC_B_X.CSV'],OWN);
});
test('a credit note matches on number, date, PIN, rate and what is left; earlier records count',async()=>{
 const {a}=await open(),find=(r,no)=>r.list.find(x=>x.invoice===no);let r=matchCredits(a.lines);
 assert.deepEqual([r.sales,r.purchases],[{matched:1,check:1,missing:0},{matched:1,check:0,missing:1}]);assert.match(find(r,'005').reason,/names customer P000000003C, the credit note names none/);
 const old={side:'Purchases',ref:'|old-9',date:'2026-11-20',pin:SUP,rate:'16%',net:100,credited:0};
 assert.equal(find(matchCredits(a.lines,[old]),'A-3').status,'Matched');assert.match(find(matchCredits(a.lines,[{...old,credited:80}]),'A-3').reason,/more than what is left/);
 assert.match(find(matchCredits(a.lines,[{...old,date:'2026-11-21'}]),'A-3').reason,/dated 2026-11-21/);assert.match(find(matchCredits(a.lines,[{...old,rate:'8%'}]),'A-3').reason,/at 8%/);
 assert.equal(find(matchCredits(a.lines,[{...old,pin:X}]),'A-3').status,'Check');assert.match(find(matchCredits(a.lines,[old,{...old}]),'A-3').reason,/More than one/);
 const twice=[...a.lines,...a.lines.filter(l=>l.ref==='A-2').map(l=>({...l,ref:'A-9',net:-1900}))];assert.match(find(matchCredits(twice),'A-9').reason,/more than what is left/,'credit notes add up against one invoice');
});
test('sales are taken at 100% of the value before VAT, credit notes once, and the VAT is marked as calculated',async()=>{
 const bytes=await itaxZip(),first=await readSourceSheet(bytes,'x.zip'),sheets=[];
 for(const s of first.sheets.filter(s=>!s.unsupported)){const {sheet}=await readSourceSheet(bytes,'x.zip',s.name),profile=detectImportProfile(sheet);if(profile?.dataset==='Sales')sheets.push({sheet,profile});}
 const r=salesTotals(sheets,'2026-12-01','2026-12-31'),g=r.groups.find(x=>x.vat_category==='16%');
 assert.deepEqual([r.issues,g.net,g.credit_net,r.vat_calculated,r.vat_lines_calculated,r.self_supply.net],[[],1690.1,150,true,6,40]);assert.match(r.vat_basis,/blank on 6 lines/);
});
test('a purchase with a blank VAT goes into the template with the cell left blank, never as KRA\'s own figure',async()=>{
 const l=readLine({sheet:'s',source_row:1,values:sectionValues(buy(SUP,'S','A-1','02/12/2026','1000.03').split(','),{party_pin:2,party:3,date:4,invoice:5,description:6,amount:8,vat:9,original_invoice:10,original_invoice_date:11}),rate:'16%'});
 assert.deepEqual([l.problem,l.vat,l.vat_calculated,l.band],[null,16000,true,'16%']);
 const lines=await readExport(await itaxZip(),'x.zip',OWN);assert.equal(lines.filter(x=>x.problem).length,0);
 const list=classify({lines,recorded:[],window:{start:'2026-12-01',end:'2026-12-31',month_start:'2026-12-01'}}),t=templateLines(list,{},false,()=>({level:'None',code:null,routing:null,reason:'New'}));
 assert.equal(t.lines,4);assert.equal(t.sheets['16%'][0]['VAT AMOUNT'],null);assert.match(t.sheets['16%'][0]['NEXUS NOTE'],/VAT not in the KRA file/);assert.equal(coverage(list,[]).to_import.vat_calculated,4);
 const own=await readExport(await itaxZip(OWN,{'SEC_F_WITH_VAT_PIN1.CSV':[buy(OWN,'Self','006','07/12/2026','40.00')]}),'x.zip',OWN);assert.match(own.find(x=>x.pin===OWN).problem,/self-supply/);
});
test('the panel shows the totals, offers the sales once and escapes what the file says',async()=>{
 const {a}=await open(),{lines,...shown}=a,c=matchCredits(lines),bad=c.list.filter(x=>x.status!=='Matched').map(x=>({...x,party:'<img>'}));
 const x={...shown,month_over:true,sales_recorded:[],credits:{sales:c.sales,purchases:c.purchases,open:bad,open_count:bad.length}},esc=s=>String(s??'').replace(/</g,'&lt;'),html=archiveHtml(x,esc,{canAddSales:true});
 for(const re of [/1,690\.10/,/id="ewSales"/,/2 of 4 find their invoice/,/not a nil return/,/self-supply/i,/does not prove/])assert.match(html,re);assert.doesNotMatch(html,/<img>/);
 assert.doesNotMatch(archiveHtml({...x,month_over:false},esc,{canAddSales:true}),/id="ewSales"/);assert.match(archiveHtml({...x,sales_recorded:['Draft']},esc,{canAddSales:true}),/already has a draft/);assert.equal(archiveHtml(null,esc),'');
});
