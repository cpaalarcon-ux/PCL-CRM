# Phase 4 — independent section loading, global Messenger, and versioned data

Status: Phase 4A/B development only. **Do not merge or deploy to production.**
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
