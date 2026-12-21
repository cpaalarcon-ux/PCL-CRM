# PCL Nexus release acceptance record (template)

Use a separate private release record per exact candidate and resulting main
commit. Do not commit completed records containing internal operational details,
staff or client data, evidence files, private endpoints, or credentials to a
public repository. Reference sanitised GitHub run/job links as appropriate.
No checkbox is pre-approved.

| Field | Value |
| --- | --- |
| Issue / PR / change owner | |
| Scope; add / amend / remove / preserve | |
| Risk classification and reasons | |
| PR head / base / synthetic merge SHA (full) | |
| Current staging owner/target, source and preview ref, expected-head lease / successful deployment | |
| Pre-mutation exact source, preview, HTML and manifest check | |
| Actual published HTML + manifest / backend commit | |
| Fictional case reference and independent review reference | |
| Expected and actual result / defect reference | |
| Latest exact run, attempt and job/step outcome | |
| Baseline migration tree and exact candidate immutable-history/dry-run evidence | |
| Migration inventory, compatibility / recovery plan | |
| Incident severity, cause, safe recovery / review record (if applicable) | |
| Final main SHA; exact main CI | |
| Protected approval reference and date | |
| Previous verified production release / actual live release | |
| Backend → frontend deployment / identity proof | |
| Authorised post-release access and business verification | |
| Exceptions, owner, due date, closure | |

## Gate checklist

Record PASS, FAIL, BLOCKED, not yet run, or justified N/A (module-specific
scenarios only). Mandatory missing evidence is BLOCKED, never PASS.

- [ ] Source review and risk/impact assessment
- [ ] Security and dependency scan
- [ ] Unit / calculation / boundary / negative tests
- [ ] Exact source and immutable migration history; linked migration dry run and RLS / permission checks
- [ ] Shared staging admission proof before any shared-staging mutation; final identity after all hosted tests
- [ ] Full regression and automated browser tests
- [ ] Exact candidate staging identity before and after tests
- [ ] Five-role hosted authenticated access and scope
- [ ] Performance by individual role and operation against unchanged limits
- [ ] Changed-module dedicated fictional case, independent review and read-back
- [ ] Current official statutory template / external reconciliation, where relevant
- [ ] Exact current candidate reviewed and protected merge
- [ ] Exact resulting main checks, production risk and protected approval if high risk
- [ ] Backend deployment, frontend deployment and exact production verification
- [ ] Actual authorised live access / relevant functionality verified
- [ ] Release register updated, notification, remaining incident tracked

## Per-scenario evidence

| Case / role | Operation | Expected result (and unit/limit) | Actual | Result | Evidence / defect | Reviewer |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

For one-time authorised writes record bounded scope, expected before/after,
independent read-back, idempotency or no-repeat guard and result. For tax and
finance, record independent arithmetic, ledger/TB tie-out and current statutory
mapping. Preserve previous failed or superseded evidence as history, not as
acceptance. A release without authorised live verification is technically
deployed but not closed.
