# Staff workspace performance incident, 18 December 2026

## Evidence and scope
Live release PR 621 established release integrity. A real Manager account could open all main areas but intermittent LANDING_ERROR / WORKSPACE_ACTIVATION_ERROR persisted after refresh. The original Home and full workspace reads allowed 15 s and 30 s respectively; authenticated server requests sometimes completed later. Production aggregate pg_stat_statements showed a frequently executed full workspace JSON snapshot averaging 15.7 s, with a maximum observed duration of 94.4 s. These are aggregate historical statistics, not per-role timings.

## Hotfix
- Retain the existing RLS invoker, firm and record-scope filters, action authorization and session controls. Share materialized RLS-filtered active client/project/task/work-period relations across subqueries; reuse the document batch index lookup and expected-hours join. Do not change policies, credentials, grants or database schema.
- Continue to support the legacy full snapshot request. The new web client requests work and document history modules only as needed; previously loaded modules are included on subsequent refreshes. Common cross-area data remains intentionally shared. Skip suite datasets only where the existing authorization filters already suppress the result.
- One bounded read-only retry on timeout, transport failure or selected transient gateway errors, with a fresh session check. Never repeat logins, token refreshes, uploads, attendance or writes. Do not retry 401/403, rate limits or permanent errors. Longer read deadlines are a recovery net, not a performance target.
- Emit safe PCL_WORKSPACE_DB_TIMING diagnostics for slow and failed database read phases (role, fixed phase, elapsed time, outcome). No identity, SQL text, record payload or credentials.

## Release gate
- Actual old/new SQL result equivalence under fictional staging Partner, Manager, Supervisor, Assistant and Intern RLS contexts: all 24 fields matched (array comparison independent of ordering).
- Local read-policy tests: retry allowlist, single retry, failure handling, module selection and sanitized diagnostics.
- CI synthetic relational workload: 212 clients, 126 projects, 1,800 tasks, 600 documents and 10,000 notifications with test RLS, using the real snapshot SQL. This is not a copy of production data or a substitute for authenticated hosted staging.
- Hosted staging must sign in all five fictional roles, inject one read transport failure, open every main area allowed to each role, verify the same firm list, and reload the existing session. Record Home, first area and resume timings; keep normal release and regression checks mandatory.
- After production deployment, recheck real affected staff fresh and resumed sessions. Inspect the sanitized timing phases and request latency; confirm no repeated landing/activation errors. Do not mark the incident closed until actual staff confirm. No production approval based on synthetic or staging equivalence alone.

The complete conversion of shared cross-area data into independently paginated per-module reads is a subsequent architectural improvement, contingent on preserving dashboard and cross-area correctness.
