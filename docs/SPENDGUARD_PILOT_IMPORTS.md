# SpendGuard shadow-mode CSV import contract

This first pilot connector is file-based. It does not require ERP credentials or a live integration.

## Import order

1. **SpendGuard vendor** — sourceSystem, sourceRecordId, name, defaultCurrency; optional taxId/email.
2. **SpendGuard purchase order** — vendorSourceRecordId must reference a vendor imported with the same sourceSystem. One CSV row represents one PO. The linesJson cell contains an array with stable lineId, description, quantity and unitPrice.
3. **SpendGuard goods receipt** — purchaseOrderSourceRecordId must reference an imported PO. linesJson uses sourceLineId values from the PO, with acceptedQuantity and rejectedQuantity.
4. **SpendGuard supplier invoice** — vendorSourceRecordId and purchaseOrderSourceRecordId must resolve; each invoice line references a PO sourceLineId. Header subtotal, tax and total are checked against the lines before staging.

Use a stable sourceSystem name for a system/export. Each sourceRecordId must remain stable across repeated exports. Reusing an ID with a changed payload returns a conflict; it does not silently overwrite history. A commit failure rolls back the whole batch.

## Shadow-mode behaviour

- Imports create the original business records and source-reference mappings only after a reviewer explicitly commits the staged batch.
- Invoice reconciliation is a separate, explicit action after import. It writes review findings and evidence; it never approves, rejects, blocks payment or changes the source ERP.
- Rate and quantity findings are detected exposure for human review, not a determination of fraud, loss or recovery.
- Existing finance systems remain authoritative.
- Import source references are tenant-scoped and their mapping rows are included in RLS.
- Current release uses a bounded CSV file in a JSON request, not a direct object-storage upload.

## Example linesJson value

A purchase-order line cell contains JSON such as:

`[{"lineId":"LINE-001","description":"Refurbishment service","quantity":"10","unitPrice":"100.00"}]`

In CSV, quote the complete JSON cell and double each embedded double-quote to comply with CSV quoting rules.
