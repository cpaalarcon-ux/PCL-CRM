// Partner decision 30 Nov 2026. Activation no longer needs the opening TB; posting does, for ledger-based services only.
export const OPENING_TB_MESSAGE='Opening Trial Balance required before posting transactions for this service.';
export const NO_OPENING_BALANCES='No opening balances';
export const LEDGER_FREE_KINDS=['Opening','Year close'];
// Returns true when posting must be blocked.
export function openingTbBlocks({needsOpeningTb,clientStatus,openingPosted,kind}){
 if(LEDGER_FREE_KINDS.includes(kind))return false;
 if(!needsOpeningTb)return false;
 if(clientStatus===NO_OPENING_BALANCES)return false;
 return !openingPosted;
}
