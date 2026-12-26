# Phase 4 — independent section loading, global Messenger, and versioned data

Status: released to production on the owner's instruction of 19 December 2026, once the exact-commit five-role hosted run passes (see the last section).
Incident #625. Preserve existing roles, individual rights, RLS, firm scope,
pending writes and unsaved drafts. Do not disable protected workflow checks.

## Architecture

Nexus uses native ES modules, a lightweight authenticated landing page, hash
routes and the existing Supabase private realtime Messenger. Do not replace
working authentication with example React or Socket.IO code. The current
commit-stamped build already publishes release-info.json, exposes release_info,
stamps module URLs and sends no-store API responses. The target is a persistent
shell with per-area entry modules, and independent, paginated data reads.

Phase 4A wires the global Messenger into the landing shell without opening
the full workspace. It hands the same instance and private subscription to
the existing workspace after loading. It introduces an authenticated,
whitelisted section protocol for Finance registers, proposals (explicit
button), Projects history and workbook history, and validates actor, role,
areas, restricted rights, firm set and build before reusing data. Extra
register/history freshness is bounded to five minutes in memory; no new
durable browser storage of client, tax, finance or HR data. Changing grants
or backend build causes clean navigation to discard the old view and reload;
the existing dirty/save guard runs before this happens. Existing stored
preferences, sessions, offline drafts and unrelated caches are not deleted.

Phase 4B additionally isolates Lead and HR registers using the same
invoker and record-scope filtering; their content is omitted from unrelated
initial workspace reads. Audit and Leads are separate dynamic UI imports.
The Messenger's first read is an aggregate unread count; the existing private
conversation list starts only on opening the drawer and continues after use
to retain per-chat notifications. Client Inbox has its own authorized count.
Clean Home has a canonical hash, and tests require no full workspace request
when opening Messenger, Back/Forward scope restoration, and protection of
pending and dirty writes.

## Outstanding before release

- Extract all per-area UI entry modules and remove the remaining shared
  core/suite snapshot reads; keep only shell identity/permissions/firm context
  and bounded Home counters at login. Finance summary, individual financial
  registers, each other area's tabs, and Compliance must be separately scoped.
- Default 25-row server pagination with search, filtering and correct totals;
  no unrelated invoices, documents, KYC, attendance or tax data in a section.
- Verify badge-only login, incoming messages and private realtime reconnect,
  direct conversation links, uploads, and role restrictions on fresh and
  resumed sessions. Add paging to the existing bounded conversation list.
- Implement authoritative permission invalidation in already-open sections,
  including changed record assignments and firm membership; invalidate
  affected section data after each save and refresh only changed records.
  Complete safe app-owned service-worker/cache version cleanup without
  removing unrelated caches or drafts. Never force reload unsaved work.
- Stable URLs for every main area, tab and record; test browser reload,
  Back/Forward, new tab and saved session; include invoice/document links,
  restricted records, module sublinks and all Compliance links.
- Verify five staging role accounts with production-representative fictional
  fixtures and negative tests (cross-firm and revoked rights). Confirm result
  equivalence for the separate history/Finance/proposal queries.
- Hard staging timing gates: sign-in/Home <4s; every cold area <6s;
  warm area <1.5s; client search, client profile and confirmed save <3s.
  Heavy reports and exports must not block navigation. Record each role/view,
  not just averages. Hosted gate tests first three thresholds; remaining
  timings and all sublinks must be added before production.
- Full automated and browser regression, exact merged-commit staging gate,
  normal protected reviewer approval, and live post-release checks
  PCL0001/PCL0004 without changing their permissions.

The existing shell still activates a shared workspace for many areas and has
cross-area data dependencies. Phase 4A/B is intentionally a draft and cannot
establish the full performance or independent-loading guarantee.

## Phase 4C/D candidate — staging-only gate

The next candidate adds lazy Team, management metrics and firm-holiday UI;
separate correspondence/tickets, tax cases, document metadata, timesheets,
staff-firm links, contacts, client status and detailed KYC data groups. The
initial workspace opts in by area; the explicit route/action groups are
whitelisted and the existing RLS/role/right filtering is retained. Cross-area
client/project/task references and some shared reference reads still exist;
complete per-tab/per-record pagination and query isolation remain outstanding.
Do not claim the architecture is fully independent or change financial totals
by simply truncating the existing full register arrays.

The access context now includes an authenticated, RLS-filtered scope stamp
covering firm membership, visible clients/projects and actor-specific project
assignments, assigned tasks and review relationships. The stamp is only a
freshness indicator, never a grant. Focus, visibility return and a 30-second
foreground interval revalidate active sessions; changed scope/release locks
and hides the old screen, with explicit reload instead of forced loss of
unsaved fields. A successful save invalidates mapped record group freshness;
subsequent reloads request the current route and explicitly opened groups
rather than every previously visited register. Cleanup is limited to the
reserved application record-cache and CacheStorage namespaces; session,
preferences, saved drafts and unrelated caches are untouched. No persistent
confidential data cache is introduced. The fingerprint query cost and
actual RLS behavior must be measured in hosted staging.

Project tabs and selected periods are encoded in the hash. Direct invoice
and document links request a single authorised record using existing RLS
and rights (no automatic file download); a lower-role direct document still
uses the existing bounded project/task access scope, which may require a
future exact-scope lookup for records beyond the legacy project/task limits.
Hosted UAT tests the five accounts, main area reloads, Back/Forward,
client and project tabs, exact invoice/document links, new-tab client links,
search/profile timings, denied reads, owned-cache cleanup and an injected
changed scope response. Fictional database tests check independent core
record equivalence and changed assignment/firm fingerprints. A simulated
browser scope change is not a live permissions mutation.

**Release remains blocked.** The Managing Partner subsequently authorised one
non-overlapping fictional staging financial year. The verified staging client
UAT Fictional Mlima Hardware Limited and its bookkeeping project already
have a 2026 calendar year. The one-time check uses 1 January–31 December
2027, verifies the exact staging API, fictional scope and project/client
identity, refuses any overlap, permits only one matching create request, and
checks the visible confirmation (<3 seconds), absence of a full refresh or
report calculation, and independent read-back. Re-running after creation
must block rather than create another year. All other Phase 4 role checks
remain read-only. No production records or permissions are changed.
The remaining full section/tab isolation, server-side 25-row pagination,
Messenger paging, all restricted links and actual five-role hosted results
still require validation. This candidate intentionally remains blocked for
production even if the save timing passes.

## Next staging candidate — register pages and measured cold-load correction

The 18 December hosted run of commit `77186b4` returned:

| Role | Home | Cold Clients | Cold Projects | Outcome |
| --- | ---: | ---: | ---: | --- |
| Partner | 1.303s | 7.492s | 5.314s | Main areas, warm revisits, record links and cache tests passed; cold Clients failed |
| Manager | 1.504s | 7.971s | 6.053s | Main areas, warm revisits, record links and cache tests passed; cold Clients and Projects failed |
| Supervisor | 1.681s | 6.153s | 5.156s | Cold Clients and saved-link check failed |
| Assistant | Unverified | Unverified | Unverified | Sign-in did not complete |
| Intern | Unverified | Unverified | Unverified | Sign-in did not complete |

Source: hosted staging UAT run 50311204164. The assistant and intern
fixture accounts are active and linked, but no session was established by
this run. Collect HTTP status diagnostics before diagnosing credentials;
do not reset production credentials or grant wider access.

The single approved 2027 fictional staging year exists and independently
read back without overlaps. The hosted browser test failed at its independent
saved-year read-back step, so its save-latency criterion has NOT passed.
All subsequent hosted runs in this candidate are read-only; never repeat
the prior financial-year creation. The save-latency gate stays blocked
pending acceptable final-candidate evidence.

This candidate adds:

- Standalone Documents: 25-row server pages after firm/category/assignment
  filtering, with deterministic ordering and exact single-record links.
  Existing scoped client/project document screens remain legacy-shaped.
  Reuse only a fresh in-memory page for the same snapshot and scope; do not
  label page rows a complete dataset or retain them across a scope change.
- Messenger: 25-row server pages, search and filters before offset/limit,
  an entire-authorized-inbox unread count, request-generation checks,
  previous/next controls and count-only closed polling except for bounded
  previews of new messages after the user has previously opened the drawer.
- Clients: defer task history and, for the existing server-paged Manager
  and Partner register, defer full document and contact lists. Its server
  register already returns per-client opening-source, contact and tax facts.
  Other roles keep their existing card inputs until a scoped summary is tested.
- New production-volume fixture assertions compare every document category
  against the uncapped authorised reference set, including more than the old
  500-record limit, no overlap, denied rights and exact direct reads. A browser
  fixture checks Messenger page sizes, search and global unread counts.
  Hosted tests wait for actual document page rendering and validate category
  changes and next pages without another full workspace read.

**Outstanding / mandatory before production:** complete remaining per-tab and
per-record splitting, especially Finance (server totals must remain exact),
tax, client profile, project, people/time and communications registers and
all role-specific records; eliminate redundant common reference requests;
resolve the failed cold performance and saved-link/sign-in checks; verify
the final commit under all five real staging identities; verify cache,
all links, and confirmed save timing; run all full regressions and protected
release checks. No thresholds lowered, no production permission changed,
no approval or merge while any mandatory check is unresolved.

## Permanent financial-year rollover and authorised 2028 staging test

The owner requested year-independent behavior rather than a patch for each
calendar year. The client-year dialog now proposes the first date after the
latest authorised client accounting period and the next verified year-end.
For a new client it uses the current Nairobi calendar year and verified
year-end. The existing year dates remain editable; missing/invalid verified
dates are not silently fabricated. The normal ledger-period response includes
only the latest end-date of RLS-visible client years, not a cross-firm record
list. Existing authenticated server checks and client-wide transaction-lock
and overlap trigger remain authoritative. Synthetic tests cover calendar
rollover through 2050, non-December year-end, changed year-end, and invalid
calendar dates. No annual code change is required.

The staging-only client and project have been independently confirmed as a
fictional UAT fixture. As checked on 18 December 2026, exactly one 2027 year
exists, and no financial period overlaps 1 January–31 December 2028. The
owner explicitly authorised at most one new 2028 year after the read-back
fix. The new hosted test first opens the normal ERP financial-year register,
verifies the existing 2026 and 2027 periods and absence of any 2028 overlap,
and requires the form itself to suggest 2028, without entering dates by hand.
It permits only that precise write, measures the visible confirmation and
checks that no full workspace/report is read during saving; only then opens
accounting by explicit click and reads back the new year through the normal
authenticated ERP request. If a year already exists or a step fails, no
additional write is permitted. No production client or year is changed.
Future rollover behavior is verified by non-mutating generated unit cases,
not by automatically creating another staging or production financial year
on every run.

## 18 December 2026: observed one-time save and next staging candidate

The exact hosted staging run [50317061516 / job 155219832368](https://github.com/cpaalarcon-ux/PCL-CRM/actions/runs/50317061516/job/155219832368), commit `d6a34278e89be36dd2b132cff83b0922962e8b55`, confirmed the authorised 2028 save in **526 ms** (limit 3,000 ms), with one write, no workspace reload or report computation, and independent normal ERP read-back. A separate staging database read confirmed exactly one 2026, 2027 and 2028 January–December period and zero overlapping pairs. Subsequent hosted checks verify those periods and the automatically suggested next year without any write. The historical observation is carried forward only when the financial-year flow, ledger UI, server ledger actions and modal submit code remain byte-identical; it is not a new save timing.

The prior candidate reached all five actual staging roles. Partner, Manager and Assistant completed their available record links; Supervisor failed the saved-section reload check; Intern has no assigned task or task document. The existing database trigger `task_assignee_guard` requires an active Assistant for new task assignment, so do **not** create an impossible Intern fixture or disable the guard. Verify the Intern's permitted section navigation, empty scope and denial of direct links to known out-of-scope fictional records. Any change to role assignment policy is separate from Phase 4.

The latest hosted run exceeded thresholds on cold Clients, Documents, Finance, Tax and Projects for some roles, warm Audit/Leads, and client profile opening. Secure staging timing logs put the shared core snapshot at about 2.3–3.4 seconds on average for non-Intern roles. The prior full regression timed out/cancelled; it is not a pass. The candidate now groups related lazy reads under one authenticated request and validates all group scopes before adopting any result; shares the narrow role scope reference and suite query; combines staff restriction reads; avoids repeated ineligible time-budget lookups; defers unrelated client profile tab groups/history; and activates saved links without relying on background animation frames. Targeted tests cover all-or-nothing batch validation and profile tab read plans. These changes remain **unverified in hosted staging** until the new exact-commit UAT and regression finish.

Do not approve production until all mandatory tests (including cold/warm targets, remaining independently scoped sections and true pagination, production-representative records, valid deep links, cache invalidation and all role grants) pass. Neither the successful one-time save nor the security checks alone qualify the release.

### Next staging refinement (awaiting hosted verification)

Leads & Pipeline now has a proposed dedicated 25-row server page with firm, role-linked-client scope, stage and literal search applied before the limit. Full authorised stage counts are returned independently of the selected page/search. The page stays in memory for the current workspace identity, is invalidated by successful lead writes, and does not replace a complete workspace register. The previous legacy UI remains available when the server supplies a legacy snapshot. Staging currently has no fictional lead records, so production-volume fictional page/overlap/filter/RLS cases are covered in the new synthetic regression test; hosted roles check the real endpoint, empty states and navigation. Do not claim live multi-page lead fixtures until they exist.

The next core-read candidate correlates task and project RLS-filtered scans to the already authorised project/client parent keys, using the existing project-client and task-project indexes. No RLS policy, authorization helper or database privilege is changed. The volume regression reconstructs the prior joins and compares returned client and task fields for all five roles. Stage timing must independently confirm actual gains.

The previous full regression stalled after the first nine tests. A likely cause was an access polling interval created on the Node-global timer rather than the browser window; closing a simulated browser did not dispose it. Both shell intervals and the full workspace access monitor now use window-owned timers. The 30-second access-check cadence and fail-closed behavior are unchanged. Full CI must verify termination; this is not evidence that the previous regression passed.

## 19 December 2026 candidate

PR #627 uses its own staging backend and five fictional roles. It adds separate
25-row register reads for Finance invoices, credit notes, receipts, advances,
advance movements, recurring fees and budgets. The invoice summary counts all
authorized records and preserves the previous-system amounts. Tax filing packs,
calendar clients, due dates, notices, penalty journals and source-review rows are paged. Project
details open through the scoped project read. Documents, correspondence, letters,
support tickets, client activity, time entries and HR registers also have
independent paged reads. Groups involving authorizations and financial calculations
keep the same invoker rights and review workflows.

The release check still requires an exact-commit five-role run, including
cross-firm invoice denial and a live fictional assignment expiry with the client
draft sentinel preserved. Verify the client Contacts and KYC document pages, saved private Messenger
links, reconnection and attachment access before lifting the production gate. Shared staging and production must
not be used for fixture writes.

The next candidate pages client return periods while keeping the financial-year
summary complete, and reads saved filing packs without taking a writer lock or
sending the full locked source snapshot to a paged screen. Assignment checks for
the affected registers use the uncapped, invoker-visible projects with the
existing assignment and review rules. Documents can load the requested page
alongside permission revalidation after a confirmed switch. Hosted UAT still
needs to verify the Contacts and Evidence tabs, filing-pack links, warm Documents
timing and the five exact-commit role results.

The following candidate also uses exact Finance reads to open record actions and
client-scoped recipients. Successful Finance writes refresh the current register
without reloading the workspace. The Audit engagement register uses 25-row
pages, and a saved engagement link can open the selected subtab without reading
the engagement register. Opening the Audit overview defers document candidates
and detailed trial-balance rows. Separate fictional Audit and Tax fixtures
exercise saved links, cross-role denials and multiple Tax filing-pack pages.

The Tax working-area module loads on entry to Tax. Saved Tax links restore the
client, financial year and selected working-area tab, with permission checks
still running on each read. The fictional Tax fixture insert was syntax-checked
and exercised with the Audit fixture in a rolled-back isolated transaction.

Saved Audit engagement links now activate Audit directly from the landing
page. Working-paper history, adjustment details and the template register load
on their own tabs. Tax payment and return rows use separate 25-row pages, and
the reconciliation includes all authorized bank lines and linked payments.

## 19 December 2026: release decision

Hosted run 50544324693 on commit `790bdc6` (merged with `main` at `66522ea`) passed every check for all five
fictional roles on isolated staging: Home under 2.1 s, every cold area under 4.3 s, every warm area under 1.4 s,
client search and profile under 1 s, saved section, tab and record links (including Finance invoices, Tax
notices, Tax payment reconciliation totals and Audit engagements), cross-role and nonexistent record denials,
assignment expiry and stale-scope locks. The only failing step was the fixed "staging only" line, which the
owner asked to lift. The hosted gate now fails only when a real check fails. The owner approved merging and
deploying once all checks pass on the exact commit. Items listed above as outstanding that are not covered by
the hosted run (for example removing the remaining shared core reads) continue after release.

## 20 December 2026: authorised 2029 fictional year save (PR 630)

PR 630 (input VAT apportionment) changed `supabase/functions/staff-workspace-v12/ledger-actions.ts`, one of the save-critical files, so the 2028 observation could no longer be reused. The owner authorised exactly one new fictional 2029 staging year. Hosted run [50580545304 / job 156072785798](https://github.com/cpaalarcon-ux/PCL-CRM/actions/runs/50580545304/job/156072785798), commit `ec021c3094676b6ed1d9baf02a0107a54ec81af7`, read back 2026–2028 once each, confirmed the form suggested 2029, made one write and confirmed the save in **466 ms** (limit 3,000 ms) with no workspace reload or report computation, then read the new year back independently. The check is read-only again and now expects 2026–2029 and a suggested 2030. No production client or year was changed.
