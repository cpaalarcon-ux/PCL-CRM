# PCL Nexus repository instructions

Follow the [Development, Testing and Release Control Framework](docs/development-testing-release-framework.md)
for every change. It is the standing policy for humans and coding agents.

- Start with actual current main, PR heads, issues, dependencies, affected
  business requirements and current release state. Preserve concurrent changes.
- Work on a separate branch. Maintain existing functionality, legal entities,
  access/RLS, maker-checker, audit trails, data integrity and security.
- Use only authorised fictional staging cases and five separate role identities.
  No real tax filing or production test writes; no repeated one-time fixture
  creation; never request or disclose credentials or private evidence.
- Keep shared staging candidates serialized. Do not move shared foundation or
  the dedicated preview during another candidate's tests. Use an expected-head
  guard when advancing the dedicated ref to the verified exact commit.
- Before shared-staging mutation verify live source and dedicated preview refs,
  published frontend identity and complete migration history. Hold the deployment
  lock through required hosted checks; diagnostics are not acceptance evidence.
- New schema-changing PRs require an approved isolated staging target; keep them
  blocked if unavailable. Applied migrations are immutable; corrections are forward-only. Fail closed
  on schema drift, missing migration, mixed release, incomplete evidence or
  permission denial. Never change production settings or test limits to pass.
- Document expected and actual unit, financial, regression, role, scope, timing,
  migration, and business outcomes. Skipped or superseded mandatory results
  never count. Independent review is not supplied by the developer.
- Merge only after exact candidate evidence is green; high-risk production
  requires protected Partner approval. Deploy backend before frontend; verify
  live HTML, manifest, backend identity and authorised access before closure.
- Use the private release acceptance record for internal evidence and share
  only sanitised references in this public repository.

- Follow the [incident and recovery runbook](docs/release-incident-and-recovery-runbook.md)
  when any release gate or live access fails. Do not substitute retries for diagnosis.
