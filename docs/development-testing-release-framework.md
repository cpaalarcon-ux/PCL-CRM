# PCL Nexus Development, Testing and Release Control Framework
Version 1.1 — governance adopted on 21 December 2026; technical controls subject to protected release.
This is the standing development and release policy. It complements the
technical pipeline in [RELEASE_PIPELINE.md](../RELEASE_PIPELINE.md); where a
previous instruction permits a weaker control, this policy takes precedence.
Activation of changed deployment machinery itself requires the normal protected
high-risk release process.

## 1. Objectives and responsibilities

- Deliver tested improvements without disrupting staff access, existing records,
  firm scope, financial accuracy, statutory compliance or business continuity.
- Developer: inspect existing functionality and data contracts, define what is
  added/amended/removed/preserved, make minimal reviewed changes, write tests, and
  investigate failures. Automation supplies evidence, not independent approval.
- Preparer/tester: execute reproducible scenarios using authorised fictional UAT
  data only; retain dates, expected/actual results, defect references and evidence.
- Independent reviewer (Manager or designated reviewer): verify result, method,
  access boundaries and evidence; do not self-approve work requiring maker-checker.
- Engagement Partner: approves high-risk production release of the exact accepted
  revision through the protected approval mechanism, not through a substitute
  review comment. A changed candidate or base invalidates release approval.
- Release operator: serialize the environment, prove deployment and live access,
  record exceptions, and stop on failed or missing evidence. No force merges,
  manual bypass, disabled protections, broadened permissions or relaxed thresholds.

## 2. Mandatory lifecycle

| Gate | Required evidence before progress |
| --- | --- |
| 1. Intake and source review | Issue/PR; inspect current main, open concurrent changes, existing ERP/data/schema and affected business rules; impact, priorities, acceptance criteria, risk, and recovery plan. Preserve working functionality. |
| 2. Development and security | Separate branch; least privilege; exact diff, source validation, dependency/credential scan, workflow hygiene; no sensitive information in this public repository. |
| 3. Unit and financial tests | Deterministic positive, negative, boundary, rounding and reconciliation cases; independent expected-value calculation. Include every affected business rule and invalid inputs. |
| 4. Migration and permission checks | Empty test database plus realistic fictional upgrade; dry-run and compare linked migration histories; RLS and role/firm/record scope, revoked rights, duplicate/retry protections. No editing applied migrations or staging resets to manufacture a pass. |
| 5. Full automated regression | All regression and browser checks successful for the exact candidate, with no mandatory skip, cancellation, timeout or missing job/step evidence. |
| 6. Exact staging deployment | Authorised staging target, candidate Git commit (full 40-character SHA), staged migrations, backend release identity; shared staging published preview deployment, HTML release SHA and manifest all agree. |
| 7. Authenticated five-role staging UAT | Engagement Partner, Manager, Supervisor, Assistant and Intern using fictional staging accounts; fresh/resumed sessions, allowed and denied areas/records, cross-firm isolation, links, refresh, navigation, cache invalidation and Messenger. A role with no assigned record must prove denial or empty scope rather than invent permissions. |
| 8. Module and performance acceptance | Exercise changed flows end to end in a dedicated fictional case; maker-checker, outputs, independent read-back, exact expected values, timing by role/operation. Record actual outcomes; missing module fixture or skipped applicable test blocks acceptance. |
| 9. Risk review and merge | Recheck current head/base, exact candidate and required checks, independent business review, outstanding defects and rollback/forward-recovery plan. Merge via protected main only after every applicable gate is satisfied. |
| 10. Release authorization | On the exact resulting main commit re-run required checks; compare the verified release baseline and risk; require latest actual successful jobs and mandatory steps, including staging deploy and hosted UAT. Do not treat any older success, skipped job, or different checkout as acceptance. |
| 11. Production | Protected Partner approval for high risk; only authorised routine path for genuinely routine changes. Backend/migrations first; frontend deployment next; strict identity gate. No test mutations in production. |
| 12. Post-release verification and closure | Published frontend HTML/manifest and backend release_info match exact deployed commit; anonymous protected operations denied; actual authorised live access and changed functionality verified with read-only or separately authorised evidence. Log previous/actual release, approval, run references, incidents, acceptance and closure. Technical job success alone is not business closure. |

Document genuinely non-applicable *module-specific* scenarios with justification
and review. Security, regression, exact staging identity, five-role access and
performance, production approval where required, and production identity cannot
be treated as optional or passed by a skipped run.

## 3. Environment isolation and concurrency

- Maintain the stable shared staging foundation separately from an exact
  release-stamped candidate preview. A dedicated preview ref may be moved only
  to the verified merge/main SHA, with a fresh expected-head lease; never move
  it during a shared candidate test or force a developer branch.
- Before shared testing, compare actual main, PR head, synthetic merge SHA,
  preview ref and successful deployment. Confirm published HTML, manifest and
  backend identity; reject mixed or stale builds. Repeat identity check after
  UAT. Hosted browser checks on shared staging use the actual published assets.
  A test that fulfills frontend requests from local files is isolated-build
  evidence only, not published preview acceptance.
- Before modifying shared staging, CI must confirm that the live source/merge ref,
  dedicated preview ref, published HTML and frontend manifest already match the
  checkout. If the preview is not built, stop before linking or applying migrations;
  wait for the exact build and rerun the full affected workflow on the same commit.
  Required PR and main hosted UAT runs within the backend deployment workflow's
  concurrency lock, with final published identity verification after all hosted tests.
  Diagnostic hosted jobs share this lock but cannot substitute for release evidence.
- Only one candidate may own shared staging at a time, including deployment,
  authenticated tests and read-back. Keep other candidates in draft until
  authorised. Confirm exact main again after changes and reconcile shared
  staging safely before starting the next candidate.
- Schema-changing PRs require a reviewed, authorised isolated staging target
  with fictional fixtures and separate migration history. CI refuses new PR
  migrations on shared staging; if a suitable isolation target is unavailable,
  keep the change blocked. Approved merged main may reconcile shared staging
  through the normal exact identity and migration guards. If isolation or recovery needs another project,
  preservation plan, or cost, obtain approval first. Isolated local build UAT
  must be clearly labelled; it does not prove the shared published preview.
- Migration history is authoritative: forward-only corrections, no retrospective
  changes to applied migration contents, no ledger rewrites, no destructive
  repair, no production data changes to pass UAT. Source integrity checks compare
  the baseline migration paths, modes and blob identities against the exact checkout,
  rejecting deletions, edits, duplicate versions or backdated additions. This complements,
  not replaces, linked database history/dry-run validation. Dry-run failures stop release.
- Maintain least-privilege secrets, role scope and environment separation.
  Never request, record, publish or print credentials. Public CI/logs and this
  repository may contain only sanitised fictional examples and test status, never
  confidential records, sessions, deployment hooks, private operational details
  or attachments.

## 4. Standard test library

Maintain reusable tests for all relevant functional areas: Client Setup and
financial year/period creation (overlap, duplicate, year-end boundaries,
one-time authorised save and independent read-back); project/task assignment;
My Work; documents and recovery; Messenger; role and firm isolation; Tax &
Returns; payroll; invoice/credit/receipt/statement totals; general ledger and
trial balance; audit; KYC evidence and independent review.

Finance and tax changes must have a dedicated fictional scenario with opening
balances, source classification, sales and purchases, adjustments, credit notes
and reversals as applicable; reconcile source amounts, journal, ledger, trial
balance, report/return schedules and carry-forward. Validate applicable
statutory rules against current official authoritative sources and effective
dates. For VAT, include mixed taxable/exempt/zero-rated supplies, direct and
common input attribution, thresholds applicable to the period, zero/negative
turnover, credits/rounding, legacy snapshots, maker-checker and current iTax
workbook field/formula mapping. Match the external template totals, document
rounding differences, and prevent double apportionment. Never submit a real tax
return or claim a template's acceptance from internal schedule tests alone.

Test batch limits, cancellation, retry/idempotency, input and output consistency,
cross-firm denial, stale session and invalid record access. Do not repeat
one-time fictional fixture creation on rerun; preserve prior evidence and
independently read existing records. Evidence for a historical save may be
reused only under its established unchanged-source fingerprint and re-read
conditions, never as a new timed write. For optional legacy hosted flows, lack
of a dedicated fixture is not acceptance of that module.

## 5. Performance and transient incidents

Existing hard hosted browser acceptance limits remain unchanged; record each
authorised role and operation, not just a mean or a successful sample.

| Operation | Existing gate (strictly less than) |
| --- | ---: |
| Sign-in / Home | 4,000 ms |
| Cold authorised module | 6,000 ms |
| Warm authorised module | 1,500 ms |
| Client search | 3,000 ms |
| Client profile | 3,000 ms |
| Confirmed save | 3,000 ms |

Keep the separate workspace incident targets for production-shaped tests:
cold core snapshot no more than 5 s, warm authorised navigation no more than
3 s; these are additional diagnostic targets, not replacements for the stricter
browser limits. Profile actual query plans, repeated reads and indices with
representative fictional volume and prove result and access equivalence. Lazy
load unrelated modules; keep sign-in and Messenger independent of heavy reports.
Never relax a measured limit or cache incomplete/unverified identity or grants.

Use bounded retries only for demonstrably transient transport/read failures,
respect short Retry-After where supported, and never retry mutations without an
idempotency and read-back guarantee. Persistent errors, identity mismatch,
permission denial, invalid inputs, financial reconciliation or a real performance
failure stop acceptance. Preserve failed attempt evidence and diagnose instead of
rerunning until lucky. One controlled retry may be used on the same exact
candidate when the cause is transient and the operation is safe; for the release
evidence gate the latest attempt must contain every required job/step. If a
failed-only rerun lacks other required jobs, rerun the entire workflow with the
same candidate after diagnosis. A new commit or base requires complete checks.

## 6. Risk classification and approval

High risk includes migrations/schema/data, tax, payroll, financial calculations,
posting, authorisation/RLS, security, release machinery, system-wide
performance/architecture, statutory mappings, or uncertain impact. Do not allow
a routine label or automated risk job to substitute for independent risk review.
A routine deployment can be automatic only through the already-approved routine
environment and only when the existing control enables it; it must not apply
database migrations. The protected environment remains the default when uncertain.
The reviewer must confirm exact candidate and relevant evidence before approval.
Release-control policy or threshold changes themselves require protected review.

## 7. Verification, recovery and release register

Release orchestration checks actual workflow outcomes and latest attempt jobs,
not green summary badges. Production rechecks exact evidence after the
protected approval and refuses outdated main. Trigger the frontend only after
successful backend deployment using the configured deployment mechanism; if the
hook is missing, refuse to begin automated production. If main advances or release
identity diverges, stop rather than trigger an unintended frontend. Record the
partial state and follow an approved forward-recovery or safe rollback plan;
never assume code rollback restores database changes. Follow the
[release incident and recovery runbook](release-incident-and-recovery-runbook.md)
for severity, containment, diagnosis, approved recovery, reconciliation and closure.

A release can be technically deployed but remains **acceptance pending** until
authorised live access and relevant business checks are independently verified.
No fictional posting or test record in production. A test account from staging
must never be reused in production. Perform read-only live checks with existing
authorised identities only; where access is unavailable, explicitly mark the
missing evidence and do not close the release. Do not grant wider access just
to prove a test. Notify the Engagement Partner of release result and any
indispensable action; continue monitoring open blockers.

Use the [release acceptance record](release-acceptance-record.md) per candidate,
keeping confidential details and raw evidence in the authorised private evidence
location. The PR template supports the intake/review; GitHub Actions retain
automated results. No live access or independent sign-off may be inferred from
a deployment status.

## 8. Rollout of this framework

Adoption is immediate as a governance instruction. Deployable enforcement
changes must go through the same framework. The implementation candidate is
draft until its turn, preserving any current shared-staging candidate and all
fictional fixtures. Reconcile it with verified main by normal merge/rebase
without discarding concurrent changes, then run all exact candidate gates.
On a new merge to main, wait for an available shared-staging slot and advance only
its dedicated candidate preview with an expected-head guard. An early automatic
main staging run fails closed if the published preview is not ready; rerun the exact
main workflow after the correct deployment, with no approval bypass.
No change to branch protection, production environment, production data,
thresholds or migration history is authorised by policy adoption alone.
