# Engineering review — Owner Statements localization (#4347)

Pull request: #4347  
Issue: #4266  
Reviewed branch: `mounir-owner-statements-localization`  
Scope: the `hostOwnerStatementsExperience` namespace in `en.json`, `nl.json`, `de.json` and `es.json`.

## Architecture and integration

The dashboard reads copy from the locale JSON files through the existing language-content mechanism. The Owner Statements page selects the active locale when its experience namespace is available and otherwise falls back to the default language.

This PR supplies the strings required by the dashboard workflow in #4340. It does not change rendering, API behavior, business logic, styles or dependencies.

## Findings and decisions

| Severity | Area | Finding | Decision |
|---|---|---|---|
| P2 | Locale parity | A missing key in one locale could render an undefined label when that language is selected. | Checked: all four locales contain the same 143 keys in `hostOwnerStatementsExperience`. |
| P2 | JSON structure | Invalid JSON would prevent the locale content from loading. | Checked: all four files parse successfully. |
| P3 | Translation values | Empty or non-string values could produce blank or invalid UI copy. | Checked: all 572 values in the new namespace are non-empty strings. |
| P2 | Dashboard integration | A key referenced by the dashboard but missing from the locale namespace would render missing copy. | Checked: the 122 distinct `c.<key>` references found in the dashboard and source-preview page are present in the English namespace; the other locales have the same key set. |
| P3 | Existing locale content | Replacing existing locale entries could create unrelated translation regressions. | The PR diff is additive: it adds the new namespace and does not delete or modify existing locale content. |

No blocking structural or integration findings were identified in this review.

## Failure modes

| Failure | Expected impact | Handling |
|---|---|---|
| A locale file contains invalid JSON | That locale cannot be loaded correctly. | All four files were parsed during review. |
| A locale is missing an Owner Statements key | A label may be undefined for that language. | Key-set parity was checked across all four locales. |
| A translation value is empty or not a string | The affected UI copy may be blank or invalid. | All values in the new namespace were checked for non-empty strings. |
| A dashboard key is absent from the namespace | The dashboard may show missing copy. | Dashboard key references were compared against the locale namespace. |

## Validation

- `en.json`, `nl.json`, `de.json` and `es.json` parse successfully.
- Each locale contains the same 143 keys in `hostOwnerStatementsExperience`.
- All 143 values per locale are non-empty strings.
- All 122 distinct translation-key references found in the dashboard and source-preview page are present.
- The PR contains no package or runtime-code changes.
- No separate frontend Jest run was needed for this translation-only change; the Node.js CI run passed on the reviewed translation commit before this documentation commit.
- The wording has not been independently proofread by native speakers. Final in-context language and responsive UI QA remains outstanding and should be done with #4340.

## Scope and dependencies

- This PR targets `acceptance` and provides all four locales required by #4340.
- Merge this PR before #4340, then retarget #4340 to `acceptance` and confirm its diff contains only dashboard, test, service, style and review files.
- Accounting and calculation behavior are outside this localization PR.
- No npm packages or configuration files are changed.
