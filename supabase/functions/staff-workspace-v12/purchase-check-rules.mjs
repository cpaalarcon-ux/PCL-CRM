// What a purchase line still needs before a final client report can rely on it. Draft reports and statutory filing are never stopped by this check.
const lines=n=>`${n.toLocaleString('en-US')} purchase line${n===1?'':'s'}`;
// facts: {unconfirmed,no_vat,pending,generic}
//  unconfirmed: VAT treatment neither known from the file nor decided by a reviewer; no_vat: those of them whose file gave no VAT amount
//  pending: credit notes waiting for their original invoice; generic: descriptions such as "ETIMS/TIMS purchases"
export function purchaseCheck(facts){
 const n=k=>Math.max(0,Math.trunc(Number(facts?.[k])||0)),unconfirmed=n('unconfirmed'),noVat=n('no_vat'),pending=n('pending'),generic=n('generic'),blocking=[],warnings=[];
 if(unconfirmed)blocking.push(`${lines(unconfirmed)} ${unconfirmed===1?'has':'have'} unconfirmed VAT${noVat?` (${noVat.toLocaleString('en-US')} with no VAT amount in the file)`:''}. Upload the corrected file, or have a reviewer decide the VAT treatment of each line.`);
 if(pending)blocking.push(`${pending.toLocaleString('en-US')} credit note(s) still need their original invoice details.`);
 if(generic)warnings.push(`${lines(generic)} ${generic===1?'is':'are'} described only as eTIMS or TIMS purchases. Say what was bought where the account depends on it. This does not stop the report.`);
 return {ok:!blocking.length,blocking,warnings,detail:blocking.join(' ')};
}
