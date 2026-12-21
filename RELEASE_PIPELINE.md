# PCL Nexus automated release pipeline

The permanent policy is the [Development, Testing and Release Control Framework](docs/development-testing-release-framework.md).
This page describes its technical implementation. A change to release machinery
is itself high-risk and must be adopted through a protected release.

## Flow and existing protected check names

| Stage | Where |
| --- | --- |
| Source, impact, fictional test plan | Issue and draft PR; separate branch |
| Automated regression tests | Staging browser UAT workflow |
| Staging browser UAT | Staging browser UAT workflow |
| Security checks | Release checks workflow |
| Release risk assessment | Release checks workflow |
| Staging backend verification | Staging backend deploy workflow, dry-run + deployed identity |
| Staging hosted UAT | Actual authenticated five-role and performance checks; exact candidate |
| Independent module acceptance and review | Private evidence associated with the PR |
| Merge into main | Only through existing protected PR and checks |
| Release authorization | Release orchestration; actual latest exact main workflow jobs and steps |
| Production backend | Called protected workflow, or already-authorised routine path when eligible |
| Frontend deployment | Configured deployment hook after backend succeeds |
| Production verification | Read-only published HTML, manifest, backend identity and anonymous refusal |
| Release closure | Authorised live access, business verification, approval and evidence recorded separately |

The exact-release evidence gate in `scripts/release-evidence.mjs` is used by
orchestration and again by the protected backend workflow after approval. It
selects the latest direct main run for the full SHA and checks the latest run
attempt's required jobs and actual named steps. It rejects skipped, failed,
cancelled, missing, mismatched or incomplete evidence; a successful old run
cannot mask a subsequent failure. A workflow triggered by another workflow is
not direct release evidence. A failed-only rerun without all required jobs in
its latest attempt requires an entire workflow rerun on the same commit.
No new branch-protection check names are needed for this gate.

The security and staging deployment workflows verify the exact source checkout
and append-only migration history with `scripts/candidate-integrity.mjs`.
Any new migration in a PR requires an approved isolated staging target; the
workflow refuses shared deployment rather than creating schema drift. A merged
main commit may reconcile shared staging with the verified reviewed history.
Before shared staging mutations, `scripts/staging-admission.mjs` verifies the
current source or synthetic merge ref, exact approved preview branch, published
HTML and manifest. A missing or mismatched preview stops deployment before
database linking and migration. An automatic main staging run may need a normal
full workflow rerun after the operator advances the dedicated preview with the
expected-head guard and verifies the published build.

Both shared and isolated releases require the actual `Staging hosted UAT` job
inside the deployment workflow's concurrency lock. Shared UAT uses the dedicated
candidate preview for PR/main, real published assets, and final published identity
verification after every hosted test. Isolated local builds cannot substitute
for published shared preview proof. The standalone hosted workflow is diagnostic,
uses the same lock, and does not constitute exact-main release evidence. Do not
queue competing candidates or diagnostics while a candidate owns staging.

## Risk and approval

The conservative automated classifier in `scripts/release-risk.mjs` compares
the proposed release with the prior deployed baseline. Independent review must
confirm the verified release identity, scope and business evidence; when
uncertain protect the release. Migrations, finance, tax, payroll, access,
security, governance, system-wide workspace changes and release machinery
require the protected production environment and Partner approval. The permitted
routine path remains migration-free, defaulting to protected unless explicitly
enabled. Never weaken branch protection or reviewer requirements to release.

## Existing configuration — verify, do not casually alter

- `main`: protected PRs, up-to-date checks, resolved review conversations,
  no force pushes or deletion. Existing registered checks remain unchanged.
- Staging: keep a stable foundation and dedicated exact candidate preview.
  Advance only the dedicated preview ref to the verified merge/main SHA with
  an expected-head guard, while no shared staging candidate is being tested.
  Ensure published build command emits release-stamped assets; verify the
  actual deployment and identity, not simply branch naming. Do not enable
  uncontrolled previews or use a production project for tests.
- Production: protected environment for high risk; routine environment only
  under existing approved controls. Keep automatic frontend production builds
  disabled when the configured hook provides backend-first ordering. Never
  change production settings to pass a test. Missing deployment hook blocks
  orchestration before the backend; no fallback claiming implicit deployment.
- Staging and production credentials remain separate and restricted. Do not
  expose credentials, private operational details or fixture identifiers in
  public evidence; use the authorised private release record.
- Existing automatic routine/orchestration switches remain unchanged. A manual
  protected backend invocation is for authorised recovery only; it still uses
  exact evidence and does not eliminate frontend and live verification duties.

### Existing configuration switches

| Control | Required behaviour |
| --- | --- |
| RELEASE_ORCHESTRATION | Existing pause switch; leave unchanged unless expressly authorised. |
| AUTO_PRODUCTION_ROUTINE | Existing routine-release switch; protected production is the default. |
| PROD_SITE_ORIGIN | Existing authorised production verification origin. |
| STAGING_PREVIEW_UAT / STAGING_PAGES_HOST | Existing staging preview configuration; dedicated exact candidate is the release target, never an arbitrary head-only branch. |

Use the [release acceptance record](docs/release-acceptance-record.md).
Automated deployment success is not authenticated live acceptance or approval
of actual accounting/tax outcomes. Preserve evidence of all attempts and stop
on unresolved defects, version mismatch or mandatory missing results.

Follow the [release incident and recovery runbook](docs/release-incident-and-recovery-runbook.md) for failed gates, containment and approved recovery.
