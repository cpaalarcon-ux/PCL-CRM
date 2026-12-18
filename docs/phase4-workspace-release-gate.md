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
