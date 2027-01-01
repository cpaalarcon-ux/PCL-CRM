import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {JSDOM} from 'jsdom';
// The real page, so a name that is not on it fails here. The form once looked for a heading that only the test pages had.
const dom=new JSDOM(fs.readFileSync(new URL('../staff-pilot.html',import.meta.url),'utf8'),{url:'https://example.test/'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,Event:dom.window.Event,FormData:dom.window.FormData});
const {createImprovementUI}=await import('../staff-improvements.mjs');const {stockUseFor,stockCompareHtml}=await import('../staff-stock-policy.mjs');
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=(n,l,v='',t='text',x='')=>`<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`,select=(n,l,items,v='',blank='Choose…')=>`<label>${l}<select name="${n}"><option value="">${blank}</option>${items.map(i=>Array.isArray(i)?i:[i,i]).map(([k,t])=>`<option value="${esc(k)}"${k===v?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const form=(h,l='Save')=>`<form id="editForm">${h}<button type="submit">${l}</button></form>`;
let submit=null,role='PARTNER',record;const errors=[],calls=[];
const modal=(t,h,s)=>{$('#editorTitle').textContent=t;$('#editorBody').innerHTML=h;submit=s;};
const W={activity_id:'w',activity_name:'Wholesale',activity_code:'wholesale',pack_code:'Wholesale',effective_from:'2026-01-01'},C={activity_id:'c',activity_name:'Construction',activity_code:'construction',pack_code:'Construction',effective_from:'2026-01-01'};
const policy=(a,m,c)=>({policy_id:a+'1',activity_id:a,inventory_method:m,count_frequency:c,variance_threshold:'250.00',effective_from:'2026-01-01'});
createImprovementUI({$,esc,field,select,form,modal,notice:(m,bad)=>{if(bad)errors.push(m);},shortDate:v=>String(v).slice(0,10),today:()=>'2027-01-01',projectName:()=>'',data:()=>({me:{staff_id:'m',category_code:role},clients:[],projects:[],documents:[],staff:[],firms:[]}),request:async p=>{calls.push(p);return record;},rights:()=>true});
const open=async r=>{record={client:{client_id:r.id,company_name:'Mlima Traders'},policies:[],stock_categories:[],stock_policy_block_dates:[],...r};errors.length=0;const b=document.createElement('button');b.dataset.v3='stock-policy';b.dataset.id=r.id;document.body.append(b);b.click();await new Promise(x=>setTimeout(x,20));assert.deepEqual(errors,[]);return $('#editForm');};
const change=(el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));};

test('saved stock settings open with their own values, and a change is shown beside them',async()=>{
 const f=await open({id:'1',activities:[W],policies:[policy('w','Perpetual','Weekly')],stock_categories:[{activity_id:'w',inventory_use:'Goods for resale',stock_class:'Seed'}]});
 assert.equal($('#editorTitle').textContent,'Change stock settings');
 assert.equal(f.elements.inventory_method.value,'Perpetual');assert.equal(f.elements.count_frequency.value,'Weekly');assert.equal(f.elements.variance_threshold.value,'250.00');assert.equal(f.elements.inventory_use.value,'Goods for resale');
 assert.match($('#stockSavedCategories').textContent,/Seed \(Goods for resale\)/);assert.equal(f.elements.stock_categories.required,false);
 assert.equal($('#stockCompare').hidden,false);assert.match($('#stockCompare').textContent,/Perpetual/);assert.equal($('#stockCompare').querySelectorAll('td b').length,1,'only the date differs');
 change(f.elements.inventory_method,'Periodic');assert.match($('#stockCompare').querySelector('tbody tr').textContent,/PerpetualPeriodic/);
 assert.equal(f.querySelector('[type=submit]').disabled,false);await submit(new FormData(f));assert.equal(calls.at(-1).action,'v3_stock_policy_add');assert.equal(calls.at(-1).inventory_method,'Periodic');
});
test('a Manager sees the saved settings and is told a Partner must change them',async()=>{
 role='MANAGER';const f=await open({id:'2',activities:[W],policies:[policy('w','Perpetual','Weekly')]});role='PARTNER';
 assert.equal(f.querySelector('[type=submit]').disabled,true);assert.match($('#stockStartHelp').textContent,/A Partner must save/);
});
test('each activity shows its own settings; the first set-up asks for a category',async()=>{
 const f=await open({id:'3',activities:[W,C],policies:[policy('w','Periodic','Monthly')],stock_categories:[{activity_id:'w',inventory_use:'Goods for resale',stock_class:'Seed'}]});
 change(f.elements.activity_id,'w');assert.equal(f.elements.inventory_method.value,'Periodic');
 change(f.elements.activity_id,'c');assert.equal(f.elements.inventory_method.value,'');assert.equal($('#editorTitle').textContent,'Set up stock');assert.equal($('#stockCompare').hidden,true);assert.equal(f.elements.inventory_use.value,'Construction raw materials');assert.equal(f.elements.stock_categories.required,true);
});
test('a use is never guessed when the saved categories differ',()=>{
 assert.equal(stockUseFor([{activity_id:'w',inventory_use:'Goods for resale'},{activity_id:null,inventory_use:'Other inventory'}],W),'');
 assert.doesNotMatch(stockCompareHtml({inventory_method:'<b>x'},{},{esc,shortDate:String}),/<b>x/);
});
