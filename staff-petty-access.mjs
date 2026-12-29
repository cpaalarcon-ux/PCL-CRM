// A person who holds a petty cash float but has no Finance & Billing area sees one finance page: Petty cash, for their own float.
// The server sets petty_custodian and checks every request again; this only decides what the menu and the page show.
export const pettyCashOnly=me=>me?.petty_custodian===true&&!me.allowed_areas?.includes('billing_wip')&&!me.restricted_rights?.includes('pettycash.view');
export const PETTY_CASH_PAGE=Object.freeze({view:'finance',title:'Petty cash',icon:'£'});
