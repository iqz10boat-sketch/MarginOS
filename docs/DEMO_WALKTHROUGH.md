# Local Demonstration Walkthrough

## Current demo status

A fully connected synthetic demonstration dataset is not included yet. Do not show fabricated vendor or financial values as customer outcomes.

## Available workflow in the current branch

1. Start the local stack using the README instructions.
2. Register a workspace owner while self-service signup is enabled.
3. Open SpendGuard and create a vendor.
4. Use the API contracts to create a PO, one or more GRNs and an invoice referencing the same PO line.
5. Reconcile the invoice with a fresh Idempotency-Key value.
6. Inspect the run result, exception codes, expected/actual values and linked record identifiers.
7. Resolve an exception with a human-authored note.
8. Inspect the audit record in the database.

## Next demo increment

Add a deterministic synthetic data generator whose fixture IDs and expected discrepancies are stable in tests. It should include clean matches, partial receipts, over-billing, rate variances, duplicate invoices, delayed operations and different acquisition cohorts. Every seeded screen should carry a prominent SYNTHETIC DATA label.

## Presenter cautions

- An exception is not proof of fraud.
- Detected exposure is not a confirmed recovery.
- A synthetic example is not a customer result.
- Reconciliation does not approve, reject or pay an invoice.
