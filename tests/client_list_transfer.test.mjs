import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {listCsv,readListKeys} from '../staff-list-transfer.mjs';
import {listPdfDefinition} from '../staff-list-pdf.mjs';
import {filterTasks,fullTaskDetail,taskRow} from '../staff-setup-tasks.mjs';

test('the browser PDF renderer writes a complete multipage report with repeating headers',async()=>{
 const require=createRequire(import.meta.url);
 const renderer=require('../vendor/pdfmake-0.2.20.min.js');
 renderer.addVirtualFileSystem(require('../vendor/pdfmake-0.2.20-fonts.js'));
 const options={title:'Set-up to-do list',headers:['Client','Details','Items','Client ID'],
  rows:Array.from({length:189},(_,i)=>['Client '+(i+1),'Ownership, registration and year-end',1,'private-'+i]),importColumn:'Client ID'};
 const definition=listPdfDefinition(options);
 const table=definition.content[2].table;
 assert.equal(table.headerRows,1);
 assert.equal(table.body.length,190);
 assert.deepEqual(table.body[0].map(c=>c.text),['Client','Details','Items']);
 assert.deepEqual(table.body[189].map(c=>c.text),['Client 189','Ownership, registration and year-end','1']);
 const pdf=await new Promise(resolve=>renderer.createPdf(definition).getBuffer(resolve));
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.match(pdf.toString('latin1'),/\/Type \/Pages\s+\/Count [2-9]\d*/);
 assert.match(pdf.toString('latin1'),/%%EOF\s*$/);
});

test('the queue can expand, find and export items omitted from the short description',()=>{
 const task={kind:'section_prepare',who:'Preparer',company_name:'A Client',title:'Set-up sections to finish',
  detail:'Identity, ownership, contacts and 1 more',items:['Identity','Ownership','Contacts','Sector & <activity>'].map(label=>({label})),count:4};
 assert.deepEqual(filterTasks([task],{search:'client sector',who:'Preparer'}),[task]);
 assert.match(taskRow(task),/<details>.*Sector &amp; &lt;activity&gt;/);
 assert.equal(fullTaskDetail(task),'Identity, Ownership, Contacts, Sector & <activity>');
 assert.equal(fullTaskDetail({kind:'chart_review',detail:'Requires a different reviewer',items:[{label:'Chart of Accounts'}]}),'Requires a different reviewer');
});

test('setup list references round trip through Excel-compatible CSV',()=>{
 const csv=listCsv(['Client','Details','Client ID'],[
  ['A "quoted", client','One\r\nTwo','abc'],
  ['Repeated client','','abc'],
  ['Another','', 'def']
 ]);
 assert.ok(csv.startsWith('\uFEFF'));
 assert.deepEqual(readListKeys(csv,'Client ID'),['abc','def']);
 assert.deepEqual(readListKeys('Client,Review reference\nClient A,id|tax','Review reference'),['id|tax']);
});

test('imports reject broken CSV, missing references and files from a different list',()=>{
 assert.throws(()=>readListKeys('Client,Client ID\n"broken",bad"','Client ID'),/invalid row/);
 assert.throws(()=>readListKeys('Client,Client ID\nAlpha,','Client ID'),/original reference/);
 assert.throws(()=>readListKeys('Client,Review reference\nAlpha,abc','Client ID'),/exported from this list/);
 assert.throws(()=>readListKeys('Client,Client ID\n,\n','Client ID'),/at least one row/);
});

test('spreadsheet export writes untrusted text as inert text',()=>{
 const csv=listCsv(['Client','Comment','Count'],[['  =1+1','\t@SUM(A1)',-1]]);
 assert.ok(csv.includes('"\'  =1+1","\'\t@SUM(A1)","-1"'));
});
