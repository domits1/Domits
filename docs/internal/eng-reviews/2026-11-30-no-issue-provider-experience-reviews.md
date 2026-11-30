# Provider experience reviews

Pull request: not opened. Issue: not supplied.
Reviewed base: `8e725ba43`, plus this working-tree change.
Target: the requested design and resulting frontend diff.
Result: no blocking findings after fixes; independent reviewer agreed.

## Findings and decisions

- [P2] (confidence: 10/10) Initial service grouped subjects by repeatedly filtering all reviews. Fixed: `services/experienceReviews.js:34-39` now groups once: `const byBooking = new Map()`.
- [P2] (confidence: 10/10) `services/experienceReviews.js:49`: `const payload = await read({ scope: "experience-public", bookingId, limit: "100", offset: String(offset) }, signal);` requires category requests per historical booking. Accepted: existing APIs expose categories per booking only. Three workers bound concurrent requests; replacing this with a bulk aggregate requires backend work outside scope.
- Stalled requests and account changes: fixed with 15-second request aborts and component cleanup cancellation. Reviewed again after adding tests and cancellation; no additional blockers.

## What already exists

Reuses the authorized host dashboard route, authenticated `requestReview`, `ReviewCard`, and `RatingStars`. Property and host review paths remain separate. The received scope supplies ownership; public category records can enrich only matching owned review IDs. An explicit output whitelist excludes private feedback.

## Architecture decision

Context: the screenshot depicts named activities, three host-like categories and replies. The existing experience domain represents booked stays (`reviewRules.js:9`: `// Experience means the booked stay's overall experience; Booking is its participation record.`).

Options: invent an activity model, change backend contracts, or adapt the existing experience view. Chosen: reuse the current domain, identified by booking, with Experience Quality, Service, Communication and Value. Consequence: five summary cards and booking labels with neutral icons replace the screenshot's unsupported activity images and host categories. No fictional activity metadata is shown.

`hostReviewRepository.js:231` restricts response eligibility to `GUEST_TO_PROPERTY`. Experience rows therefore display Reply unavailable and do not mount the host response form.

## Failure modes

| Path | Failure | Handling and verification |
|---|---|---|
| Received reviews | API denial/error or invalid payload | Fail closed, visible retry; API and malformed-data tests |
| Categories | API failure, wrong subject, or unrelated public review | Error on wrong subject/failure; ignore unrelated IDs; tests cover both |
| Slow network | Fetch stalls | Abort at 15 seconds; visible retry; timeout test |
| Account transition | Previous request completes late | Abort cleanup plus identity guard; isolation/race tests |
| Filter/page | Filter changes while on later page | Reset page and recalculate ratings; filter test |
| Empty history | No published owned experience reviews | Explicit empty state; no category requests; empty-state test |
| Missing category | No eligible public category rating | Dash instead of invented score; rendering test |

## Data flow

```text
Signed-in provider
  ▼ authenticated received reviews
Owned + published GUEST_TO_EXPERIENCE records
  ▼ public category pages for those bookings (3 workers)
Join only owned review IDs → whitelist public fields
  ▼ filter → averages → three feedback rows per page
```

## Not in scope

- Activity-provider accounts, activity catalog metadata and different category names: absent from this backend contract; no backend/database changes allowed.
- Experience replies: backend authorizes property responses only.
- Private feedback: excluded entirely from this screen.
- Bulk aggregation: existing API limitation documented above.

## Validation

Tests cover rating/category rendering, provider/type/publication isolation, filtering, pagination, empty states, received/category API errors and retries, malformed responses, unrelated public rows, account changes and timeouts. Existing dashboard and received-review tests are included in verification.

Verification: 3 test suites / 17 tests passed. Existing ReceivedReviews tests emit React act warnings. `git diff --check` passed. Total change, including this review record, remains below 500 lines.

Production build: passed (`DISABLE_ESLINT_PLUGIN=true`, existing PostCSS deprecation and bundle-size notices). Browser visual comparison was not performed.
