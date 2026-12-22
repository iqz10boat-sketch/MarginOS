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

The first implementation increment establishes the application shell and a SpendGuard slice: workspace registration/login, RBAC foundation, tenant-aware PostgreSQL, vendors, purchase orders, goods receipts, invoices, reconciliation runs, exceptions, resolution records and audit events.

Everything else remains a planned module until its end-to-end acceptance criteria are implemented and tested.
