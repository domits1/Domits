# Owner Statements invoice source-readiness UI review

Pull request: pending — `feat(owner-statements): surface invoice source readiness (#633)`
Issue: #633; implementation boundary tracked alongside #4266
Reviewed branch diff: `mounir-owner-statement-invoice-readiness` against `acceptance`

## Scope

Review of the invoice source-readiness presentation in the Owner Statements preview. The change surfaces existing backend readiness metadata for invoice snapshots; it does not change source queries, financial interpretation, or calculation behaviour.

## Architecture

The existing financial preview response already includes `dataQuality.sourceReadiness.invoices`, with each record identifying its invoice and any missing snapshot fields. The page now indexes that metadata by invoice ID and passes it to the supplemental invoice table.

The UI presents the fields that need review and adds the backend's existing `invoicesWithMissingSnapshotFields` count to the source-data summary. It continues to label invoice records as supplemental only and does not use them to calculate owner earnings.

## Review passes

### Accounting and scope

- No invoice amount is treated as owner income or a commission source.
- Missing currency or minor-unit snapshots are presented as source-data warnings only.
- No accounting policy decisions are introduced.
- Calculation remains disabled by the existing backend response.

### Code quality

- Readiness messages are mapped to localized labels for currency, nightly rate, gross, commission and net amount fields.
- Unknown readiness fields fall back to the existing generic source-review message.
- Missing readiness metadata is shown as unavailable rather than being presented as complete.
- Complete metadata receives a neutral status label.

### Tests

- The page test fixture now represents an invoice with an incomplete exact gross amount.
- Regression assertions cover the warning and visible summary count.
- An additional test covers the complete invoice-readiness state.
- Existing preview, pagination and booking-readiness test cases remain in place.

### Localization and presentation

- New labels are supplied for English, Dutch, German and Spanish.
- The readiness detail reuses the existing warning-list and status styles.
- The existing responsive table wrapper continues to contain the expanded invoice table.

## Findings

No P0–P2 findings identified in the scoped review.

## Failure handling

| Failure mode | Handling |
| --- | --- |
| No readiness record for an invoice | Show the existing readiness-unavailable warning |
| One or more snapshot fields are missing | Show a localized warning for each field |
| All required snapshot fields are present | Show a neutral completeness label |
| Unknown missing-field key is returned | Show the generic source-data review message |

## Not in scope

- Deciding whether invoice values are the authoritative source for owner earnings or commission.
- Calculating revenue, commission, taxes, refunds, owner balances or payouts.
- Enabling statement generation or immutable snapshots.
- Changing the backend source-readiness contract or accounting policy.


The source summary also counts invoices with missing readiness metadata as needing review, so a displayed “readiness unavailable” warning cannot be omitted from the count.
