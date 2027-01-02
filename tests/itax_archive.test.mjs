// The iTax VAT ZIP read once (2 Jan 2027): control totals, blank VAT, self-supply, credit notes and the panel. Fictional data only.
import test from 'node:test';import assert from 'node:assert/strict';import {OWN,X,Y,SUP,sale,buy,itaxZip} from './helpers/itax-zip.mjs';
import {assertArchiveClient,archivePins,matchCredits,readArchive,sectionFile} from '../supabase/functions/staff-workspace-v12/itax-archive-rules.mjs';
import {archiveMembers,readSourceSheet} from '../supabase/functions/staff-workspace-v12/source-reader.mjs';
import {detectImportProfile,salesTotals} from '../supabase/functions/staff-workspace-v12/import-profiles.mjs';
import {classify,coverage,readLine,sectionValues,templateLines} from '../supabase/functions/staff-workspace-v12/etims-week-rules.mjs';
import {readExport} from '../supabase/functions/staff-workspace-v12/etims-week-actions.ts';
import {archiveHtml,zipHtml} from '../staff-etims-week.mjs';
import JSZip from 'jszip';import ExcelJS from 'exceljs';import {unpackItax} from '../supabase/functions/staff-workspace-v12/itax-workbook.mjs';
import {NO_PIN,joinParts,missingParts,partOfLine,partsOf} from '../supabase/functions/staff-workspace-v12/kra-csv-rules.mjs';import {salesFindings,snapshotLines} from '../supabase/functions/staff-workspace-v12/vat-recon-rules.mjs';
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

test('the ZIP is not kept: one workbook holds every line as KRA gave it',async()=>{
 const zip=await itaxZip(),u=await unpackItax(zip,'2-1-2027_VAT.zip',{digest:'a'.repeat(64),strict:true}),again=await unpackItax(zip,'2-1-2027_VAT.zip',{digest:'a'.repeat(64)});
 assert.equal(u.name,`iTax_VAT_${OWN}_2026-12.xlsx`);assert.deepEqual(u.bytes,again.bytes,'the same upload gives the same file, so a retry is recognised');
 assert.deepEqual([u.picked.lines,u.picked.sales.net,u.picked.purchases.net,u.picked.not_copied],[10,1690.1,1870,[`VAT3_Return_${OWN}.xls`]]);
 const before=await archiveMembers(zip,'2-1-2027_VAT.zip'),after=await archiveMembers(u.bytes,u.name);
 assert.deepEqual(after.entries.map(e=>e.rows),before.entries.map(e=>e.rows));assert.ok(after.entries.every(e=>e.name.length<=31));
 const a=readArchive(before.entries,before.kept),b=readArchive(after.entries,after.kept);assert.deepEqual([b.sales,b.purchases,b.files.map(f=>f.part)],[a.sales,a.purchases,a.files.map(f=>f.part)]);
 const book=new ExcelJS.Workbook();await book.xlsx.load(u.bytes);assert.equal(book.worksheets[0].getCell('B2').value,OWN);assert.equal(book.worksheets.length,6,'a spreadsheet program opens it');
 // Anything else in the ZIP is never dropped in silence, and a ZIP that is not from iTax is left alone.
 const mixed=await JSZip.loadAsync(zip);mixed.file('letter.pdf','x');const m=await mixed.generateAsync({type:'uint8array'});
 await assert.rejects(()=>unpackItax(m,'VAT.zip',{strict:true}),/holds other files beside the iTax ones: letter\.pdf/);assert.equal(await unpackItax(m,'VAT.zip'),null);
 const other=new JSZip();other.file('bank.csv','a,b\n1,2\n');assert.equal(await unpackItax(await other.generateAsync({type:'uint8array'}),'bank.zip',{strict:true}),null);
 assert.match(u.picked.message,/^Data picked up: 10 lines for 2026-12 .* Not copied/);
});
test('the parts of a section are one version, and sales without a PIN are one lump sum',()=>{
 const f=(file_name,rows)=>({file_name,rows,csv_text:rows.map(r=>r.join(',')).join('\n')});
 const B=(pin,no,net)=>[pin,'','KRAMW1','02/12/2026','|'+no,'x',String(net),'','',''];
 const x=joinParts({section:'B',month:'2026-12',files:[f('SEC_B_WITH_VAT_PIN1.CSV',[B('P000000002B','1',100)]),f('SEC_B_WITHOUT_PIN1.CSV',[B('','2',40),B('','3',60)]),f('SEC_B_SELF_SUPPLY1.CSV',[])]});
 assert.deepEqual([x.parsed.blocking,x.parsed.totals.net,x.parsed.totals.vat,x.parsed.lines.map(l=>l.line_no)],[[],200,32,[2,3,4]]);
 const parts=partsOf(x.parsed),all={file_name:x.file_name,totals:x.parsed.totals};assert.deepEqual(x.parsed.lines.map(l=>partOfLine(parts,l.line_no)),['With a PIN',NO_PIN,NO_PIN]);
 assert.deepEqual([missingParts(all,{file_name:'SEC_B_WITH_VAT_PIN1.CSV'}),missingParts(all,{file_name:'SEC_B.csv'})],[[NO_PIN],[]]);
 const line=(invoice_no,net,part,o={})=>({invoice_no,party_pin:part===NO_PIN?null:'P000000002B',invoice_date:'2026-12-02',net,vat:net*.16,vat_category:'16%',document_type:net<0?'Credit note':'Invoice',part,no_pin:part===NO_PIN,...o});
 const P='With a PIN',files=[{version:1,uploaded_on:'2027-01-25',parts:[P,NO_PIN],lines:[line('1',100,P),line('2',40,NO_PIN),line('3',60,NO_PIN)]}];
 const run=(lump,fs=files)=>salesFindings({month:'2026-12',lines:snapshotLines(fs),sectionsSeen:['B'],filed:{confirmed:true,filed_on:'2027-01-18',sales:[line('1',100,P)],sections:{B:{net:100+lump,vat:(100+lump)*.16,lump_net:lump,lump_vat:lump*.16}}}});
 assert.deepEqual(run(100).findings,[]);assert.equal(run(100).matched.lines,3);
 assert.deepEqual(run(70).findings.map(y=>[y.rule,y.net,y.vat,y.key]),[['S02',30,4.8,'total:nopin:16%']]);assert.deepEqual(run(130).findings.map(y=>[y.rule,y.net]),[['S03',30]]);
 // A later download without that part does not look like a drop in sales.
 const later=[...files,{version:2,uploaded_on:'2027-02-10',parts:[P],lines:[line('1',100,P)]}];assert.deepEqual(run(100,later).findings,[]);
 assert.deepEqual(snapshotLines([...later,{version:3,uploaded_on:'2027-03-01',parts:[P],lines:[line('1',100,P)]}]).map(l=>[l.latest,!!l.carried]),[[true,false],[false,true],[false,true]]);
 const gone=[...files,{version:2,uploaded_on:'2027-02-10',parts:[P,NO_PIN],lines:[line('1',100,P),line('2',40,NO_PIN)]}];assert.deepEqual(run(40,gone).findings,[],'a part that came again without a line is the newer truth');
});
test('the screen asks to delete the ZIP only when all of it is in, and always names the time',()=>{
 const esc=s=>String(s??''),z={file_name:'VAT.zip',delete_at:'2027-01-02T23:04:00Z',deleted_at:null},at=/deletes itself on 3 Jan 2027, 02:04, exactly 12 hours after the upload/;
 const some=zipHtml({zip:{...z,purchases_left:3,all_in:false},sales_in:false},esc);assert.match(some,/Still to add from this file:<\/b> 3 purchase lines and the sales\. The upload template in step 5 holds only the lines that are not in Nexus yet/);assert.match(some,at);assert.doesNotMatch(some,/ewZipDelete/);
 const all=zipHtml({zip:{...z,purchases_left:0,all_in:true},sales_in:true},esc);assert.match(all,/All the data of this iTax ZIP has been picked up\.<\/b> Confirm that the ZIP can be deleted/);assert.match(all,at);assert.match(all,/ewZipDelete/);
 assert.match(zipHtml({zip:{...z,deleted_at:z.delete_at}},esc),/was deleted on 3 Jan 2027, 02:04, 12 hours after the upload/);assert.equal(zipHtml({},esc),'');
});
