# MarginOS — Project Brief

## Product intent

MarginOS is a complementary business-intelligence and decision-support layer for multi-location, operations-intensive companies. It connects source records already held in finance, ERP, logistics, service and marketing systems; it should not silently replace those systems.

## Initial target context

Rentomojo is the initial customer hypothesis, not a confirmed customer or design partner. The repository contains no private Rentomojo data, credentials or integration. All opportunity and value claims require validation with authorised stakeholders and representative records.

## Problems being tested

- Whether finance teams can reduce time spent tracing vendor invoices to purchase and receipt evidence.
- Whether operating cost can be attributed consistently to completed activities.
- Whether operational exceptions can be linked to measurable cost and customer impact.
- Whether acquisition expenditure can be compared with observed customer contribution and retention.
- Whether management scenarios can be reproduced from versioned, explicit assumptions.

## Product principles

1. Evidence before inference.
2. Decimal-safe calculations and explicit metric definitions.
3. Human approval for consequential financial decisions.
4. Tenant isolation at both API and database layers.
5. Synthetic data is labelled and never represented as customer fact.
6. Modular monolith first; split services only when evidence requires it.
7. LLMs are optional interfaces, never authorities for financial arithmetic.

## Current release

The implementation now includes CI-verified first vertical slices for SpendGuard, OpsRadar, Cost Intelligence, GrowthPayback, Scenario Lab, Evidence Copilot and staged CSV Data Imports. Executive Overview is being added as a read-only, role-filtered view across those sources. These slices form an engineering release, not production certification or evidence of a customer deployment.

Remaining work includes broader source imports, contract/rate-card and credit-note workflows, a searchable audit browser, governed reports, workspace administration, adversarial security/performance validation and an approved pilot.
