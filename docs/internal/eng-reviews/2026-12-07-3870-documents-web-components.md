# feat(documents-web): document texts, card and filters

Pull request: #4190
Issue: #3870, split PR a2a of the web client, on top of a1 ([2026-12-03-3870-documents-web-service.md](./2026-12-03-3870-documents-web-service.md), #4149). The page that uses these components is a2b, recorded in the page record in the next PR
Reviewed: working tree on `3870-documents-web-page`, against `3870-documents-web` `4b3639d5f`, untracked files included, units 1 and 2
Result: 0 blocking; 2 P4 accepted; 1 P3 found in PR review, fixed

## What changed

```
content/{en,nl,de,es}.json
  hostDocuments ─────────────── title, states, filters, tabs, statuses, categories (+ unknown),
                                link texts, "Uploaded {date}", "v{number}"
  ownerManagementNavigation.documents   (the tab itself comes in a2b)
        │
        ▼
hostdocuments/components/
  DocumentFilters ── search ─┐
                     Category (DOCUMENT_CATEGORIES + labels)
                     Owner    (owners ─▶ ownerName)              ├─▶ onChange(field, value)
                     Property (propertyOptions ─▶ propertyChoices, titles)
                     tablist  All / Active / Expiring soon / Expired with counts,
                              ArrowLeft / ArrowRight with wrap ──┘
  DocumentCard ──── title, status (displayStatusOf), category (labelFor),
                    linkSummaryOf ─▶ "first owner · first property +N more" | "Not linked"
                                     unknown ids ─▶ "Unknown owner" / "Unknown property"
                    current_version ─▶ "Uploaded {formatDate(created_at)} · v{version_number}"
                                       left out when there is no current version
```

- The English category labels are exactly the product labels of `docs/internal/apis/documents/documents.md`.
- **The nl, de and es texts are drafts.** A native speaker checks them, and corrections come in a follow-up PR. They do not block this merge.
- `DocumentCard` takes a `formatDate` function instead of a language. The page in a2b builds it once per language (P4 #3 of the first review, fixed).
- The components hold no state and fetch nothing. Nothing is visible to users until a2b adds the page and the route.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10), found in PR review, fixed | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentCard.js:26, 29 | `summary.ownerName ?? t.unknownOwner` and `summary.propertyTitle ?? t.unknownProperty` fell back only on `null` and `undefined`. `buildNameLookups` can store `""` as a property title, and `ownerName` returns `""` when both names are missing, so the card showed a blank name and a dangling ` · ` | Fixed: `nameOrFallback` (DocumentCard.js:18) falls back to "Unknown owner" / "Unknown property" for `null`, `undefined`, empty or whitespace-only names. Regression tests in DocumentCard.test.js "with blank names" |
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentFilters.js:3-4, DocumentCard.js:3 | `ownerName`, `propertyChoices`, `fillTemplate` and `labelFor` come from `hostowners/utils`, a dependency between sibling features | Accepted, as in a1: Documents sits under Owner Management and reuses its rules instead of copying them |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentTranslations.test.js:15 | The label test parses the Markdown table of `documents.md` with a regex, so reformatting the table breaks the web tests | Accepted: the same trade as the a1 drift test; it fails loudly and names the file |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Translations | A category or text missing in one language | documentTranslations.test.js | Test fails in CI | Nothing ships |
| Category | A category the client does not know | DocumentCard.test.js unknown category | `labelFor` falls back to `unknown` | "Unknown category" |
| Links | Owner or property not in the lookups | names it cannot look up | `nameOrFallback` with `t.unknownOwner` / `t.unknownProperty` | "Unknown owner · Unknown property" |
| Links | Blank owner name or property title | with blank names | `nameOrFallback` | "Unknown owner" / "Unknown property", no dangling ` · ` |
| Links | No links | Not linked | `isLinked` false | "Not linked" |
| Version | `current_version` is `null` | leaves out the upload date and version | Details left out | No date or version line |
| Property option | Blank title | DocumentFilters.test.js | `propertyChoices` with `t.unknownProperty` | "Unknown property" in the select |

## Checks

- Mutation b, nothing instead of "Not linked", restored byte for byte and checked with SHA-256: caught (2 tests fail).
- Mutation for the P3 fix, `??` put back in the card, restored byte for byte and checked with SHA-256: caught (6 tests fail).
- `hostdocuments` after the P3 fix, serially with `--runInBand`: 9 suites, 121 tests pass.
- New tests: `documentTranslations.test.js` 13, `DocumentCard.test.js` 18 (12, plus 6 for blank names), `DocumentFilters.test.js` 14.
- `hostdocuments`, `hostowners`, `onboardinghub` and `Pages2`, serially with `--runInBand`, on the working tree with a2a and a2b: 26 suites, 678 tests pass.
- Prettier: the new files are clean. The four `content/*.json` files already failed Prettier on the base (CRLF and older lines); the added lines are formatted and no other line was reformatted.

## What already exists

- The filter, count, link-summary and status logic is the a1 utils, unchanged.
- The status badge follows `.host-owners-status`; the select labels and text helpers come from hostowners.

## Not in scope

- The page, the styles, the route, the layout tab and the workflow variable: a2b.
- Open, download, archive and upload: PR b and later.
- The native-speaker review of nl, de and es: corrections in a follow-up PR, not blocking this merge.
