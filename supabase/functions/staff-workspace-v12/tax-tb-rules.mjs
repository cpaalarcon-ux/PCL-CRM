// Tax to the trial balance (Tax & Returns working area, step 4, 17 Dec 2026). Pure rules.
// The TB already carries VAT from its sources: the sales journal credits 21020 with output VAT, purchases debit 10160 with the claimable
// input VAT and customers' VAT withholding sits in 10170. Accruing the return again would count it twice. So an approved VAT return
// drafts one transfer journal that clears the input VAT and the withholding credit it claimed into 21020, leaving 21020 equal to the
// net VAT the return says is payable (or the credit carried forward). An amended return reverses the earlier transfer and posts its own.
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
export const TRANSFER_SOURCE='Tax return transfer';
export const transferReference=(kind,startsOn,amendmentNo)=>`TAX-${kind}-${String(startsOn).slice(0,7)}${Number(amendmentNo)?`-A${Number(amendmentNo)}`:''}`;

// result: the locked return's result. previous: the posted lines of the transfer this return replaces (amendments only).
export function vatTransferLines({result,reference,previous=[]}){
 const R=result||{},input=cents(R.eligible_input),withheld=cents(R.withholding_credit),out=[];
 const line=(code,dr,cr,description)=>({account_code:code,debit:kes(dr),credit:kes(cr),source_status:'Confirmed',source_reference:reference,description});
 for(const p of previous)out.push(line(p.account_code,cents(p.credit),cents(p.debit),`Reverse earlier transfer ${p.source_reference||''}`.trim()));
 if(input>0){out.push(line('21020',input,0,'Input VAT claimed on the return'),line('10160',0,input,'Input VAT claimed on the return'));}
 if(input<0){out.push(line('10160',-input,0,'Net input VAT credit notes on the return'),line('21020',0,-input,'Net input VAT credit notes on the return'));}
 if(withheld>0){out.push(line('21020',withheld,0,'VAT withheld by customers claimed on the return'),line('10170',0,withheld,'VAT withheld by customers claimed on the return'));}
 const dr=out.reduce((t,x)=>t+cents(x.debit),0),cr=out.reduce((t,x)=>t+cents(x.credit),0);
 return {lines:out,balanced:dr===cr,total:kes(dr),empty:!out.length};
}

// What the TB effect tab shows for a return: the transfer journal (if any), its status, and what posting it does to 21020.
export function tbEffect({kind,status,result,journal,lines}){
 if(kind!=='VAT')return {applies:false,note:'Other returns reach the TB through their own source journals (payroll, withholding, annual tax). Their postings are shown on the ledger.'};
 const R=result||{};
 const proposed=vatTransferLines({result:R,reference:'(draft)'});
 return {applies:true,can_draft:['Locked','Filed'].includes(status)&&!journal&&!proposed.empty,can_post:status==='Filed',
  journal:journal?{journal_id:journal.journal_id,reference:journal.reference,status:journal.status,journal_date:journal.journal_date}:null,
  lines:journal?lines:proposed.lines,net_vat:kes(cents(R.net)),payable:kes(cents(R.payable)),carry_forward:kes(cents(R.carry_forward)),
  note:status==='Filed'?'The return is filed: the transfer can be posted by a Manager or Partner who did not prepare it.':
   ['Locked'].includes(status)?'The return is approved: the transfer can be drafted now and posted once the return is filed.':'The transfer is drafted once the return is approved.'};
}

// KRA penalties and interest (18 Dec 2026). A penalty or interest charge that KRA has raised (iTax ledger, assessment or notice) drafts one
// journal: Dr 65040 penalties and Dr 65045 interest (both added back for income tax), Cr 21618 / 21619 payable. It is posted through the
// ordinary journal review by a different Manager or Partner. The payment later clears 21618 / 21619 through the bank close.
export const PENALTY_SOURCE='Tax penalty';
export const PENALTY_HEADS=Object.freeze(['VAT','PAYE','Income Tax','Withholding Tax','Turnover Tax','Monthly Rental Income','Excise Duty','SEPT','Other']);
export const penaltyReference=(head,month,n)=>`TAX-PEN-${String(head).replace(/[^A-Za-z]/g,'').toUpperCase().slice(0,12)}-${String(month).slice(0,7)}${Number(n)>1?`-${Number(n)}`:''}`;
export function penaltyJournalLines({penalty,interest,reference,head,month}){
 const pc=cents(penalty),ic=cents(interest),out=[],what=`${head} ${String(month).slice(0,7)}`;
 const line=(code,dr,cr,description)=>({account_code:code,debit:kes(dr),credit:kes(cr),source_status:'Confirmed',source_reference:reference,description});
 if(pc<0||ic<0)return {lines:[],balanced:false,total:0,empty:false,problem:'Penalty and interest cannot be negative.'};
 if(pc>0)out.push(line('65040',pc,0,`KRA penalty, ${what}`),line('21618',0,pc,`KRA penalty payable, ${what}`));
 if(ic>0)out.push(line('65045',ic,0,`KRA interest on late tax, ${what}`),line('21619',0,ic,`KRA interest payable, ${what}`));
 const dr=out.reduce((t,x)=>t+cents(x.debit),0),cr=out.reduce((t,x)=>t+cents(x.credit),0);
 return {lines:out,balanced:dr===cr,total:kes(dr),empty:!out.length,problem:''};
}
