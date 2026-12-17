# PCL Nexus automated release pipeline

One authorisation, one complete release. This file says how a change travels from an approved pull request to
live production, and which GitHub and Cloudflare settings it relies on.

## Flow

| Stage | Where | Who |
|---|---|---|
| Pull request into main | GitHub | Developer or Claude |
| Automated regression tests | `Staging browser UAT` workflow | Automatic |
| Staging browser UAT | `Staging browser UAT` workflow | Automatic |
| Security checks | `Release checks` workflow | Automatic |
| Release risk assessment | `Release checks` workflow | Automatic |
| Staging backend verification (deploys the PR to staging) | `Staging backend deploy` workflow | Automatic |
| Staging hosted UAT (branch preview + staging server) | `Staging backend deploy` workflow | Automatic |
| Merge into main | GitHub auto-merge once required checks pass | Automatic |
| Release authorization (staging checks on the merged commit + risk since the last production release) | `Release orchestration` | Automatic |
| Production backend | `Production backend deploy` (called) | Automatic for routine releases; **Partner approval** for high-risk ones |
| Frontend deployment | Cloudflare Pages (deploy hook once automatic builds are off) | Automatic |
| Production verification | `Production verification` (called) | Automatic |
| Release completion report | `Release orchestration` summary | Automatic |

### Risk rules (`scripts/release-risk.mjs`)

A release is **high risk** when anything not yet in production touches database migrations, financial
calculations, tax, payroll, authentication or access, or the release machinery itself, or when no earlier
production deployment can be found. High-risk releases always go through the protected `production` environment.
Only routine releases may use `production-routine`, and only when the repository variable
`AUTO_PRODUCTION_ROUTINE` is `true`. The routine path refuses to apply database migrations.

### Switches (repository variables)

| Variable | Effect |
|---|---|
| `RELEASE_ORCHESTRATION=off` | Pauses automatic production releases; manual `Production backend deploy` still works |
| `AUTO_PRODUCTION_ROUTINE=true` | Lets routine releases deploy without approval through `production-routine` |
| `PROD_SITE_ORIGIN` | Production web address for live verification (default `https://pclnexus.com`) |
| `STAGING_PREVIEW_UAT=true` | Pull-request hosted UAT opens the branch's own Cloudflare preview instead of the shared staging site |
| `STAGING_PAGES_HOST` | Cloudflare staging Pages host for branch previews (default `pcl-crm.pages.dev`) |

## GitHub settings (Settings, done by an administrator)

1. **General → Pull Requests**: Allow merge commits on, Allow squash merging on, Allow rebase merging unchanged,
   Allow auto-merge on, Automatically delete head branches on.
2. **Actions → General**: Actions enabled; Allowed actions = GitHub-owned and specified actions, with
   `slsa-framework/slsa-github-generator/*` listed (used by the SLSA workflow); Workflow permissions = Read
   repository contents; "Allow GitHub Actions to create and approve pull requests" off.
3. **Branches → main** (classic protection; the existing ruleset already blocks deletion and force pushes):
   require a pull request (0 approvals, keep as now), require status checks, require branches to be up to date,
   require conversation resolution, do not allow bypass. Add required checks **only after each has run green on a
   pull request**: `Automated regression tests`, `Security checks`, `Staging browser UAT`,
   `Release risk assessment`, then `Staging backend verification` and `Staging hosted UAT`.
4. **Environments**:
   - `production`: required reviewers = Partner or authorised administrator, deployment branches = `main`.
     Keeps the existing PROD_* secrets and variables.
   - `production-routine` (new): no reviewers, deployment branches = `main`. Leave it **without** secrets until
     the routine path has been tested; then add the same PROD_* names with restricted credentials.
   - `staging` is not used as a GitHub environment; staging secrets stay as repository secrets.
5. **Secrets**: keep the existing ones. Add `CLOUDFLARE_PAGES_DEPLOY_HOOK` (repository secret) only when
   Cloudflare's automatic production builds are switched off.

## Cloudflare (Workers & Pages)

- Production project `pcl-nexus-production`: Git repository `cpaalarcon-ux/PCL-CRM`, production branch `main`,
  build command `node scripts/build-site.mjs --env production --out dist`, output `dist`, custom domain
  `pclnexus.com`. Keep automatic production builds **on** until a release has gone through the orchestration.
  Then create a deploy hook for `main`, save its URL as `CLOUDFLARE_PAGES_DEPLOY_HOOK`, and turn off automatic
  production deployments, so the frontend only goes live after the backend.
- Staging project `pcl-crm`: production branch `backend/staging-foundation`. Pull-request hosted UAT tests the
  shared staging site against the staging server running the pull request. To test each branch's own frontend,
  turn on preview deployments for all branches, add the preview addresses to the staging function's
  `PCL_ALLOWED_ORIGINS`, then set `STAGING_PREVIEW_UAT=true` (on 17 Dec 2026 the branch preview did not exist and
  the staging server refused its origin with HTTP 403).
