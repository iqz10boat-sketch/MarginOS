# Synthetic Demo Walkthrough

## Safety

The seeded records are synthetic. They are not Rentomojo data and must not be described as actual savings, fraud, operating performance or customer outcomes. Run the seeder only against a local environment or a dedicated demo tenant.

## Create the demo

1. Start Docker Compose and confirm the API is healthy.
2. Set `MARGINOS_DEMO_EMAIL` and `MARGINOS_DEMO_PASSWORD` (minimum 12 characters).
3. Enable workspace self-registration only while creating the initial local owner.
4. Run `npm run demo:seed`.
5. Sign in to the web app with those credentials; disable self-registration after initial setup.

The script first attempts login and registers a workspace only after HTTP 401. It generates a unique run prefix per invocation, so each run adds another synthetic dataset. Use a dedicated local demo tenant.

## Seeded workflows

- SpendGuard: vendor, purchase order, partial goods receipt, invoice with deliberate quantity/rate differences, reconciliation and evidence.
- Cost Intelligence: eight completed and two failed activities, direct/shared costs, planned budget and a saved cost-per-completed-delivery run.
- OpsRadar: correlated operational failure events that reference the synthetic failed delivery activity IDs.
- GrowthPayback: campaign spend, twelve pseudonymous acquisitions, monthly subscription economics and cohort metrics.
- Scenario Lab: what-if estimate linked to the saved Cost Intelligence baseline.
- Evidence Copilot: registered read-only questions across the synthetic data.

## Walkthrough

Inspect the invoice exception in SpendGuard, correlated failures in OpsRadar, the completed denominator in Cost Intelligence, CAC/contribution/payback in GrowthPayback, saved assumptions/results in Scenario Lab and the source evidence returned by Evidence Copilot.

All generated values are illustrative outputs from synthetic inputs, not actual customer results.
