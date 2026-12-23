# SpendGuard paid-pilot scorecard

This scorecard is completed jointly with the customer's finance owner. Targets are agreed before source data is loaded; values are not pre-filled or inferred from synthetic demos.

## Pilot definition

- Customer / business unit: [confirm]
- City / operational scope: [confirm]
- Source system and export owner: [confirm]
- Historical period: [confirm]
- Agreed vendor count and source-record volume: [confirm]
- Finance owner and reviewers: [confirm]
- Pilot fee / payment terms: [agree]
- Baseline measurement period: [agree]
- Pilot review and decision date: [agree]

## Baseline and pilot measures

| Measure | Definition | Baseline | Pilot | Target / decision rule |
|---|---|---:|---:|---|
| Source import completeness | Source records successfully committed divided by source records in the agreed export manifest. Report invalid rows separately. | [measure] | [measure] | [agree] |
| Reference linkage coverage | Imported invoices with valid vendor, PO and PO-line references and a relevant receipt link divided by eligible invoices. | [measure] | [measure] | [agree] |
| Reconciliation coverage | Invoices with a reconciliation run divided by eligible imported invoices. | [measure] | [measure] | [agree] |
| Exception precision | Human-confirmed findings divided by findings reviewed, reported separately by exception code and severity. Unreviewed findings are excluded. | [measure] | [measure] | [agree] |
| False-positive rate | Findings marked expected variance, mapping issue or false positive divided by findings reviewed. Retain reason codes. | [measure] | [measure] | [agree] |
| Reviewer handling time | Median active reviewer minutes per invoice, using the same start/stop definition in baseline and pilot. | [measure] | [measure] | [agree] |
| Evidence collection time | Median elapsed time for a reviewer to locate PO/receipt/invoice evidence for a selected case. | [measure] | [measure] | [agree] |
| Discrepancy disposition | Counts and values for confirmed discrepancy, expected variance, source-data error, duplicate and unresolved. | [measure] | [measure] | [agree] |

## Monetary outcome separation

Report these as distinct values and never add or equate them:

1. **Detected exposure:** a review signal calculated from source values.
2. **Reviewer-confirmed discrepancy:** an amount validated by the customer's reviewer after source-evidence review.
3. **Accepted adjustment or credit:** a customer-approved commercial or accounting disposition.
4. **Realised recovery:** cash or credit actually received/posted and verified by the customer.
5. **Measured time change:** baseline reviewer time compared with pilot reviewer time using the agreed method.

No confirmed saving or recovery should be claimed without customer sign-off and supporting records. Amounts in different currencies remain separate unless the customer approves an FX source, rate and conversion date.

## Review reason codes

Use at least: confirmed rate discrepancy, quantity discrepancy, accepted receipt mismatch, tax/header mismatch, currency mismatch, valid contractual exception, source mapping error, duplicate source row, expected business variance, false positive, insufficient evidence, other.

## Exit decision

- Data quality and source lineage accepted: [yes / no / follow-up]
- Finance reviewer accepts finding usefulness: [yes / no / follow-up]
- Exception precision acceptable to customer: [yes / no / threshold]
- Reviewer time/evidence process improved against baseline: [result]
- Security, privacy, access, retention and deletion requirements accepted: [yes / no]
- Additional sources or connector needed: [scope]
- Proceed to production discovery, extend pilot or stop: [decision]

The scorecard is not a promise of savings. It is a measurement protocol for determining whether a production investment is justified.
