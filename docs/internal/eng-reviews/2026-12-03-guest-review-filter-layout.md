# Guest review filter layout engineering review

## Scope and decision
Reviewed the current Guest reviews diff with `.claude/skills/eng-review/SKILL.md`: architecture, code quality, tests, and performance. An independent reviewer checked the same diff.

Reuse ReviewsSection with optional header-action and pre-results slots. Keep existing request, draft/applied filter, validation, cancellation, retry, and pagination logic. Collapse only changes visibility. Default-only active chips are hidden to match the reference; applied-filter chips remain visible and removable when controls are collapsed.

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
| Responsive controls | Horizontal overflow | Previously checked with a local Cypress harness at 1440/768/375 pixels; harness removed from this PR | Controls wrap |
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

## Follow-up fixes (#90)
- Removed the feature-specific Cypress configuration and its component spec instead of establishing a per-feature tooling convention. A shared component-test setup can be agreed separately.
- Moved applied-filter chips outside the collapsed controls so guests can see and remove applied filters.
- Show "No reviews yet" with default filters and no results; retain the filtered empty-state message when filters or custom sorting are applied.
- Darkened the toggle icon and focus outline to `#008a00` for contrast on both white and the expanded light-green background.
- Removed the explanatory CSS comment.

## Validation
Follow-up verification: 18 tests passed across 2 suites, including collapsed chip removal, draft/applied persistence, both empty states, and keyboard activation. Component ESLint and `git diff --check` passed.

Test output:
```text
PASS src/features/review/tests/PublicReviews.test.js (13.208 s)
PASS src/features/review/tests/ReviewsSection.test.js

Test Suites: 2 passed, 2 total
Tests:       18 passed, 18 total
Snapshots:   0 total
Time:        19.743 s
```

This run used the installed CRA Jest 27 runtime and generated CRA configuration, with watch plugins omitted, because the root Jest 29 runner is incompatible with the installed Jest 27 jsdom environment. No test configuration file was added or changed. Reproduce from `frontend/web`:
```powershell
node -e "process.env.NODE_ENV='test';process.env.BABEL_ENV='test'; const create=require('react-scripts/scripts/utils/createJestConfig'); const path=require('path'); const config=create(p=>path.resolve('node_modules/react-scripts',p),process.cwd(),false); delete config.watchPlugins; require('react-scripts/node_modules/jest').run(['--config',JSON.stringify(config),'--runInBand','--watch=false','--runTestsByPath','src/features/review/tests/PublicReviews.test.js','src/features/review/tests/ReviewsSection.test.js']);"
```

Calculated toggle icon contrast: 4.53:1 against white and 3.90:1 against expanded `#d2f8ce`.

Frontend Jest is configured in `.github/workflows/webapp-build-test.yml` for pull requests to `acceptance`, and in `.github/workflows/ci.yml` for selected push branches. The removed Cypress component configuration was not invoked by either workflow.

## Screenshots
[Existing screenshot attached to PR #4139](https://github.com/user-attachments/assets/0119f43c-818f-4b6b-b9ff-01297af47924).

This attachment documents the original layout refactor, before the follow-up fixes above. The previously listed before/after image files and baseline spec were not committed; their broken links have been removed. No reproducible before/after image set is included in this PR.
