# Local MarginOS shadow-mode demo

This seeder creates fictional records only. It does not use Rentomojo data, credentials or integrations and must not be described as customer results. Run it only in a dedicated local demo workspace.

## Prepare the workspace

1. Start Docker Compose and confirm `/health/ready` reports PostgreSQL ready.
2. Create a dedicated local owner account while `ALLOW_SIGNUP=true`.
3. Set `MARGINOS_DEMO_EMAIL` and `MARGINOS_DEMO_PASSWORD` to that account's credentials.
4. Set `ALLOW_SIGNUP=false` after the owner is created.
5. Run `npm run demo:seed`.

## What the seeder creates

The seeder exercises the same staged CSV workflow intended for a shadow-mode customer pilot. It imports one fictional vendor, two purchase orders, two goods receipts and two invoices, then reconciles the invoices separately.

- **Matched control:** PO quantity, accepted receipt quantity, invoice quantity and unit rate agree.
- **Review case:** the invoice rate differs from the PO rate and invoiced quantity exceeds accepted receipt quantity. MarginOS should produce rate and quantity findings for a human reviewer.

Every run uses unique source IDs, so repeated runs create separate sample records.

## Walkthrough

1. Open **Data Imports** and inspect the staged/committed history.
2. Open **SpendGuard** and inspect both invoices and their reconciliation evidence.
3. Open **Reports → SpendGuard Reports**. Compare matched and needs-review counts and inspect INR exposure.
4. Open **Audit Log** with an authorised audit role and inspect source-import and reconciliation actions.
5. Use the sample CSV templates in Data Imports to understand source-system and source-record ID requirements.

## Interpretation limits

Detected exposure is a source-derived review signal, not confirmed loss, fraud or recovered cash. The matched case is a synthetic control. No time-saved, false-positive, recovery or business-savings claim can be made from this dataset. A paid pilot requires customer-approved data, an agreed baseline and human-validated outcomes.
