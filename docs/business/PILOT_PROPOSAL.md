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


## Paid-pilot offer shape (to validate with the customer)

Propose a fixed-scope, time-boxed evaluation rather than a broad platform rollout:

- **Workflow:** vendor → purchase order → goods receipt → invoice → evidence-backed discrepancy review.
- **Boundary:** one city or business unit, a named finance owner, a pre-agreed small vendor set and a bounded historical period. Set precise record counts with the customer after discovery.
- **Operating mode:** read-only source export, staged import and shadow-mode findings. Existing ERP, approval and payment systems remain authoritative. No automated approval or payment actions.
- **Commercial terms:** agree a paid pilot fee, setup/data-preparation responsibilities, permitted data scope and a decision date before onboarding. A later subscription is a separate decision.
- **Baseline and scorecard:** obtain current processing/review times before the pilot. Track import completeness, PO/GRN/invoice reference match rate, exception precision after finance review, false-positive reasons, reviewer minutes per invoice, time to collect evidence and accepted discrepancy outcomes.
- **Exit criteria:** finance owner signs off data quality, repeatability, reviewer usefulness, exception precision and security requirements. Compare observed time/workflow changes with the baseline. Detected exposure, accepted discrepancies, realised recoveries and measured time savings remain separate values.
- **Customer prerequisites:** written data-processing approval, a limited source export, secure transfer, retention/deletion agreement, security review and named reviewers. Never use production credentials or live write access in this shadow-mode evaluation.
