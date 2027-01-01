# Restore drill (production project pcl-erp-production)

Purpose: prove that the database and the stored files can be brought back, and record how long it takes. This is a go-live gate (PRODUCTION_BACKEND_PLAN.md, section 8). A restore has NOT yet been done; this document and `ops/restore-check.sql` prepare it.

## What is backed up, and what is not
- Database: Supabase backups of the project. Check in the Supabase dashboard (Database, Backups) which kind the plan gives: daily backups only, or point-in-time recovery (PITR). Write the answer in the drill record below. Daily backups can lose up to a day of work; PITR can lose seconds.
- Stored files: Supabase database backups do NOT include file bytes. Files need their own copy. Today there is none, so a restore of the database alone would leave documents pointing at missing files. `ops/restore-check.sql` section 2 shows this as "documents with no stored file". Official letters are in the same position: their signed PDFs, drafts, proofs of delivery and earlier letters show as "letter files with no stored file".
- Optional later: a nightly off-site copy of files (and a database dump) to write-once storage. Not approved or built (decision of 1 Dec 2026).

## Baseline taken on production, 4 Dec 2026 (read-only)
189 clients, 14 staff, 108 documents, 49,381 audit events, 132 stored files (about 6.5 MB), database 189 MB, 316 migrations applied, latest 20261221050000. Checks: documents with no stored file 0; tables without row level security 0.

## Drill steps (the owner holds the Supabase and Cloudflare sign-ins)
1. Note the time. Run `ops/restore-check.sql` on production and save the output (the "before").
2. In the Supabase dashboard, restore the latest backup (or a PITR time) into a NEW scratch project. Never restore over production. Note how long it takes.
3. Run `ops/restore-check.sql` on the scratch project (the "after"). Counts may be lower only by work done after the backup point. Section 2 must be zero on both.
4. Files: download the stored files from production (dashboard or the storage API with the service key) and upload them to the scratch project. Re-run section 2: "documents with no stored file" must be 0.
5. Sign-in test on the scratch project: deploy the Edge Function to it, open a client, download one document. Do not email or message anyone from it; it holds real client data, so delete the scratch project afterwards.
6. Record the times and result below. The target times are decided by the owner (production plan, step 7).

## Drill record (fill in)
| Item | Result |
|---|---|
| Backup kind (daily or PITR) | |
| Backup point restored | |
| Database restore time | |
| Files copy time | |
| Counts match, section 2 clean | |
| Sign-in and one document download | |
| Done by, date | |
