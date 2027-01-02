// The areas of work under the Work menu. Every service of the catalogue belongs to one of them, so each area can list its own projects.
// The server's copy is supabase/functions/staff-workspace-v12/work-groups.mjs (a test keeps them equal and checks that no service is left out).
// menu:true is an entry of its own. Tax and audit already have their own pages; their lists of projects are reached from there.
export const WORK_GROUPS=Object.freeze([
 {key:'accounting',title:'Accounting & Reporting',icon:'▥',menu:true,services:['ACC-BOOK','ACC-MGMT','ACC-REP','ACC-CASH']},
 {key:'payroll',title:'Client Payroll',icon:'◫',menu:true,services:['ACC-PAY']},
 {key:'advisory',title:'Advisory & Consulting',icon:'◇',menu:true,services:['ADV-PLAN','ADV-VAL','ADV-REC','ADV-FEAS','ADV-FOR','ADV-GOV','ADV-CTRL','ADV-ITR']},
 {key:'corporate',title:'Corporate Compliance',icon:'◧',menu:true,services:['ADV-BRS','ADV-AML','ADV-LSK']},
 {key:'specialist',title:'Specialist Services',icon:'◆',menu:true,services:['RST-ATT','RST-DER','RST-INS','RST-SUS','RST-TRU']},
 {key:'tax',title:'Tax & Compliance',icon:'%',menu:false,services:['TAX-COMP','TAX-ADV','TAX-DIAG','TAX-EXEMPT','TAX-KRA','TAX-TP']},
 {key:'audit',title:'Audit & Assurance',icon:'✓',menu:false,services:['AUD-STAT','AUD-GRANT','AUD-INT','AUD-PROJ','AUD-RISK','AUD-VFM','ADV-AUP','ADV-COSRC']}
]);
export const workGroup=key=>WORK_GROUPS.find(g=>g.key===key)||null;
export const workGroupOf=code=>WORK_GROUPS.find(g=>g.services.includes(code))?.key||'';
