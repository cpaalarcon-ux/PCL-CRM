# VAT apportionment statutory review (21 December 2026)

## Effective-date treatment

- VAT Act s.17(6): use the period's taxable share for mixed input; direct taxable and ordinary exempt use remain separately identified.
- The former s.17(7) threshold ceased on 27 December 2024 (Tax Laws (Amendment) Act 2024, Act No. 12, s.19(b), Gazette pp.257, 268). Entirely earlier periods retain the historical >90% and <10% behavior. Periods starting on or after commencement use proportionate VAT regardless of the firm's previous setting. Mixed purchases in a period straddling 27 December require verified transitional treatment; the system leaves the ratio unavailable and blocks submission and posting.
- Locked/filed snapshots are retained. The old configuration setting and its applied migration are not rewritten; the calculation no longer reads the setting and the application's save action rejects overrides. The policy screen is informational.
- For periods ending from 1 July 2026, the preparer must affirmatively assess the new sections 17(7)–(8) / 17A, with existing independent review and locking preserved. Qualifying security-agency supplies are routed to the Tax Lead and blocked pending a dedicated documented direct-attribution workflow. A simple s.17A reversal uses the existing signed adjustment, with linked project stock evidence, original claim/deduction method and exemption date described; do not enter it twice. Refer complex netted adjustments for separate review. Review declaration is stored in the existing adjustment evidence field so amendment source protections remain unchanged.
- Current official KRA workbook inspected read-only: [VAT3 15.0.14 (December 2026)](https://www.kra.go.ke/images/publications/VAT3_Return-15.0.14-122026.xlsm). O_VAT_Due lines 16 (directly exempt), 17 (common), 18 (common disallowance), 19 (deductible), and line 20 (VAT due/credit) form the reconciliation. F/G uses taxable value in its VAT formula; the internal schedules are not CSV upload templates. The 2-decimal percentage in iTax corresponds to the four-decimal fraction in this calculation; rounding individual ledger rows differs from aggregate worksheet rounding, particularly signed credits. The bridge explicitly estimates the O-line calculation and shows any difference. It does not execute or validate the official workbook.
- Before submission and independent lock of an apportioned return, record the applicable actual workbook version, selected method, linked validated project worksheet, actual O lines 16, 17, 19 and final payable and credit carried forward. Use full eligible inputs after other restrictions with O lines 16/17, OR the KRA-permitted reduced invoice claim route with both O lines 16/17 zero. Exact deductible input and final payable/credit must tie to the case. A variance requires resolution and independent reviewed evidence; never duplicate apportionment, invent adjustments, alter posted journals, or submit a real filing as a test. Historical locked/filed snapshots are preserved.

## Verification

Tests cover 5%, 10%, 50%, 90%, 95%, both sides of the commencement date, a crossing-period block, historical snapshots, separation of direct and mixed use, stock-adjustment evidence, security-agency referral, and VAT3/journal tie-out. Full regression, five-role hosted UAT, and a fictional mixed-supply filing/ledger/TB end-to-end check are still required on the exact proposed revision before any protected production deployment.

## Primary sources

- [Tax Laws (Amendment) Act 2024 Gazette](https://archive.gazettes.africa/archive/ke/2024/ke-government-gazette-acts-supplement-dated-2024-12-13-no-215.pdf).
- [KRA January 2025 iTax enhancements](https://www.kra.go.ke/images/publications/iTaxSystem-Enhancements-and-Resolution-of-Defects-for-January-2025.pdf), page 3.
- [Finance Act 2026 Gazette (KRA copy)](https://www.kra.go.ke/images/publications/Finance-Act-2026.pdf), s.1, ss.27–28.
- [KRA VAT auto-populated return FAQ](https://www.kra.go.ke/helping-tax-payers/faqs/the-vat-auto-populated-return).
