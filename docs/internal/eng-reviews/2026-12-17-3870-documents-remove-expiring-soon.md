# feat(documents-web): remove the expiring soon status

Pull request: not opened yet
Issue: #3870, product change to the display statuses of the Documents page
Reviewed: working tree on `3870-documents-remove-expiring-soon`, against `acceptance` `c07c7561e`
Result: 0 blocking; 2 P4 recorded and not changed (decision 2026-12-17)

## Decision

2026-12-17, Stefan (product): a document is only **Active** or **Expired**. The expiring soon status and its 30-day window (`EXPIRING_SOON_DAYS = 30`) are removed. This replaces the decision "Expiring soon means within 30 days" of 2026-12-03 in `2026-12-03-3870-documents-web-service.md`.

- **Expired** keeps its rule exactly: the expiration date falls on a UTC day before today, counted with `hostowners/utils/utcDate.js`.
- **Active** is everything else: no expiration date, an expiration date today, or any later day.
- **The rule that `agreements_contracts` requires an expiration date is unchanged**, in the web upload form (`CATEGORIES_REQUIRING_EXPIRATION_DATE`, `documentUploadRules.js`) and in the backend (`documentValidator.js`).

## What changed

```
displayStatusOf(expiration_date, now)
   no valid date                          ─▶ active
   UTC day of the date  <  UTC day of now ─▶ expired
   otherwise                              ─▶ active

Tabs:   All | Active | Expired     (was All | Active | Expiring soon | Expired)
Counts: { all, active, expired }   (one status per document, as before)
```

- `documentConstants.js`: `EXPIRING_SOON_DAYS` and `DOCUMENT_DISPLAY_STATUSES.EXPIRING_SOON` are gone, and `DOCUMENT_TABS` has three tabs. `documentFilters.js` and `DocumentFilters.js` iterate `DOCUMENT_TABS`, so they need no code change.
- `documentStatus.js`: returns `active` or `expired` only.
- `DocumentCard.js` and `HostDocuments.scss`: the `expiring-soon` status class and `.host-documents-status--expiring-soon` are removed.
- `en`, `nl`, `de`, `es`: `hostDocuments.tabs.expiringSoon` and `hostDocuments.statuses.expiringSoon` are removed. The translations test still checks that every tab and status has a label in every language.
- `docs/internal/apis/documents/documents.md`: the note on the `archived` parameter names active and expired only.
- Outside `hostdocuments` nothing used these names. The WhatsApp `TOKEN_EXPIRING_SOON` and `EXPIRING_SOON` in `UnifiedMessaging` and `messageChannel.js` are the health of a token, a separate concept, and are unchanged.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentCard.test.js:73 | `["active, 10 days ahead,", TODAY + 10 * DAY_MS, "Active"]` gives the test name "shows the active, 10 days ahead, status from the expiration date", which reads awkwardly. The row itself guards the product change: a date inside the old 30-day window shows Active (mutation M1 fails it). | Not changed (decision 2026-12-17): wording only, no defect |
| P4 (9/10) | docs/internal/eng-reviews/2026-12-07-3870-documents-web-components.md:22 | The diagram in that record still shows `All / Active / Expiring soon / Expired`, and `2026-12-03-3870-documents-web-service.md:44,46` still define the 30-day window. | Not changed (decision 2026-12-17): eng-review records are history and are not edited; the Decision section of this record replaces the 2026-12-03 decision |

No blocking finding. Checked without a finding: the open tab starts at `all` and lives only in component state (`HostDocuments.js:25,38`), so no stale `expiringSoon` tab can arrive from a URL or storage; `documentFilters.js:51-55` build the counts from `DOCUMENT_TABS` and `displayStatusOf`, which now agree on three keys; `STATUS_CLASS_NAMES` covers both statuses `displayStatusOf` can return; no current document and no mobile code uses the expiring soon concept.

## Correction to an earlier record

`2026-12-03-3870-documents-web-service.md:40` says that `REACT_APP_DOCUMENTS_API_URL` "is set in Amplify and as a GitHub repository variable". It was not yet set in Amplify on 2026-12-03; it was added to Amplify on 2026-12-16. The old record is history and is not edited.

## Checks

- Tests first: with the tests changed and the code not, 5 suites with 14 tests failed in `hostdocuments`. `HostDocuments.test.js` "uses the texts of the selected language" asserted the Dutch "Verloopt binnenkort" tab; it now asserts "Actief 2".
- `hostdocuments` and `hostowners`, with `--runInBand`: 31 suites with 947 tests, all passing, the same count as before: the status rows are replaced one for one, the status test is new and the filter tab row for expiring soon is gone.
- `documentStatus.test.js`: today, later today, tomorrow, today + 10, + 30 and + 31 days and a year ahead are active; yesterday, the last millisecond of yesterday and a year ago are expired; no date, a string, a negative number and a fraction are active; `DOCUMENT_DISPLAY_STATUSES` is exactly active and expired.
- The `agreements_contracts` rule keeps its tests: `DocumentUploadModal.test.js` (the field is named required and blocks the submit for the literal category) and `documentUploadRules.test.js`.
- Prettier 3.8.1 with `--end-of-line crlf` on every changed `.js` and `.scss` file: passes.
- ESLint (`react-app`, `react-app/jest`), per file and rule against `c07c7561e`: no new findings. The 32 in `DocumentCard.test.js` and the 5 in `DocumentFilters.test.js` were there before.
- Mutations on `hostdocuments`, each restored byte for byte and checked with SHA-256, each caught:
  - M1) a date 10 days ahead shown as `expiringSoon` (12 tests fail);
  - M2a) expired computed with the old 30-day window (13);
  - M2b) expired computed on raw timestamps instead of UTC days (2);
  - M3) the Expiring soon status and tab back in the constants (10);
  - M4a) `agreements_contracts` removed from `CATEGORIES_REQUIRING_EXPIRATION_DATE` (6);
  - M4b) the upload rule no longer requires the date (3).
- Line endings: the changed `.js`, `.scss` and `.md` files are CRLF; the content `.json` files stay LF, as they were.
