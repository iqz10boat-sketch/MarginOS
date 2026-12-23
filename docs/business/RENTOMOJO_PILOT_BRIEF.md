# MarginOS — SpendGuard shadow-mode pilot

**Discussion draft for Rentomojo.** This proposal is for discovery only; it does not imply an existing customer relationship, endorsement, approved integration or access to Rentomojo systems or data.

## The problem to validate

Finance and operations teams need to compare supplier invoices against purchase orders and accepted goods receipts, then collect source evidence to resolve discrepancies. The pilot question is whether MarginOS can make that review process faster and more consistent without changing the customer's existing ERP, approval or payment controls.

## Proposed pilot

A paid, time-boxed, shadow-mode evaluation of one bounded invoice workflow:

**Vendor → Purchase Order → Goods Receipt → Supplier Invoice → Evidence-backed discrepancy review**

Start with one city or business unit, a named finance owner, an agreed small vendor set and a limited historical period. Final record counts and dates are agreed after discovery and data-quality review.

## What MarginOS provides

- Staged CSV imports for vendor, PO, receipt and invoice records with stable source identifiers and row-level validation.
- Links from invoice lines back to PO lines and accepted receipt quantities.
- Deterministic price and quantity findings with supporting evidence.
- A human review workflow; no automatic invoice approval, rejection, payment or write-back.
- A SpendGuard report with reconciliation counts, open/reviewed findings and detected exposure grouped by currency.
- A read-only audit history for permitted reviewers.
- A close-out report with data-quality findings, reviewed exception outcomes and a recommendation on whether to proceed.

## Customer prerequisites

- Written approval for a limited source-data export and its permitted use.
- Vendor, PO, goods receipt and invoice data with stable record IDs and line references.
- A customer-approved secure transfer method and an agreed retention/deletion schedule.
- A finance owner and reviewers to validate findings and record dispositions.
- Baseline measurements for current invoice review time, exception volume and evidence collection effort.

## Success scorecard

Agree targets with the customer before importing data. Measure import completeness, PO/GRN/invoice reference match rate, exception precision after human review, false-positive reasons, reviewer handling time, time to collect evidence and discrepancy dispositions. Keep detected exposure, accepted discrepancies, actual recovery and measured time savings as separate measures.

## Operating and security boundaries

- MarginOS runs in shadow mode against customer-approved exports.
- The existing ERP, approval and payment workflow remain authoritative.
- No production credentials, live ERP writes, automated payment actions or autonomous approvals are requested.
- Currency is not converted or combined without an approved FX policy.
- Customer data is not loaded until security, privacy, access, retention, deletion and transfer requirements have been reviewed and approved.
- The current build is an engineering MVP, not a security certification or production SLA.

## Commercial proposal

**Paid pilot fee:** [agree fixed fee and payment schedule]  
**Pilot duration:** [agree after discovery]  
**Scope and source-record limits:** [agree after sample-file review]  
**Customer sponsor / finance owner:** [name and role]  
**Decision date:** [date]

The pilot fee covers the agreed setup, bounded import, shadow-mode evaluation, review sessions and close-out report. Any production deployment, live connector, additional business unit or ongoing subscription requires a separate scope and commercial agreement.

## Requested next step

A discovery session with the finance/process owner and technical data owner to map the current process, inspect an anonymised sample export, agree the baseline and decide whether a paid pilot is appropriate.
