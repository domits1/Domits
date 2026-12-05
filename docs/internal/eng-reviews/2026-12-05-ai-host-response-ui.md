# AI-assisted host response UI

Review target: complete frontend diff against `fix/host-response-draft-hydration` (`6886c6dd4`).
Four-pass review and independent second opinion performed; findings below fixed before commit.
Existing: server-authorized ReceivedReviews selection, one HostResponseForm editor, LanguageContext,
authenticated reviewAPI, draft/publish/delete backend endpoints. No new packages or styling outside CSS modules.
Flow: eligible selected review ▶ tone/generate ▶ labelled purple preview ▶ explicit use/replace confirmation
▶ existing editable textarea ▶ explicit draft save or publish. Generation and acceptance never persist.

## Findings and decisions

- [P1] (confidence10/10) backend `attachPublicDetails` filtered saved drafts out on reload. Fixed in
  separate44-line prerequisite `fix/host-response-draft-hydration`; this frontend PR must target that branch
  until the dependency lands. Public/guest readers remain published-only;689 backend tests passed.
- [P1] (confidence9/10) `HostReviews` resolved identity only on mount. Added synchronous authChanged
  invalidation, versioned identity loading and eligibility refresh, including same-user credential refresh.
  Editor aborts generation immediately on authChanged; tests cover both the real event and review switches.
- [P2] (confidence9/10) replacement alertdialog had no focus management. Use a labelled nonmodal group,
  focus the safe Keep action, support Escape and return focus to the existing editor. Keyboard tests added.
- No suggestion cache: keyed review/account editor, abort signals and request identity reject stale results.
  Fifteen-second client timeout releases controls; manual publish aborts pending generation.

## Failure modes and validation

Tests mock the backend: unauthorized/ineligible visibility, four tones, preview/edit/discard/regenerate,
draft/manual preservation, replacement confirmation, errors/retry, loading/duplicates, timeout, account/review
switching, explicit save/publication, malformed provider payloads and authenticated public-only requests.
Validation: full frontend run passed366 suites/5,496 tests/10 snapshots;6 suites and47 tests skipped.
Jest exited0 but reported a worker teardown/open-handle warning; no unrelated teardown changes made.
ESLint passed for all touched JS files; the actual component/CSS preview bundle compiled successfully.
Errors remain localized and leave manual editing available. Review/localization text uses en/nl/de/es context.
Green generation controls, purple preview, outlined actions and green use/publish actions follow the reference.
Visual automation could not verify the local URL and stopped; no claim of pixel-perfect or device screenshot QA.
Not in scope: automatic persistence, another response editor, model/infra changes, or a new draft cache.
Backend AI activation and the separately reviewed draft hydration prerequisite are deployment dependencies.
