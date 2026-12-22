# MarginOS — Validation and Pilot Proposal

## Purpose

This is a proposed discovery/pilot structure for an operations-intensive rental or service-network business. It is not a claim that Rentomojo has agreed to participate or that a production problem has been confirmed.

## Discovery before integration

1. Select one finance/operations workflow and one accountable business owner.
2. Map the existing ERP, vendor, purchase-order, goods-receipt and invoice sources.
3. Confirm record identifiers, currencies, tax treatment, data ownership and retention requirements.
4. Obtain written authorisation for a limited, read-only sample export.
5. Agree a baseline using current reconciliation time, exception handling effort and verified outcomes.
6. Define acceptance criteria with the finance controller before ingesting data.

## Suggested first pilot boundary

- One business unit or city.
- A small, pre-agreed set of vendors.
- Historical records from a bounded period.
- Vendor, contract/rate, PO, GRN and invoice source files only.
- Shadow mode: MarginOS identifies evidence for review; existing finance controls remain authoritative.
- No automatic invoice approval, payment blocking or vendor fraud labels.

## Measurement

Measure import completeness, reference match rate, exception precision after human review, false-positive reasons, time to collect evidence and reviewer handling time. Separate detected exposure from accepted discrepancies and realised recoveries. Report the denominator and currency for every rate or amount.

## Security and governance prerequisites

Data-processing approval, least-privilege source export, tenant access policy, retention schedule, secure file transfer, named reviewers, audit access and deletion/exit procedures are required before any real company data is used.

## Exit decision

Proceed only if the customer confirms the workflow is valuable, data quality is sufficient, results are repeatable, false positives are acceptable and the product fits alongside existing systems. Otherwise, revise the problem hypothesis rather than claiming savings.
