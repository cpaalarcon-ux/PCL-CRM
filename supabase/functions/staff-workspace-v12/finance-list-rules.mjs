// What a Finance list may be asked for. Anything else is refused, so a request can never add a column, an order or a state of its own.
// A view is a way to look at the same records. Choosing one never changes a record.
import {choice,fail} from './validation.mjs';
import {day} from './suite-rules.mjs';
export const LIST_VIEWS=Object.freeze({
 invoices:['all','outstanding','overdue','paid','draft','unpaid','part_paid','pending','recurring','not_due','no_due_date','part_credited','fully_credited','cancelled'],
 credit_notes:['all','draft','submitted','issued','void'],
 receipts:['all','received','reversed'],
 advances:['all','left','part_used','used'],
 advance_movements:['all','refund','transfer'],
 recurring_fees:['all','active','due','paused','ended','cancelled'],
 project_budgets:['all'],
});
export const LIST_SORTS=Object.freeze({
 invoices:['newest','oldest','due','balance','total','client'],
 credit_notes:['newest','oldest','amount','client'],receipts:['newest','oldest','amount','client'],advances:['newest','oldest','amount','client'],
 advance_movements:['newest','oldest','amount'],recurring_fees:['newest','oldest','amount','client'],project_budgets:['newest','oldest','amount','client'],
});
export const LIST_SIZES=Object.freeze([25,50,100]),EXPORT_LIMIT=20000;
export const DATE_BASIS=Object.freeze(['record','due']),BILLING_TYPES=Object.freeze(['Recurring','One-off','Not recorded']),SOURCES=Object.freeze(['Nexus','Previous system']);
export const emptyList=Object.freeze({view:'all',sort:'newest',size:25,from:null,to:null,basis:'record',billing:null,source:null});
export function listFilters(register,raw){
 if(!Object.hasOwn(LIST_VIEWS,register))fail(400,'Unknown Finance list.');
 if(raw==null)return {...emptyList};
 if(typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!Object.hasOwn(emptyList,k)))fail(400,'Invalid list filter.');
 const invoices=register==='invoices',sourced=invoices||['credit_notes','receipts'].includes(register);
 const from=raw.from?day(raw.from):null,to=raw.to?day(raw.to):null;
 if(from&&to&&to<from)fail(400,'The end date must be on or after the start date.');
 if(!invoices&&(raw.billing||raw.basis&&raw.basis!=='record')||!sourced&&raw.source)fail(400,'This list does not have that filter.');
 return {view:choice(raw.view??'all',LIST_VIEWS[register]),sort:choice(raw.sort??'newest',LIST_SORTS[register]),size:choice(raw.size??25,LIST_SIZES),from,to,
  basis:choice(raw.basis??'record',DATE_BASIS),billing:raw.billing?choice(raw.billing,BILLING_TYPES):null,source:raw.source?choice(raw.source,SOURCES):null};
}
