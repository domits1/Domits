# Guest review filter layout engineering review

## Scope and decision
Reviewed the current Guest reviews diff with `.claude/skills/eng-review/SKILL.md`: architecture, code quality, tests, and performance. An independent reviewer checked the same diff.

Reuse ReviewsSection with optional header-action and pre-results slots. Keep existing request, draft/applied filter, validation, cancellation, retry, and pagination logic. Collapse only changes visibility. Default-only active chips are hidden to match the reference; applied-filter chips retain removal behavior.

## Findings
- [P2] (confidence: 10/10) PublicReviews.js:82 uses `className={styles.chip}`. Initial CSS cleanup removed its rule. Fixed by restoring `.container .chip`, shared button typography/cursor, and focus-visible styles.
- Visual verification found shared SCSS could override header sizing depending on import order. Fixed the specificity of scoped public-review overrides.
- No remaining architecture, request-flow, or performance findings. The independent reviewer agreed with component reuse.

## What already exists
Reuses the shared header, rating summary, cards, API client, draft/application separation, rating/date validation, abort handling, retry, and cursor/offset pagination. Optional slots preserve existing shared-component callers.

## Failure modes
| Path | Failure | Coverage and handling | Visible outcome |
| --- | --- | --- | --- |
| Toggle | Draft/applied values reset | Unit test checks both and no new request | Values persist |
| Apply | Invalid rating/date range | Existing tests check blocked submit and recovery | Inline validation |
| Request | Network failure | Existing retry test; error state unchanged | Error and Retry |
| Property switch | Stale response | Existing abort/property-switch test | Current property results |
| Responsive controls | Horizontal overflow | Cypress at 1440/768/375 pixels | Controls wrap |
| Keyboard toggle | Button cannot activate | Native button, accessible name/expanded/controls, unit-test Enter/Space | Controls expand and icon highlights |

## Data flow
```text
Header toggle -> expanded state -> controls visibility
Draft controls -> Apply -> applied filters -> existing request
                                                 |
                                                 v
                                        count + empty/cards
```

## Not in scope
- Backend/API changes: existing endpoint supports every requested control.
- Pagination redesign: existing cursor/offset behavior remains intact.
- Review-card redesign: existing cards are reused with a white background.

## Validation
- PublicReviews and ReviewsSection: 17 unit tests passed across 2 suites.
- Cypress responsive/click checks: all 3 passed at 1440/768/375 pixels, including no horizontal overflow and applied-filter persistence. Keyboard Enter/Space activation passed in the unit interaction test. The baseline screenshot capture also passed.
- git diff --check: passed.
- ESLint: component files passed; test file reports 9 pre-existing errors on unchanged lines (direct DOM access and conditional assertions).

Run browser checks from `frontend/web` with `node node_modules/cypress/bin/cypress run --component --config-file cypress.review-layout.config.cjs --browser electron`.

## Screenshots
Deterministic empty API fixtures; no live guest data.

| State | Before | After |
| --- | --- | --- |
| Collapsed | [Before](assets/guest-review-filter-layout/PublicReviewsBefore.cy.jsx/before-collapsed-1440.png) | [After](assets/guest-review-filter-layout/PublicReviews.cy.jsx/after-collapsed-1440.png) |
| Expanded | [Before](assets/guest-review-filter-layout/PublicReviewsBefore.cy.jsx/before-expanded-1440.png) | [After](assets/guest-review-filter-layout/PublicReviews.cy.jsx/after-expanded-1440.png) |

Tablet and mobile collapsed/expanded images are in the same after-screenshot directory.
