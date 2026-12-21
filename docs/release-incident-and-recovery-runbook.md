# PCL Nexus release incident and recovery runbook

Use with the [permanent control framework](development-testing-release-framework.md).
This runbook is a control policy, not authority to change production, data,
permissions, migration history or approval settings. Keep detailed incident
records and evidence in the authorised private record only.

## Classify and contain

| Severity | Examples | Immediate action |
| --- | --- | --- |
| P0 — critical | Suspected cross-firm disclosure, unauthorised access, corrupted or unsafe financial/statutory results, production data loss | Stop release; notify Engagement Partner promptly; protect evidence; involve authorised incident/security/data owner. Do not attempt unapproved repair. |
| P1 — major | Production unavailable, staff unable to access authorised work, partial release or mixed published identity, failed production migration | Stop dependent release; preserve release identities and recovery options; notify Partner and affected owner; approve a recovery plan before execution. |
| P2 — release blocker | Mandatory CI failed or skipped, staging identity mismatch, role denial, latency breach, reconciliation or independent-review failure | Keep candidate blocked; diagnose with fictional tests; do not advance shared staging or merge. |
| P3 — minor | Non-blocking documentation or cosmetic issue with verified lack of effect on mandatory evidence | Track with accountable owner, agreed review and due date; do not misclassify a mandatory failure as minor. |

Record discovery time, impact, exact previous verified and affected commits,
environment, relevant run/attempt/job/step, expected and observed behaviour,
current owner and next decision. Capture facts rather than conjecture; never
publish raw sessions, client/staff data, private infrastructure, or credentials.
An unavailable local browser is an access limitation, not a passed or failed
business test. Authenticated hosted fictional tests may supply staging evidence
when permitted; a rendered login page is not authenticated access.

## Diagnose before retry

- Source or build mismatch: read main, PR head/base/merge, live preview ref,
  successful build, published HTML/manifest and backend release identity.
  Keep shared staging ownership; no forced developer ref or moving a preview
  under test. Superseded or mixed evidence cannot be accepted.
- CI, transport or gateway: inspect actual failed step and latest attempt.
  Retry only a confirmed transient safe operation, once and on the same SHA.
  Rerun all required jobs when a partial attempt cannot supply complete evidence.
  A deterministic failure or a new candidate requires correction and exact tests.
- Migration drift: compare immutable source and actual linked migration history,
  dependency order and planned operations. Stop on drift; do not edit applied
  migrations, fake repair history, reset fixtures or perform unapproved data writes.
- Access or performance: identify affected authorised role and operation,
  cold/warm measurements, permissions, scope and query plan. Prove denial as
  well as permitted success; no new grants, relaxed time limits or invented passes.
- Finance, tax or payroll: independently reproduce expected values, threshold,
  rounding, posting/ledger/TB and statutory template mapping. Preserve original
  fictional case and review trail; correct code, not expected results to match it.

## Recover safely

1. Confirm the last independently verified release and current state of backend,
   schema and published frontend. Identify whether deployment mutated schema/data,
   and whether a backward-compatible code rollback is safe. A rollback is not
   a database restore; never assume reverting source reverses committed migrations.
2. Assess viable rollback or forward correction, business continuity, data
   compatibility, loss risk, verified backup/recovery availability and authorisation
   needs. Do not invent recovery-time or recovery-point guarantees. Obtain explicit
   approval for any destructive or exceptional operation, and use protected release
   approval for high-risk production work.
3. Use a separate reviewed branch and exact candidate; preserve concurrent commits.
   Test recovery and upgrade paths with authorised fictional cases. Recheck
   mandatory source, CI, migration, identity, five-role and business evidence.
4. If a release is only partially deployed, stop unrelated releases. Reconcile
   backend and frontend via the normal protected sequence on the approved exact
   commit; never bypass approval, change settings, or force a release to appear green.
5. Once safe, verify production published HTML, frontend manifest, backend identity
   and anonymous protected-action refusal. Independently verify authorised live
   access and affected business outcomes with read-only or separately authorised
   evidence. No staging accounts or test postings in production.
6. Record the approved recovery and actual final identity, job/attempt evidence,
   restored access, remaining risks, reviewer and closure. Reconcile shared staging
   with verified main before admitting another candidate. Obtain Partner sign-off
   where required; retain earlier failed evidence. Monitor agreed follow-up actions
   until recent defects are closed; stop the watch only after requested acceptance
   and deployment verification or cancellation.

## Review and prevention

For P0/P1 and recurring release blockers, document the directly evidenced cause,
contributing control gaps, correction, validation, owner and dated prevention
actions. Distinguish known facts from hypotheses. Update the permanent controls
through an ordinary reviewed, high-risk release, rather than weakening any
protection in an incident. Do not promise a recovery objective unless agreed
with the accountable owner.
