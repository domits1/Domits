# Guest review submission recovery

Booking links now recover the authenticated guest's existing review. Saved drafts show the publication retry screen; pending, approved, and published submissions show their current completion state. A create conflict also triggers this lookup. Recovery does not depend on category loading.

The form loads active guest-review category keys and labels from the API, in database sort order. It requires only those returned categories and supports an empty category list. No live database verification or seed is required for the fixed eight labels because that fixed list has been removed from the form.

An owner retry after approval acknowledges the approved review without publishing it. Only authorized approvers can perform the approved-to-published transition. Existing draft-only editing rules remain; the form now explains that submitted reviews cannot be edited while awaiting approval.

The scheduler error and localhost comment describe the HTTPS rule and development-only HTTP localhost exception. Submit buttons use a darker green for readable white text. Success messages no longer use nested ternaries, and the default publication test fixture returns pending approval.

## Validation

The ReviewPage suite passes 95 tests, including reload recovery, recovery after a create conflict, active categories with unrelated keys, zero active categories, failed category loading, recovery independent of categories, and retry after approval. The 29 backend review suites were checked; the two suites with old permission-error expectations were updated and rerun successfully (220 tests). Backend tests cover authenticated lookup, category routing, approval races, and preserving approver-only publication.

## Screenshots

These are local component previews rendered from the actual React test DOM and ReviewPage CSS, using mocked booking/API data. They show the review content area without the surrounding application shell, production fonts, or live accommodation data. The HTML fixtures are included alongside the images. Set REVIEW_PREVIEW_DIR to an absolute output directory when running ReviewPage.test.js to regenerate the fixtures.

- [Desktop form, 1440px](assets/guest-review-recovery/review-desktop.png)
- [Mobile layout, 600px](assets/guest-review-recovery/review-mobile.png)
- [Recovered draft](assets/guest-review-recovery/review-retry.png)
- [Awaiting approval](assets/guest-review-recovery/review-pending.png)
