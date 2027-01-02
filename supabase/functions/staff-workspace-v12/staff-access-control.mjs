// Staff-area restrictions narrow the existing role permissions. They never
// grant a capability or replace the handler's approval and record-scope checks.
export const STAFF_ACCESS_AREAS = Object.freeze([
  {code:'clients',label:'Clients',view:'clients'},
  {code:'projects',label:'Projects & tasks',view:'projects'},
  {code:'time_hr',label:'Time & HR',view:'time'},
  {code:'documents',label:'Documents',view:'documents'},
  {code:'communications',label:'Communications',view:'communications'},
  {code:'billing_wip',label:'Billing & WIP',view:'finance'},
  {code:'audit',label:'Audit & assurance',view:'audit'},
  {code:'leads',label:'Leads',view:'leads'},
  {code:'staff_access',label:'Staff & access',view:'staff'},
  {code:'settings',label:'Settings',view:'firms'},
]);

const AREA_CODES=STAFF_ACCESS_AREAS.map(x=>x.code);
const LEADER_AREAS=['clients','projects','time_hr','documents','communications','billing_wip','audit','leads','staff_access','settings'];
const TEAM_AREAS=['clients','projects','time_hr','documents','communications','audit','leads'];
const INTERN_AREAS=['projects','time_hr','documents','communications'];
// System Administrators run logins, chat groups and system settings (sectors, private reference documents, go-live readiness).
// They see no client, project, document, ledger or finance area, and cannot approve anything.
const ADMIN_AREAS=['communications','staff_access','settings'];

export function defaultStaffAreas(role){
  if(role==='PARTNER'||role==='MANAGER')return [...LEADER_AREAS];
  if(role==='SUPERVISOR'||role==='ASSISTANT')return [...TEAM_AREAS];
  if(role==='INTERN')return [...INTERN_AREAS];
  if(role==='ADMIN')return [...ADMIN_AREAS];
  return [];
}

export function effectiveStaffAreas(role,restricted=[]){
  const denied=new Set(Array.isArray(restricted)?restricted:[]);
  return defaultStaffAreas(role).filter(code=>!denied.has(code));
}

const PREFIX_AREAS=[
  // Partner-only measurement of the workspace load (ERP speed plan step 1).
  [/^workspace_read_profile$/, 'settings'],
  [/^lead_/, 'leads'],
  [/^client_glance$/, 'clients'],
  [/^operational_control_read$/, 'projects'],
  [/^itax_check(?:s_read|_save)$/, 'clients'],
  [/^internal_code_(?:list|reveal|change)$/, 'projects'],
  [/^client_returns_read$/, 'clients'],
  [/^tax_(?:area|calendar|return_form|report|alerts)_read$/, 'projects'],
  [/^tax_alerts_notify$/, 'projects'],
  [/^tax_instalment_plan_read$/, 'projects'],
  [/^tax_payment(?:s_read|_link|_unlink)$/, 'projects'],
  [/^flag_/, 'clients'],
  [/^contact_index_/, 'clients'],
  [/^party_log_/, 'communications'],
  [/^year_end_/, 'clients'],
  [/^setup_import_/, 'clients'],
  [/^letter_ref_/, 'clients'],
  [/^(?:staff_save|staff_disable|staff_access_|staff_right_|staff_rights_|account_link|manager_password_reset_targets|second_factor_reset|second_factor_policy|master_staff_)/,'staff_access'],
  [/^(?:firm_save|firm_details|practice_|firm_logo|sector_save|settings_hub_|settings_overview_|settings_record_|settings_owners_|settings_approval(?:s)?_|settings_starter_|bank_starter_confirm_|reference_|holiday_|firm_hours_|deadline_|go_live_|policy_(?:sign|revoke)|vat_apportionment_policy_(?:read|save)$|rate_(?:save|approve|impact|test|legal_confirm)|tax_manager_|tax_role_|annual_due_rule_|release_(?:check_save|read))/, 'settings'],
  [/^(?:client_save|onboarding_batch_|onboarding_template_|client_lifecycle|client_status_set|client_held_work|client_routing_|client_vault_|client_master_|aml_|client_setup_|bulk_setup_|client_year_rollover_|client_holder_|client_template_|client_comm_|client_scope_|client_onboarding_alloc_|client_team_|client_batch_|owner_batch_|client_understanding_|client_pf_|client_register_|client_card_flags$|client_work_ready$|client_status_policy_|kyc_proposal_|client_proposal_|client_classify_|compliance_|edd_approve|owner_add|owner_share_amend|party_add|party_end|group_profile_save|licence_add|licence_end|contact_save|tax_profile_|v3_client_|v3_identity_|v3_activity_|v3_activities_|v3_stock_|v3_books_pack_|v3_vat_|v3_category_|v3_bank_|v3_opening_balance|v3_partners_add|owner_pin_amend)/,'clients'],
  [/^(?:working_notes_|record_comment_|access_status_save$|month_work_|month_journals_|month_vat_|month_adjust_|month_correct_|month_risk_|month_pack_|no_activity_|catch_up_|prefiling_|tax_plan_|kra_ledger_|work_exceptions_read$|work_exception_owner$|etims_week_|team_queue_|search_all$|search_status$|calendar_read$|payroll_access_|target_measure_|bank_totals_|routing_map_|purchase_accounts_|payroll_register_|payroll_review_|payroll_confirmation_|statutory_file_|wording_library_|export_profile_|kra_csv_|itax_zip_|vat_recon_|vat_return_|vat_case_|vat_evidence_|vat_amendment_|eligibility_|whtvat_|template_library_|record_reopen_|delete_redo_|period_pack_|obligation_|service_template_|service_category_|task_|partner_escalation_|project_|schedule_|excise_schedule_|generate_tasks|engagement_|aup_|kra_|procedure_|accounting_|ledger_|purchase_ledger_|non_etims_|workbook_|period_import_|wht_|tax_|due_date_|work_|form_draft_|sales_|v3_mapping_|v3_project_|v3_review_|v3_export_|v3_period_add|v3_suggestions|suite_export)/,'projects'],
  [/^(?:audit_|forensic_)/, 'audit'],
  [/^(?:firm_pay_|presence_|view_staff_|timer_|clock$|attendance_|leave_|roster_|performance_|credential_|timesheet_)/,'time_hr'],
  [/^(?:document_|library_|doc_request_|physical_file_|incoming_|evidence_|upload$|download$|master_preview$|master_import$)/,'documents'],
  [/^(?:concern_|sar_|discussion_|social_|communication_|correspondence_|ticket_|client_support_|notification_(?:read|digest_read|digest_save)$|reminder_|client_timeline$)/,'communications'],
  [/^(?:client_card_wip$|invoice_|credit_note_|payment_|receipt_pdf|prior_billing_|prior_receipt_|petty_cash_|firm_expense_|advance_|billing_|fee_schedule_|fee_task_|productivity_|budget_|wip_report$|statement$|staff_rate_|metrics_)/,'billing_wip'],
];

export function areaForStaffAction(action){
  if(typeof action!=='string'||!action||action==='workspace'||action==='logout'||action==='session_activity')return null;
  if(/^client_readiness_(queue|export|preview|submit)$/.test(action))return 'clients';
  for(const [pattern,area] of PREFIX_AREAS)if(pattern.test(action))return area;
  return null;
}

export function staffAreaCanUse(role,restricted,area){
  return AREA_CODES.includes(area)&&effectiveStaffAreas(role,restricted).includes(area);
}

export function filterWorkspaceAccess(workspace,areas){
  const allowed=new Set(areas),w={...workspace,me:{...workspace.me,allowed_areas:[...allowed]}};
  if(!allowed.has('projects')){
    for(const key of ['projects','tasks','assignments','schedules','work_periods','work_period_tasks','task_procedures','sales_reviews','task_events','workbook_batches'])w[key]=[];
  }
  if(!allowed.has('documents'))w.documents=[];
  if(!allowed.has('time_hr'))w.timesheets=[];
  if(!allowed.has('communications'))w.notifications=[];
  if(!allowed.has('staff_access')){w.staff=[];w.staff_firms=[];}
  if(!allowed.has('settings')){
    w.firms=(w.firms||[]).map(({firm_id,firm_code,legal_name})=>({firm_id,firm_code,legal_name}));
    w.sectors=[];
  }
  if(!allowed.has('clients')){
    w.proposals=[];
    const linked=new Set((w.projects||[]).map(p=>p.client_id));
    w.clients=(w.clients||[]).filter(c=>linked.has(c.client_id)).map(c=>({client_id:c.client_id,company_name:c.company_name}));
    w.client_firms=[];
  }
  const s={...(w.suite||{})};
  if(!allowed.has('leads'))s.leads=[];
  if(!allowed.has('clients'))for(const key of ['tax_profiles','contacts','compliance','owners','kyc_evidence','kyc_changes','engagements'])s[key]=[];
  if(!allowed.has('billing_wip'))for(const key of ['rates','staff_rates','budgets','recurring_fees','invoices','payments','credit_notes'])s[key]=[];
  if(!allowed.has('settings'))s.rates=[];
  if(!allowed.has('projects'))s.tax_cases=[];
  if(!allowed.has('communications'))for(const key of ['communications','tickets'])s[key]=[];
  if(!allowed.has('time_hr'))for(const key of ['leave','attendance','credentials','reviews'])s[key]=[];
  w.suite=s;
  return w;
}

export function scopeWorkspaceRecords(workspace,role,staffId){
  // Partners and Managers see everything. Supervisors see and can work on every project and task in their firms (they review; Assistants do the
  // work) but keep the narrower rows for leave, attendance and reviews. RLS still limits all of them to the firms they belong to.
  const fullAccess=['PARTNER','MANAGER'].includes(role);
  const projects=Array.isArray(workspace.projects)?workspace.projects:[];
  const tasks=Array.isArray(workspace.tasks)?workspace.tasks:[];
  const procedures=Array.isArray(workspace.task_procedures)?workspace.task_procedures:[];
  const schedules=Array.isArray(workspace.schedules)?workspace.schedules:[];
  const assignments=Array.isArray(workspace.assignments)?workspace.assignments:[];
  const clients=Array.isArray(workspace.clients)?workspace.clients:[];
  if(fullAccess)return {...workspace,clients:clients.map(c=>({...c,details_visible:true}))};
  const intern=role==='INTERN';
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
  const allocatedProjectIds=new Set(role==='SUPERVISOR'?projects.map(p=>p.project_id):intern?[]:assignments.filter(a=>a.staff_id===staffId&&(!a.start_date||String(a.start_date).slice(0,10)<=today)&&(!a.end_date||String(a.end_date).slice(0,10)>=today)).map(a=>a.project_id));
  const ownedTaskIds=new Set(tasks.filter(t=>t.assigned_to===staffId).map(t=>t.task_id));
  const reviewTaskIds=new Set(intern?[]:procedures.filter(p=>p.reviewer_id===staffId&&p.prepared_by!==staffId).map(p=>p.task_id));
  const reviewProjects=new Set(intern?[]:schedules.filter(s=>s.reviewer_id===staffId).map(s=>s.project_id));
  const reviewScheduleTaskIds=new Set(tasks.filter(t=>reviewProjects.has(t.project_id)&&t.status==='In Review').map(t=>t.task_id));
  const taskAccessIds=new Set([...ownedTaskIds,...reviewTaskIds,...reviewScheduleTaskIds]);
  const visibleProjectIds=new Set([...allocatedProjectIds,...tasks.filter(t=>taskAccessIds.has(t.task_id)).map(t=>t.project_id)]);
  const visibleProjects=intern?[]:projects.filter(p=>visibleProjectIds.has(p.project_id));
  const visibleClientIds=new Set(visibleProjects.map(p=>p.client_id));
  const visibleTasks=tasks.filter(t=>intern?ownedTaskIds.has(t.task_id):visibleProjectIds.has(t.project_id)&&(allocatedProjectIds.has(t.project_id)||taskAccessIds.has(t.task_id)));
  const visibleTaskIds=new Set(visibleTasks.map(t=>t.task_id));
  const visiblePeriods=intern?[]:(workspace.work_periods||[]).filter(w=>visibleProjectIds.has(w.project_id));
  const visiblePeriodIds=new Set(visiblePeriods.map(w=>w.work_period_id));
  const scoped={...workspace,
    projects:visibleProjects,
    tasks:visibleTasks,
    clients:intern?clients.filter(c=>visibleClientIds.has(c.client_id)).map(c=>({...c,details_visible:true})):clients.map(c=>visibleClientIds.has(c.client_id)?({...c,details_visible:true}):({client_id:c.client_id,company_name:c.company_name,details_visible:false})),
    assignments:assignments.filter(a=>visibleProjectIds.has(a.project_id)&&(a.staff_id===staffId||allocatedProjectIds.has(a.project_id))),
    schedules:schedules.filter(s=>visibleProjectIds.has(s.project_id)),
    work_periods:visiblePeriods,
    work_period_tasks:(workspace.work_period_tasks||[]).filter(x=>visiblePeriodIds.has(x.work_period_id)&&visibleTaskIds.has(x.task_id)),
    task_procedures:procedures.filter(x=>visibleTaskIds.has(x.task_id)),
    sales_reviews:(workspace.sales_reviews||[]).filter(x=>visibleProjectIds.has(x.project_id)),
    task_events:(workspace.task_events||[]).filter(x=>visibleTaskIds.has(x.task_id)),
    workbook_batches:(workspace.workbook_batches||[]).filter(x=>visibleProjectIds.has(x.project_id)),
    documents:(workspace.documents||[]).filter(x=>intern?(x.category==='Working Papers'&&visibleTaskIds.has(x.task_id)&&visibleTasks.some(t=>t.task_id===x.task_id&&t.project_id===x.project_id)):((x.project_id&&visibleProjectIds.has(x.project_id))||(x.task_id&&visibleTaskIds.has(x.task_id))||(!x.project_id&&!x.task_id&&visibleClientIds.has(x.client_id)))),
    timesheets:(workspace.timesheets||[]).filter(x=>visibleProjectIds.has(x.project_id)&&x.staff_id===staffId),
    notifications:(workspace.notifications||[]).filter(x=>!x.task_id||visibleTaskIds.has(x.task_id)),
    suite:{...(workspace.suite||{})}
  };
  for(const [key,value] of Object.entries(scoped.suite)){
    if(!Array.isArray(value))continue;
    if(value.some(row=>row&&Object.prototype.hasOwnProperty.call(row,'project_id')))scoped.suite[key]=value.filter(row=>!row?.project_id||visibleProjectIds.has(row.project_id));
    else if(value.some(row=>row&&Object.prototype.hasOwnProperty.call(row,'client_id')))scoped.suite[key]=value.filter(row=>!row?.client_id||visibleClientIds.has(row.client_id));
  }
  if(!fullAccess)for(const key of ['leave','attendance','credentials','reviews'])if(Array.isArray(scoped.suite[key]))scoped.suite[key]=scoped.suite[key].filter(row=>row.staff_id===staffId);
  if(intern){scoped.assignments=[];scoped.schedules=[];scoped.task_procedures=[];scoped.sales_reviews=[];scoped.workbook_batches=[];scoped.timesheets=scoped.timesheets.filter(t=>visibleTaskIds.has(t.task_id));for(const [key,value] of Object.entries(scoped.suite))if(Array.isArray(value))scoped.suite[key]=value.filter(row=>!row?.project_id&&!row?.client_id);}
  return scoped;
}
