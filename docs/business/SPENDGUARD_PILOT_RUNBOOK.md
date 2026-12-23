# SpendGuard shadow-mode pilot runbook

## Gate 0 — data and security approval

Before customer data is loaded, the customer and MarginOS owners must agree the data-processing scope, permitted fields, transfer path, access list, retention window, deletion method, backup handling and incident contact. The current build does not yet include a self-service data-subject erasure or retention-expiry workflow. Do not load personal data or confidential production exports until a tested disposal process and security review are approved. Begin with synthetic or appropriately anonymised non-personal samples.

## Gate 1 — agree workflow and baseline

1. Name one finance process owner and at least one reviewer.
2. Select one city/business unit, a bounded vendor set and historical period.
3. Record current invoice volume, manual review time, evidence collection time and exception reasons.
4. Agree scorecard definitions and decision thresholds before importing any sample.
5. Confirm source-system IDs for vendors, POs, PO lines, receipts and invoices.

## Gate 2 — prepare and validate exports

Create four CSVs using the downloadable MarginOS examples:

1. Vendor master.
2. Purchase orders, including stable lineId values inside the linesJson cell.
3. Goods receipts, using the matching PO sourceLineId values.
4. Supplier invoices, using the matching vendor, PO and PO sourceLineId references.

Use one stable sourceSystem name across the export set. Keep sourceRecordId values stable across reruns. Do not replace a source record using the same source ID with a changed payload; reconcile the source extract and issue a new controlled export instead.

## Gate 3 — stage and commit

1. Log in as a role with spend.write.
2. Stage the vendor CSV; inspect headers and every row; commit.
3. Stage the purchase-order CSV; verify vendor source references; commit.
4. Stage the goods-receipt CSV; verify PO and line references; commit.
5. Stage the invoice CSV; verify source references and line/header arithmetic; commit.
6. Stop on any invalid row, missing source reference, changed-payload conflict or currency mismatch. Correct the source export with the data owner and stage a new batch; do not edit historical rows manually.

Each batch is atomic. A commit failure rolls the entire batch back. The source ERP remains authoritative.

## Gate 4 — reconcile and review

1. Run invoice reconciliation as a separate, explicitly authorised action.
2. Review each finding against the original PO, receipt and invoice.
3. Record the human disposition and an evidence-based note.
4. Keep detected exposure separate from confirmed discrepancies, approved adjustments and realised recoveries.
5. Do not trigger approvals, rejection, payment or ERP write-back from MarginOS.

## Gate 5 — report and close out

1. Use SpendGuard Reports to inspect reconciliation coverage, open/reviewed findings and per-currency detected exposure.
2. Use Audit Log to inspect authorised import, reconciliation and reviewer actions.
3. Complete the agreed scorecard with the finance owner.
4. Reconcile findings and metrics to customer-authorised source records.
5. Decide whether to extend, stop or start separate production-integration discovery.

## Operational constraints

The current release uses bounded direct JSON CSV transport; it is not an object-storage upload service. It does not run background import workers or provide live ERP/CRM connectors. No customer data should be loaded until Gate 0 is satisfied.
