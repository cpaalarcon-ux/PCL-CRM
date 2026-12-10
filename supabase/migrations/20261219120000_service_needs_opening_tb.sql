-- Partner decision 30 Nov 2026: only ledger-based services need an opening trial balance, and it is checked when posting, not at activation.
alter table erp_private.services add column if not exists needs_opening_tb boolean not null default false;
update erp_private.services set needs_opening_tb = service_code in (
 'TAX-COMP','ACC-BOOK','ACC-REP','ACC-MGMT','AUD-STAT','AUD-GRANT','AUD-INT','AUD-PROJ','AUD-RISK','AUD-VFM','ADV-AUP','ADV-COSRC','RST-ATT','RST-SUS');
comment on column erp_private.services.needs_opening_tb is 'True for ledger-based services: no movement journal posts until the client opening trial balance is posted (unless the client has no opening balances).';
