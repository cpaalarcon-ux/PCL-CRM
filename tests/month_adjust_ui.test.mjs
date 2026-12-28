import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {createMonthJournalsUI}=await import('../staff-month-journals.mjs');const {risksSection}=await import('../staff-month-adjust.mjs');const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const {canUseAction}=await import('../staff-action-rights.mjs');
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),esc=s=>String(s??'').replace(/</g,'&lt;'),more=createMonthJournalsUI({esc})._test.more;
const ACTIONS=['month_adjust_read','month_adjust_save','month_adjust_stop','month_adjust_template','month_adjust_upload','month_correct_read','month_correct_request','month_correct_decide','month_risk_answer'];
test('every action is in the accounting area, listed in both rights copies and called by the server',()=>{
 const server=rd('supabase/functions/staff-workspace-v12/month-adjust-actions.ts');
 for(const a of ACTIONS){assert.equal(areaForStaffAction(a),'projects',a);assert.match(rd('staff-action-rights.mjs'),new RegExp("'"+a+"'"));assert.match(server,new RegExp("'"+a+"'"));}
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd('supabase/functions/staff-workspace-v12/'+f));
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/monthAdjustAction\(tx,a,p\)/);assert.equal(canUseAction(['linecorrect.review'],{action:'month_correct_decide'}),false);
});
test('high-risk items: the reason box is for a Manager or Partner, and nothing shows without an item',()=>{
 const x={key:'k',kind:'Unusual supplier',detail:'<b>New</b>',reason:null};assert.equal(risksSection({risks:[]},esc),'');
 assert.match(risksSection({risks:[x],can_answer:true},esc),/data-mj-risk="0"/);const other=risksSection({risks:[x],can_answer:false},esc);assert.doesNotMatch(other,/<form/);assert.match(other,/&lt;b>New/);assert.match(risksSection({risks:[{...x,reason:'Seen',given_by:'M'}],can_answer:true},esc),/Each item has a written reason/);
});
const V={month:'2027-01',accounts:[{code:'20010',name:'Accrued'}],templates:[{key:'Accrued expense',amount:'Amount each month',credit:'20010',reverse:true,about:'a'},{key:'Prepayment',amount:'Total',spread:true,about:'b'}],plans:[{plan_id:'p',template:'Accrued expense',title:'Audit',amount:5,debit_account:'63010',credit_account:'20010',first_month:'2027-01',last_month:null,reverse_next_month:true,evidence:'e',status:'Active',entry:{state:'Ready',amount:5},reversal:null}]};
test('adjustments: the form follows the type, and a file with a wrong row cannot be saved',()=>{
 const h=more.adjustPane({adjust:V,form:{template:'Accrued expense'}});assert.match(h,/20010 Accrued/);assert.match(h,/name="reverse" checked/);assert.match(h,/Ready to draft/);assert.doesNotMatch(more.adjustPane({adjust:V,form:{template:'Prepayment'}}),/name="reverse"/);
 const c=bad=>more.adjustPane({adjust:V,checked:{file_name:'a.xlsx',bad,checked:[{row:3,title:'x',template:'t',amount:1,first_month:'2027-01',issues:bad?['Wrong']:[]}]}});assert.match(c(0),/data-mj-upload-save/);assert.doesNotMatch(c(1),/data-mj-upload-save/);
});
test('corrections: before and after are shown, and only another person gets the approve button',()=>{
 const c={correction_id:'c',dataset:'Purchases',invoice:'I1',party:'S',before:{amount:100},after:{amount:1000},reason:'typed wrong',status:'Waiting',requested_name:'A',requested_at:'2027-01-05',can_decide:true,can_withdraw:false},v={search:'I1',labels:{amount:'Net amount'},rates:['16%'],lines:[{row_id:'r',dataset:'Purchases',values:{invoice:'I1',amount:100},fields:['amount'],refusal:'Posted',where:'x, row 2'}],corrections:[c]};
 const h=more.correctPane({correct:v});assert.match(h,/<s>100\.00<\/s> → <strong>1,000\.00/);assert.match(h,/value="approve"/);assert.doesNotMatch(h,/data-mj-line-open/);
 const own=more.correctPane({correct:{...v,corrections:[{...c,can_decide:false,can_withdraw:true}]}});assert.doesNotMatch(own,/value="approve"/);assert.match(own,/data-mj-withdraw/);assert.match(more.correctPane({correct:v,line:'r'}),/Ask for approval/);
});
