# Authorized host response draft hydration

Review target: complete prerequisite diff against `add5c4b6e`. Four-pass review and independent review complete; no unresolved source findings.
Existing: POST saves drafts, but host hydration calls a public-only attachment helper.
Flow: authorized host/manager query ▶ opt-in draft hydration ▶ existing response editor.
Public and guest readers retain published-only behavior; deleted responses remain excluded.
Findings: [P1] (confidence10/10) `hostReviewRepository.js:31` used `attachPublicDetails(database, reviews)`,
whose `reviewRepositoryShared.js:81` filter is `status: "published"`. Persisted drafts disappeared after reload.
Fix: explicit opt-in only after the existing host eligibility ACL; default helper behavior unchanged.
Tests cover opt-in, published-only default, deleted filtering and eligible-query reuse.
Validation: all31 ReviewSystem suites/689 tests passed. No live resources or data changed.
Failure modes: unauthorized users cannot reach opted-in hydration; database failures retain existing errors.
Performance: unchanged two batched relation reads. No new cache or writes.
Not in scope: frontend AI controls (separate PR), new endpoints, migrations, broader response refactoring.
