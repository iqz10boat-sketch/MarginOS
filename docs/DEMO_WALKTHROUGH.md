# Local SpendGuard Demo Walkthrough

This synthetic seeder creates only SpendGuard records. It does not seed the planned modules and does not contain Rentomojo data. Run it against a local environment or dedicated demo workspace only.

1. Start Docker Compose and confirm the API health endpoint is ready.
2. Create a local workspace owner in the web app while self-registration is enabled.
3. Set `MARGINOS_DEMO_EMAIL` and `MARGINOS_DEMO_PASSWORD` (at least 12 characters).
4. Run `npm run demo:seed`.
5. Open SpendGuard to inspect the synthetic vendor, PO, partial GRN, invoice and reconciliation.

The seeded invoice deliberately differs from the PO rate and accepted receipt quantity so reconciliation creates review exceptions. Every run creates unique records. Do not describe generated values as actual company outcomes.
