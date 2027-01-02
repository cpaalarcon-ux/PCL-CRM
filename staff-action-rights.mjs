// Staff-level switches narrow existing API access. Area, role, record scope and
// workflow checks still run independently. Keep the browser and Edge copies identical.
const leaders=['PARTNER','MANAGER'];
const staff=[...leaders,'SUPERVISOR','ASSISTANT'];
const team=[...staff,'INTERN'];
const office=[...team,'ADMIN'];
const partner=['PARTNER'];
const key=(group,operation)=>group+'.'+operation;

const groups=[
 ['invoice','billing_wip','Invoices',leaders,{
  view:['invoice_pdf','billing_by_task','invoice_event_record','billing_invoice_account'], create:['invoice_save','invoice_line_suggest'], edit:['invoice_edit','billing_attachment_add'],
  submit:['invoice_submit'], review:['invoice_check','invoice_narration'], post:['invoice_post'], void:['invoice_void'], etims:['invoice_etims_record'], reset:['invoice_reset_to_draft'], writeoff:['invoice_write_off','invoice_write_off_reverse'],
 }, {writeoff:['PARTNER']}],
 ['creditnote','billing_wip','Credit notes on firm invoices',leaders,{
  view:['credit_note_pdf'], create:['credit_note_save'], submit:['credit_note_submit'], approve:['credit_note_issue','credit_note_return','credit_note_narration'], void:['credit_note_void'], etims:['credit_note_etims_record'],
 },{approve:['PARTNER','MANAGER'],void:['PARTNER']}],
 ['receipt','billing_wip','Receipts and advances',leaders,{
  view:['billing_client_accounts','billing_client_account','billing_receipt_read','billing_receipt_pdf','billing_requests'], create:['payment_add','advance_receive','billing_receipt_add','billing_receipt_options','billing_withholding_add'], apply:['advance_apply','billing_credit_apply'],
  approve:['billing_request_decide','billing_withholding_decide'], reverse:['payment_reverse','billing_receipt_reverse','billing_withholding_reverse'], move:['advance_refund','advance_transfer'],
 }],
 ['fee','billing_wip','Recurring fees',leaders,{view:[],create:['fee_schedule_add'],edit:['fee_schedule_state'],generate:['fee_schedule_generate_due']},{create:partner}],
 ['wip','billing_wip','Budgets and WIP',leaders,{view:['wip_report','client_card_wip','metrics_wip','metrics_realization','metrics_summary','budget_board','budget_read','productivity_read','fee_task_read'],create:['budget_save','budget_waive','fee_task_line','fee_task_people'],approve:['budget_decide','fee_task_check'],edit:['staff_rate_add','budget_standard_set']},{edit:partner}],
 ['statement','billing_wip','Statements',leaders,{view:['statement']}],
 ['billingreport','billing_wip','Billing reports',leaders,{view:['billing_dashboard','billing_report'],export:['billing_report_export']}],
 ['collection','billing_wip','Debt collection',leaders,{view:['billing_collections','billing_follow_ups'],create:['billing_follow_up_add','billing_reminder_prepare']}],
 ['billingsetup','billing_wip','Billing settings',leaders,{view:['billing_settings'],edit:['billing_account_add','billing_account_state']},{edit:partner}],
 ['pettycash','billing_wip','Petty cash and firm costs',leaders,{view:['petty_cash_overview','petty_cash_costs'],create:['petty_cash_float_open','firm_expense_add','petty_cash_topup_request','petty_cash_count_add','petty_cash_plan_add','petty_cash_plan_change','petty_cash_plan_pay','petty_cash_plan_skip','petty_cash_budget_change','petty_cash_budget_state','petty_cash_box_pay','petty_cash_box_count','petty_cash_box_receive','petty_cash_box_review'],approve:['firm_expense_decide','petty_cash_topup_decide','petty_cash_budget_decide','petty_cash_box_decide','petty_cash_box_open','petty_cash_box_lock','petty_cash_box_settle','petty_cash_box_settle_reverse'],reverse:['firm_expense_reverse','petty_cash_box_reverse'],close:['petty_cash_float_close','petty_cash_box_close']},{approve:partner,close:partner}],
 ['priorbilling','billing_wip','Billing from the previous system',leaders,{view:['prior_billing_batches','prior_billing_client','prior_billing_pdf','prior_billing_list','billing_prior_accounts','billing_prior_compare'],create:['prior_billing_stage','prior_receipt_add','billing_prior_correct','billing_prior_reconcile','billing_prior_reopen'],approve:['prior_billing_decide'],reverse:['prior_receipt_reverse']},{approve:['PARTNER']}],
 ['paymentref','billing_wip','Payment references from the previous system',leaders,{view:['payment_ref_list','payment_ref_read','payment_ref_notices'],export:['payment_ref_export'],create:['payment_ref_template','payment_ref_upload'],edit:['payment_ref_correct'],notify:['payment_ref_notice_options','payment_ref_notice_schedule','payment_ref_notice_decide']}],
 ['journal','projects','Journals and opening balances',staff,{
  view:['month_journals_read','month_pack_read','ledger_journal_read','ledger_account_read','ledger_year_close_read','record_comment_list','ledger_evidence_read'],
  create:['ledger_journal_save','ledger_year_close_prepare','record_comment_add','ledger_evidence_add','ledger_evidence_withdraw','ledger_opening_propose','ledger_import_commit','ledger_generate_sources','month_journals_draft','ledger_period_import_create','ledger_payroll_create','ledger_payroll_journal_create','ledger_depreciation_create','ledger_stock_propose','ledger_withholding_create','ledger_tax_transfer_create','ledger_tax_penalty_create','ledger_supplier_build'],
  edit:['ledger_journal_metadata','ledger_journal_line_fix','ledger_journal_refresh'], submit:['ledger_journal_submit','month_journals_submit'],
  review:['ledger_journal_check'],post:['ledger_journal_review'],reverse:['ledger_reverse','sales_amend_prepare','sales_legacy_prepare'],
 },{review:[...leaders,'SUPERVISOR'],post:leaders,reverse:leaders}],
 ['client','clients','Client records',staff,{view:['client_register_page'],create:['client_save','client_master_import'],edit:['client_classify_save','v3_identity_save']}],
 ['onboardbatch','clients','Client onboarding batches (MLRO template)',staff,{view:['onboarding_batch_read','onboarding_batch_pdf'],create:['onboarding_template_propose'],review:['onboarding_batch_check'],mlro:['onboarding_batch_checks_save','onboarding_batch_ratings_save','onboarding_batch_accept','onboarding_batch_sign']},{review:[...leaders,'SUPERVISOR'],mlro:[...leaders,'SUPERVISOR']}],
 ['clientvault','clients','KRA credential vault',staff,{view:['client_vault_list','client_vault_reveal'],edit:['client_vault_update','client_vault_permissions']},{edit:leaders}],
 ['clientpipeline','clients','Client set-up status',leaders,{view:['client_setup_pipeline_read'],edit:[]}],
 ['setupevidence','clients','Onboarding approval evidence register',leaders,{view:['client_setup_evidence_list','client_setup_evidence_candidates','client_setup_evidence_preview'],review:['client_setup_evidence_record']}],
 ['clientonboard','clients','Client onboarding allocation',leaders,{view:['client_onboarding_alloc_read','client_onboarding_alloc_clients'],edit:['client_onboarding_alloc_assign','client_onboarding_alloc_remove','client_onboarding_alloc_move']}],
 ['setupassign','clients','Client setup assignments',staff,{view:['client_setup_assignments_read'],create:['client_setup_assignments_open'],edit:['client_setup_assignment_progress']},{create:leaders}],
 ['clientteam','clients','Client team',staff,{view:['client_team_read','client_team_defaults'],edit:['client_team_add','client_team_end','client_team_handover']},{edit:leaders}],
 ['contacts','clients','Client contacts',staff,{view:['contact_index_list'],create:['contact_save'],edit:['contact_index_archive','contact_index_restore'],review:['contact_index_decide']},{edit:leaders,review:leaders}],
 ['library','documents','Shared library',team,{view:['library_list','library_open','library_page','library_print','library_download'],create:['library_options','library_recipients','library_save','library_upload','library_submit','library_cancel'],
  review:['library_return','library_publish'],edit:['library_history','library_withdraw','library_archive','library_owner'],grant:['library_readers','library_hold','library_grant','library_grant_end']},{create:leaders,review:leaders,edit:leaders,grant:['PARTNER']}],
 ['firmpay','time_hr','Our own payroll and consultants (each firm also needs a permission from a Partner)',team,{view:['firm_pay_home','firm_pay_own_slip','firm_pay_own_p9','firm_pay_own_fee','firm_pay_own_file','firm_pay_people','firm_pay_runs','firm_pay_run','firm_pay_slip','firm_pay_return_file','firm_pay_p9','firm_pay_p9_card','firm_pay_consultants','firm_pay_claim_confirmation','firm_pay_file','firm_pay_events'],create:['firm_pay_person_save','firm_pay_rate_propose','firm_pay_run_start','firm_pay_run_save','firm_pay_run_submit','firm_pay_run_cancel','firm_pay_p9_prepare','firm_pay_p9_submit','firm_pay_consultant_save','firm_pay_consultant_end','firm_pay_claim_figures','firm_pay_claim_save','firm_pay_claim_step','firm_pay_file_upload'],review:['firm_pay_person_approve','firm_pay_rate_decide','firm_pay_run_check','firm_pay_run_return','firm_pay_run_approve','firm_pay_p9_decide','firm_pay_consultant_approve'],edit:['firm_pay_run_paid','firm_pay_run_journal','firm_pay_return_record','firm_pay_claim_record'],grant:['firm_pay_grants','firm_pay_grant','firm_pay_grant_end']},{create:staff,review:[...leaders,'SUPERVISOR'],edit:staff,grant:partner}],
 ['partylog','communications','Log of calls and messages with leads and third parties',staff,{view:['party_log_list','party_log_options'],create:['party_log_save']}],
 ['kycfile','clients','KYC and ownership',staff,{view:[],edit:['compliance_save','compliance_evidence_save','compliance_evidence_remove','owner_add','owner_share_amend','owner_pin_amend','party_add','party_end','group_profile_save'],review:['compliance_verify'],approve:['edd_approve']},{review:leaders,approve:partner}],
 ['project','projects','Projects',team,{view:['project_team'],create:['project_save'],edit:['project_team_add','project_team_remove'],post:['engagement_save_activate','engagement_activate']},{create:[...leaders,'SUPERVISOR'],edit:[...leaders,'SUPERVISOR'],post:leaders}],
 ['monthwork','projects','Monthly work periods',staff,{view:['month_work_read','month_work_control','month_work_check','month_work_message','work_exceptions_read','work_exception_register','work_exception_history','work_exception_unopened','work_month_matrix','work_review_list','work_credit_candidates'],create:['month_work_open','month_work_new_week','month_work_confirm'],edit:['month_work_submit','month_work_add_task','month_work_close_submit','work_exception_step'],review:['month_work_clear','month_work_week_check','work_exception_owner','month_work_client_confirms','month_work_sent','month_work_close_decide']},{create:[...leaders,'SUPERVISOR'],review:[...leaders,'SUPERVISOR']}],
 ['yearcontrol','projects','Year completion and readiness registers of all clients',leaders,{view:['work_year_completion','work_year_readiness','work_year_prepare_read'],create:['work_year_prepare'],edit:[]}],
 ['monthvat','projects','Purchase VAT confirmed in batches',staff,{view:['month_vat_read'],review:['month_vat_confirm']},{review:[...leaders,'SUPERVISOR']}],
 ['monthadjust','projects','Monthly adjustments and high-risk items',staff,{view:['month_adjust_read','month_adjust_template'],create:['month_adjust_save','month_adjust_upload'],edit:['month_adjust_stop'],review:['month_risk_answer']},{review:leaders}],
 ['linecorrect','projects','Corrections of one imported line',staff,{view:['month_correct_read'],create:['month_correct_request'],review:['month_correct_decide']}],
 ['salesentry','projects','Typed weekly sales and withholding certificates',staff,{view:['sales_entry_read'],create:['sales_entry_save','sales_certificate_add'],edit:['sales_certificate_in_sales'],review:['sales_certificate_void']},{review:leaders}],
 ['beforefiling','projects','Before filing: checks of a year',staff,{view:['prefiling_clients','prefiling_read','prefiling_return_compare','prefiling_manual_file','prefiling_pack'],create:['prefiling_compare','prefiling_note','prefiling_payment_save','prefiling_plan_payment','prefiling_split_save','prefiling_test_result'],edit:['prefiling_margin_save','prefiling_test_start'],approve:['prefiling_payment_decide','prefiling_split_decide','prefiling_test_review','prefiling_pack_approve','prefiling_override']},{edit:leaders,approve:leaders}],
 ['taxplan','projects','Monthly tax plan of each client',staff,{view:['tax_plan_list','tax_plan_read'],create:['tax_plan_input_save','tax_plan_loss_save','tax_plan_prepare','tax_plan_told'],approve:['tax_plan_review','tax_plan_loss_decide']},{approve:leaders}],
 ['noactivity','projects','Periods with no transactions',staff,{view:['no_activity_read','no_activity_check'],create:['no_activity_prepare','no_activity_withdraw'],review:['no_activity_decide','no_activity_end']},{review:[...leaders,'SUPERVISOR']}],
 ['catchup','projects','Catch up a year for many clients',staff,{view:['catch_up_read','catch_up_imports','catch_up_mappings'],submit:['catch_up_imports_submit'],review:['catch_up_imports_decide']},{review:[...leaders,'SUPERVISOR']}],
 ['etimsweek','projects','Weekly eTIMS update',staff,{view:['etims_week_read'],create:['etims_week_check','etims_week_template','etims_week_filled'],edit:['etims_week_resolve','itax_zip_delete'],review:['etims_week_approve']},{review:[...leaders,'SUPERVISOR']}],
 ['etimsprefill','projects','Suggested purchase codes for a client',leaders,{edit:['etims_week_suggestions']}],
 ['workpage','projects','Work page',staff,{view:['work_read','work_review_stage','work_people','work_understanding','project_register','work_calendar'],create:['work_pull_request','work_pull_withdraw'],edit:['work_reassign','work_release'],review:['work_pull_decide']},{edit:[...leaders,'SUPERVISOR'],review:[...leaders,'SUPERVISOR']}],
 ['teamqueue','projects','Team queue',[...leaders,'SUPERVISOR'],{view:['team_queue_read'],edit:[]}],
 ['task','projects','Tasks and assignments',team,{view:['task_case_list','task_case_events','task_case_people','task_case_owners','task_workload_list','task_held_read','task_pool_list','task_recipients','task_handover_list','task_types_list'],create:['task_create','task_case_open'],edit:['task_workload_candidates','task_workload_apply','task_held_move','task_status','task_pool_send','task_handover_request','task_handover_receipt','task_pool_claim','task_case_act'],review:['task_handover_decide','task_handover_reallocate','task_hours_set','task_standard_save','task_hours_review']}],
 ['leave','time_hr','Leave',team,{view:[],create:['leave_request'],review:['leave_review']},{review:leaders}],
 ['attendance','time_hr','Attendance',team,{view:[],edit:['attendance_correct']},{edit:leaders}],
 ['files','documents','Documents',team,{view:['download','document_cleanup_run','document_links','document_index_suggest','document_review_list','document_review_states'],create:['upload'],edit:['document_index_save','document_index_use','document_archive','document_link_add','document_link_remove'],review:['document_review_submit'],grant:['document_grantees','document_grant_add','document_grant_revoke'],retention:['document_retention_due','document_retention_decide']},{review:[...leaders,'SUPERVISOR'],grant:leaders,retention:['PARTNER']}],
 ['messenger','communications','Messenger',office,{view:['discussion_attachment_sweep','discussion_badge','discussion_list','discussion_mentionable','discussion_messages','discussion_open','discussion_candidates','discussion_read','discussion_group_overview','discussion_shared_link','discussion_attachment_download','discussion_call_config','discussion_call_get','discussion_call_pending','discussion_call_agora_token','discussion_call_group_beat','discussion_call_group_token','discussion_push_config','discussion_push_subscribe','discussion_push_prefs','discussion_push_unsubscribe','discussion_push_focus'],create:['discussion_attachment_extend','discussion_attachment_keep','discussion_send','discussion_react','discussion_attachment_upload','discussion_attachment_discard','discussion_call_start','discussion_call_answer','discussion_call_end','discussion_call_group_start','discussion_call_group_join','discussion_call_group_leave','discussion_request_review'],group:['discussion_staff_directory','discussion_group_create','discussion_group_members_set']},{group:['ADMIN','PARTNER','MANAGER']}],
 ['social','communications','Client Inbox (WhatsApp, Facebook, Instagram)',staff,{view:['social_badge','social_list','social_messages','social_accounts_read','social_media_open'],create:['social_send','social_template_send','social_opt_in_add'],edit:['social_conversation_update'],connect:['social_account_save','social_templates_read','social_templates_refresh','social_template_switch']},{connect:partner}],
 ['socialaccess','communications','Manage account-specific Client Inbox access',partner,{view:['social_access_read'],grant:['social_access_set','social_access_revoke']}],
 ['followups','communications','Communication follow-ups',staff,{view:['communication_followup_list','communication_followup_options','communication_followup_complete','communication_followup_deadline'],create:['communication_followup_create']}],
 ['letters','communications','Client communications',staff,{view:['communication_resolve','communication_qr','communication_letter_pdf','client_timeline'],create:['communication_save'],edit:[],post:['communication_issue']}],
 ['officialletter','communications','Official letters',staff,{view:['correspondence_list','correspondence_open','correspondence_draft_pdf','correspondence_file','correspondence_contacts','correspondence_monitor','correspondence_proof','correspondence_history_list','correspondence_history_file'],create:['correspondence_save','correspondence_upload','correspondence_draft_upload'],
  edit:['correspondence_submit','correspondence_return','correspondence_cancel','correspondence_response'],send:['correspondence_dispatch','correspondence_dispatch_status','correspondence_link_close','correspondence_proof_upload'],earlier:['correspondence_history_save','correspondence_history_remove'],directory:['correspondence_contact_save','correspondence_contact_check','correspondence_contact_archive','correspondence_consent'],
  review:['correspondence_review'],post:['correspondence_issue'],void:['correspondence_withdraw'],export:['correspondence_certificate','correspondence_export'],approve:['correspondence_waive_review','correspondence_hold'],grant:['correspondence_permissions','correspondence_permission_add','correspondence_permission_end','correspondence_settings_save','correspondence_channels','correspondence_channel_save']},
  {directory:[...leaders,'SUPERVISOR'],earlier:leaders,post:[...leaders,'SUPERVISOR'],void:leaders,export:leaders,approve:partner,grant:partner}],
 ['audit','audit','Audit files',staff,{view:['audit_workspace','audit_tb_lines'],create:['audit_file_save','audit_lead_create','audit_report_draft'],edit:['audit_workpaper_save','audit_tb_import','audit_tb_map','audit_materiality_save','audit_risk_save','audit_adjustment_save','audit_population_save','audit_completion_save'],submit:['audit_report_submit','audit_workpaper_submit','audit_adjustment_submit','audit_population_submit'],review:['audit_materiality_approve','audit_report_review','audit_workpaper_review','audit_adjustment_review','audit_population_review','audit_completion_review','audit_tb_confirm']}],
 ['glance','clients','Client at a glance',staff,{view:['client_glance']}],
 ['itaxcheck','clients','iTax checks (KRA balances and TCC)',staff,{view:['itax_checks_read'],create:['itax_check_save']}],
 ['itaxcode','projects','iTax internal codes (compliance clients)',staff,{view:['internal_code_list','internal_code_reveal'],edit:['internal_code_change']}],
 ['returnsstrip','clients','Client returns strip (obligations and filings)',staff,{view:['client_returns_read']}],
 ['taxarea','projects','Client tax area and compliance calendar (read only)',staff,{view:['tax_area_read','tax_calendar_read','tax_return_form_read','tax_report_read','tax_alerts_read','tax_instalment_plan_read']}],
 ['vatrecon','projects','VAT reconciliation after filing',staff,{view:['vat_recon_firm','vat_recon_read','vat_case_queue','vat_case_read'],export:['vat_recon_export','vat_recon_pack'],
  create:['vat_return_record','vat_case_sync','vat_case_save','vat_evidence_add','vat_amendment_prepare','vat_amendment_save'],review:['vat_return_decide','vat_case_decide','vat_amendment_decide'],approve:['vat_case_approve','vat_amendment_approve']},{review:[...leaders,'SUPERVISOR'],approve:leaders}],
 ['taxalert','projects','Send red tax alerts to client owners and tax leads',leaders,{create:['tax_alerts_notify']}],
 ['taxpay','projects','Tax payments linked to returns',staff,{view:['tax_payments_read'],create:['tax_payment_link'],edit:['tax_payment_unlink']}],
 ['yearclosing','projects','Closing and reopening a financial year',staff,{view:['ledger_year_gates_read'],create:['ledger_opening_adjust'],submit:['ledger_year_gates_submit','ledger_year_gates_withdraw'],approve:['ledger_year_gates_review'],reopen:['ledger_year_reopen']},{create:leaders,submit:[...leaders,'SUPERVISOR'],approve:leaders,reopen:partner}],
 ['kraledger','projects','KRA ledger: tax payments and credits',staff,{view:['kra_ledger_read','kra_ledger_original'],create:['kra_ledger_upload','kra_ledger_draft','kra_ledger_match','kra_ledger_answer','kra_ledger_credits','kra_ledger_payroll','kra_ledger_link'],edit:['kra_ledger_account','kra_ledger_withdraw']}],
 ['taxrecon','projects','Monthly tax reconciliation with iTax',staff,{view:['tax_ledger_read'],create:['tax_ledger_record'],review:['tax_ledger_decide']},{review:leaders}],
 ['setupimport','clients','Bulk import of set-up data',leaders,{view:['setup_import_list'],create:['setup_import_stage'],review:['setup_import_confirm']}],
 ['readiness','clients','Client readiness confirmations',staff,{view:['client_readiness_queue','client_readiness_export','client_readiness_preview'],submit:['client_readiness_submit']},{submit:['ASSISTANT','SUPERVISOR']}],
 ['letterref','clients','Engagement letters held in the physical file',leaders,{view:['letter_ref_list'],create:['letter_ref_record','letter_ref_add'],review:['letter_ref_confirm']}],
 ['workingnotes','projects','Client working notes and portal access status',staff,{view:['working_notes_read'],create:['working_notes_save','access_status_save']}],
 ['dataflag','clients','Data issues and year-end confirmation',leaders,{view:['flag_list','year_end_list'],create:['flag_add','flag_add_many'],edit:['flag_resolve'],review:['year_end_confirm']}],
 ['lead','leads','Leads and pipeline',staff,{view:['lead_intake_read','lead_documents_read','lead_document_download'],create:['lead_save'],edit:['lead_document_upload','lead_document_remove'],approve:['lead_convert','lead_promotion_preview','lead_promotion_confirm','lead_archive']},{edit:[...leaders,'SUPERVISOR'],approve:leaders}],
 ['staff','staff_access','Staff accounts', [...leaders,'ADMIN'],{view:[],create:['staff_save','master_staff_import'],edit:['staff_disable'],setup:['account_link','manager_password_reset_targets','second_factor_reset','second_factor_policy']}],
 ['access','staff_access','Access settings',[...leaders,'ADMIN'],{view:['staff_access_read'],edit:['staff_access_save'],grant:['staff_right_grant','staff_right_revoke']},{grant:partner}],
 ['settings','settings','Settings and approvals',[...leaders,'ADMIN'],{view:['settings_hub_read','settings_approvals_read','settings_approval_items_read','settings_starter_proposals_read'],edit:['sector_save','firm_save','rate_save','settings_starter_propose'],approve:['settings_approval_batch_approve','rate_approve']},{approve:leaders}],
];

// Route families cover the existing submodules that expose multiple screens and RPCs.
const families=[
 ['clientsetup','clients','Client setup and lifecycle',staff,['client_setup_','client_lifecycle','client_status_set','client_held_work','client_year_rollover_','client_understanding_','client_pf_','client_scope_','bulk_setup_','v3_identity_','v3_activity_','v3_activities_','v3_vat_']],
 ['chart','clients','Chart, accounts and mappings',staff,['v3_client_','v3_category_','v3_bank_','client_routing_','v3_books_pack_']],
 ['stock','clients','Stock and valuation',staff,['v3_stock_']],
 ['compliance','clients','Compliance and due diligence',staff,['aml_','compliance_','kyc_proposal_','client_comm_','client_holder_','licence_','v3_partners_']],
 ['imports','projects','Imports and source reconciliation',staff,['accounting_','bookkeeping_','workbook_','period_import_','sales_recon_','bank_totals_','purchase_accounts_','routing_map_','purchase_ledger_','non_etims_','ledger_bank_','ledger_supplier_']],
 ['workflow','projects','Engagement and workflow',team,['engagement_','procedure_','task_','partner_escalation_','schedule_','project_','work_period_','service_template_','service_category_','form_draft_']],
 ['taxwork','projects','Tax returns and filings',staff,['tax_','wht_','whtvat_','withholding_','kra_','statutory_file_','excise_schedule_','payroll_','due_date_','obligation_']],
 ['accounting','projects','Client ledgers and accounts',staff,['ledger_','delete_redo_','period_pack_','reporting_','sales_','v3_mapping_','v3_review_','v3_export_']],
 ['agreed','projects','Agreed-upon procedures',staff,['aup_']],
 ['timesheet','time_hr','Timesheets and timers',team,['timesheet_','timer_']],
 ['hr','time_hr','People, attendance and staffing',team,['view_staff_','presence_','attendance_','clock','roster_','credential_','performance_']],
 ['incoming','documents','Incoming documents',team,['incoming_']],
 ['docrequest','documents','Document requests',staff,['doc_request_']],
 ['physical','documents','Physical files and evidence',staff,['physical_file_','evidence_']],
 ['support','communications','Client support and tickets',office,['client_support_','ticket_']],
 ['concern','communications','Concerns and restricted reports',staff,['concern_','sar_']],
 ['auditwork','audit','Workpapers, evidence and reports',staff,['audit_']],
 ['forensic','audit','Forensic work',staff,['forensic_']],
 ['reference','settings','Reference documents and practice settings',[...leaders,'ADMIN'],['reference_','practice_','firm_','holiday_','deadline_','go_live_','policy_','release_']],
 ['taxsetting','settings','Tax rules and role assignments',leaders,['rate_','tax_manager_','tax_role_','annual_due_rule_']],
 ['access','staff_access','Access settings',[...leaders,'ADMIN'],['staff_right']],
];

const otherAreas=[
 ['clientops','clients','Other client functions',staff],['projectops','projects','Other project functions',team],
 ['hrops','time_hr','Other time and HR functions',team],['docops','documents','Other document functions',team],
 ['commsops','communications','Other communications functions',office],['financeops','billing_wip','Other finance functions',leaders],
 ['auditops','audit','Other audit functions',staff],['leadops','leads','Other lead functions',staff],
 ['staffops','staff_access','Other staff administration functions',[...leaders,'ADMIN']],
 ['settingops','settings','Other settings functions',[...leaders,'ADMIN']],
];
const operationOf=action=>{
 if(/_(?:approve|confirm|verify|decide|issue|post|lock|file|activate|review|reject|resolve|sign|close|finalize|release|supersede|check|return)$/.test(action))return 'review';
 if(/_(?:submit|propose|send|request)$/.test(action))return 'submit';
 if(/_(?:read|list|get|page|queue|preview|template|options|menu|report|directory|search|export|download|overview|catalog|candidates|summary|backlog|impact|checklist)$/.test(action))return 'view';
 if(/_(?:add|new|create|record|import|upload|start|receive|open|raise|generate|copy)$/.test(action))return 'create';
 return 'edit';
};

const captions={
 view:'View',export:'Download',create:'Create / record',edit:'Edit',submit:'Submit',review:'Check / return',post:'Post / activate',approve:'Approve',reopen:'Reopen',
 void:'Void',etims:'Record eTIMS reference',reset:'Reset to draft',writeoff:'Write off a balance',apply:'Apply advance',reverse:'Reverse',move:'Refund / transfer',
 notify:'Schedule messages to clients',send:'Record sending',directory:'Keep the third-party directory',earlier:'Record letters from before 2027',
 generate:'Generate invoice drafts',grant:'Grant / revoke',manage:'Manage groups',group:'Create and manage chat groups',setup:'Issue setup link',connect:'Connect accounts',
};

// Check / return is a reviewer's function: the independent check is never given to the person who prepares work. Unless a group says otherwise,
// only Supervisors, Managers and Partners hold it by default. Submitting work for review is a separate right that preparers keep.
const reviewers=[...leaders,'SUPERVISOR'];
const defaultRoles=(operation,roles)=>operation==='review'?roles.filter(role=>reviewers.includes(role)):roles;
const rightRows=(group,area,label,roles,actions,defaults={})=>
 Object.entries(actions).map(([operation,routes])=>({code:key(group,operation),area,group:label,label:captions[operation],roles:defaults[operation]||defaultRoles(operation,roles),routes,view:key(group,'view')}));
const familyActions={view:[],create:[],edit:[],submit:[],review:[]};
const rights=new Map(groups.flatMap(args=>rightRows(...args)).map(r=>[r.code,r]));
for(const [code,area,label,roles] of [...families,...otherAreas]){
 for(const right of rightRows(code,area,label,roles,familyActions))if(!rights.has(right.code))rights.set(right.code,right);
}
export const ACTION_RIGHTS=Object.freeze([...rights.values()]);
const byAction=new Map(ACTION_RIGHTS.flatMap(r=>r.routes.map(action=>[action,r])));
const byCode=new Map(ACTION_RIGHTS.map(r=>[r.code,r]));
export const isActionRight=code=>byCode.has(code);
export const defaultActionRights=role=>ACTION_RIGHTS.filter(r=>r.roles.includes(role)).map(r=>r.code);
export function rightsForRequest(p,area){
 const {action}=p||{};
 let r=byAction.get(action);
 if(['ledger_journal_save','ledger_payroll_create'].includes(action)&&p.journal_id)r=byCode.get('journal.edit');
 if(action==='ledger_journal_review'&&p.status==='Returned')r=byCode.get('journal.review');
 if(action==='work_queue_decide')r=byCode.get(p.decision==='approve'?'journal.post':'journal.review');
 if(action==='client_save'&&p.client_id)r=byCode.get('client.edit');
 if(action==='staff_save'&&p.staff_id)r=byCode.get('staff.edit');
 if(action==='lead_save'&&p.lead_id)r=byCode.get('lead.edit');
 if(action==='communication_save'&&p.communication_id)r=byCode.get('letters.edit');
 if(action==='correspondence_save'&&p.letter_id)r=byCode.get('officialletter.edit');
 if(action==='project_save'&&p.project_id)r=byCode.get('project.edit');
 if(!r&&typeof action==='string'&&area){
  const family=families.find(([,scope,,,prefixes])=>scope===area&&prefixes.some(prefix=>action.startsWith(prefix)))||otherAreas.find(([,scope])=>scope===area);
  if(family)r=byCode.get(key(family[0],operationOf(action)));
 }
 if(r&&String(action).startsWith('client_setup_evidence_'))return [...new Set([r.view,r.code,'clientsetup.view','kycfile.view','compliance.view',...(action==='client_setup_evidence_record'?['clientsetup.review']:[])])];
 const file=p?.export===true?{billing_client_accounts:'billingreport.export',billing_collections:'billingreport.export',vat_case_queue:'vatrecon.export'}[action]:null;
 return r?[...new Set([r.view,r.code,...(file?[file]:[]),...(['payment_add','advance_apply','billing_receipt_add','billing_receipt_options','billing_withholding_add'].includes(action)?['invoice.view']:action==='fee_schedule_generate_due'?['invoice.view','invoice.create']:[])])]:[];
}
export const canUseAction=(restricted,p,area)=>rightsForRequest(p,area).every(code=>!restricted?.includes(code));
export const actionRightLabel=code=>{const r=byCode.get(code);return r? r.group+' · '+r.label:code;};

export function hasVisibleActionGroup(role,area,restricted){
 const views=ACTION_RIGHTS.filter(r=>r.area===area&&r.code===r.view&&r.roles.includes(role)&&!otherAreas.some(([code])=>r.code===key(code,'view')));
 return !views.length||views.some(r=>!restricted?.includes(r.view));
}

export function filterActionWorkspace(workspace,restricted){
 const suite={...workspace.suite}, out={...workspace,suite};
 const hide=(right,record,fields)=>{if(restricted.includes(right))for(const field of fields)record[field]=[];};
 hide('invoice.view',suite,['invoices']);
 hide('receipt.view',suite,['payments','advances','advance_movements']);
 hide('fee.view',suite,['recurring_fees']);
 hide('wip.view',suite,['staff_rates','budgets']);
 hide('lead.view',suite,['leads']);
 hide('contacts.view',suite,['contacts']);
 hide('kycfile.view',suite,['compliance','owners','parties','group_profiles','ownership_status','kyc_evidence','kyc_changes']);
 hide('compliance.view',suite,['licences','licence_summary']);
 hide('clientsetup.view',suite,['tax_profiles','classification_pending_clients']);
 hide('settings.view',suite,['rates']);
 hide('taxwork.view',suite,['tax_cases']);
 hide('support.view',suite,['tickets']);
 hide('letters.view',suite,['communications']);
 hide('leave.view',suite,['leave']);
 hide('attendance.view',suite,['attendance']);
 hide('hr.view',suite,['credentials','reviews']);
 hide('timesheet.view',out,['timesheets']);
 hide('task.view',out,['tasks','task_events','task_procedures','task_hours','work_period_tasks']);
 hide('files.view',out,['documents']);
 hide('staff.view',out,['staff','staff_firms']);
 if(restricted.includes('client.view'))out.clients=(out.clients||[]).map(c=>({client_id:c.client_id,company_name:c.company_name,details_visible:false}));
 return out;
}
