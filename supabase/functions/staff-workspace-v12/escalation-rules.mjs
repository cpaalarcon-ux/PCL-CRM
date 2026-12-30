// The choices on an escalation, shared by the server and the pages. The answer time is counted in working hours by the database (erp_private.escalation_hours).
export const CATEGORIES=['Client records missing','Deadline at risk','Accounting or tax treatment','Fee or scope dispute','Staffing or workload','System problem','Other'];
export const SEVERITIES=['Normal','High','Urgent'];
export const SEVERITY_LABELS={Normal:'Normal: answer within one working day',High:'High: answer within 4 working hours',Urgent:'Urgent: answer within 2 working hours'};
