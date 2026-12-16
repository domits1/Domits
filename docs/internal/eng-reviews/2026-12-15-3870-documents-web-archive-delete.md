# feat(documents-web): archive, restore and delete on the Documents page

Pull request: #4310
Issue: #3870, web client for the archive, unarchive and delete routes of the backend branch `3870-documents-archive-delete` (not merged yet)
Reviewed: working tree on `3870-documents-web-archive-delete`, against `acceptance` `e4e19e90e`, untracked files included
Result: 0 blocking; 1 P3 fixed; 1 P4 fixed after the PR review, 3 P4 accepted; 2 in the appendix; 2 PR review findings fixed (2026-12-16)
Notes: the change stays one PR of about 1,450 added lines, most of them tests (decision 2026-12-15)

## What changed

```
Page header: "Upload document" (both views)
View switch <fieldset aria-label="Show documents">  [Documents] [Archived]   (aria-pressed)
        │
        ▼
showView(view) ── announcement, reload warning cleared; list shown as loading
        │         fetchList(view):  reloadRequestRef += 1
        │            Documents ─▶ listDocuments()
        │            Archived  ─▶ listDocuments({ archived: true })   (sends archived=true)
        │         only the latest request is applied; a late answer of the other view is dropped
        │            ok    ─▶ the list; filters, search and expiry tabs apply to it
        │            fail  ─▶ alert: accessErrorText or manage.loadError, Retry unless 401/403
        │            empty ─▶ Documents: empty   Archived: manage.archivedEmpty
        ▼
Card ─▶ DocumentManageActions (also on a card without a file)
          Documents view: Archive  Delete        Archived view: Restore  Delete
          names: "Archive Lease 2026" …; while one runs, only this card's two buttons are off
          Archive / Restore ─▶ archiveDocument(id) / unarchiveDocument(id) at once
          Delete ─▶ DocumentDeleteDialog (portal to body) ─ Confirm ─▶ deleteDocument(id)
                      Cancel focused first; Cancel, ×, Escape close and focus Delete again;
                      all off while deleting; a failure stays in the dialog as an alert
          ok  ─▶ onRemoved(card id, manage.done[action])   (the service checks the answer names that id)
          404 ─▶ onRemoved(card id, manage.errors.notFound)   (the dialog closes)
          409 ─▶ manage.errors.conflict  ┐ inline alert on the card,
          401 / 403 ─▶ accessErrorText    │ or in the dialog for Delete;
          other ─▶ manage.errors[action] ┘ the card stays
        ▼
Page.removeDocument ─▶ drops the card from the list of the view it was clicked in
                       and moves the focus to the page heading (<h2 tabIndex={-1}>);
                       nothing if the page shows another view by then; no reload of its own;
                       a list read still in flight is dropped and started again for this view;
                       the text in <output> (implicit role "status")
Cancel in the dialog ─▶ the focus goes back to the card's Delete button
After an upload: in Documents the existing reload; in Archived, switch to Documents.
```

- `services/documentService.js`: `archiveDocument`, `unarchiveDocument`, `deleteDocument`: `POST ?action=…&id=…` without a body, through the existing request helper. The answer is checked by `readDocument`, now shared with `createDocument` (a plain-object `document` with a non-empty `id`, else the unreadable `DocumentApiError`). Since 2026-12-16 the three also reject with that error when the answer's `document.id` is not the requested id. `listDocuments` sends `archived=true` only for `archived: true`.
- `utils/documentConstants.js`: `DOCUMENT_VIEWS`, `DOCUMENT_MANAGE_ACTIONS`.
- `utils/documentManageText.js` (new): `manageFailure(error, action, t)`, by status only.
- `components/DocumentManageActions.js`, `components/DocumentDeleteDialog.js` (new). The dialog uses the host-owners modal classes, `aria-labelledby` and `aria-describedby` per document id.
- `components/DocumentCard.js`: new props `view` and `onRemoved`.
- `pages/HostDocuments.js`: the view switch, `fetchList` (the reload flow, now per view), `removeDocument`, the announcement, and the focus on the heading after a removal. Since 2026-12-16 `fetchList` keeps the read in flight in `pendingReadRef`, and `restartPendingRead` starts it again after a removal (see the PR review findings).
- `content/{en,nl,de,es}.json`: 28 keys under `hostDocuments.manage`. English final; nl, de and es are drafts.
- `styles/HostDocuments.scss`: the view switch, the announcement, the danger buttons, the manage row, 44 px buttons under 768 px. The red comes from `$host-owners-error` and `$host-owners-error-bg`, moved unchanged from `HostOwners.scss` to `hostowners/styles/_hostOwnersColors.scss`; `HostOwners.scss` compiles to byte-identical CSS before and after.

Decisions (2026-12-15):

- **A view switch, not a third tab row.** Two buttons with `aria-pressed` in a `<fieldset aria-label>`. The expiry tabs are already a `tablist`, and a second tablist beside it would make two tab sets for one panel.
- **A confirm only for Delete.** Archive and Restore undo each other, so they act at once. Delete cannot be undone from the web, so it asks first.
- **Local removal instead of a reload.** The card is removed with its own id (the returned id until 2026-12-16); the list is not fetched again for the action itself. A read that was already in flight is started again (2026-12-16). The backend answers 200 to a repeat (archiving an archived document writes nothing, per `documents_archive_delete_format.md`), so a stale list costs at most one extra click.
- **An accessible dialog of our own instead of the hosttasks `ConfirmDialog`.** It follows the upload modal: `<dialog open aria-modal aria-labelledby aria-describedby>`, Escape on `document`, Cancel focused first, the host-owners classes. It is rendered in a portal, so the card's `article` keeps one heading.
- **An `<output>` announcement, not a toast.** HostOwners uses react-toastify; the documents page already announces in `<output>`, so the new texts go there too.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentManageActions.js:40-41 | `setIsDialogOpen(false);` `onRemoved(changed.id, …)`: after Archive, Restore or Delete the card is removed with the button that had focus, so focus falls back to `body`; a keyboard or screen-reader user loses their place | Fixed (decision 2026-12-15, option A): the `h2` `host-documents-title` has `tabIndex={-1}`, and `removeDocument` focuses it when a card was removed from the shown view, also after a 404. Cancel in the dialog still focuses Delete. No new style: the global `:focus-visible` rule (`styles/sass/features/guestdashboard/GuestBooking.scss:14-17`) draws the green ring. Mutation h |
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:91-93 and :151 | An archive that ends while the reload after an upload is still running: `removeDocument` drops the card, then `updateReadyState({ documents, … })` applies a list read before the archive, so the document is back in Documents | Fixed after the PR review (decision 2026-12-16, first accepted on 2026-12-15): see "PR review findings (2026-12-16)", point 1 |
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:281 | `{announcement ? <output …>{announcement}</output> : null}`: a live region inserted together with its text is not announced by every screen reader | Accepted (decision 2026-12-15): the same as the reload warning on lines 282-284; an always-present region would add an empty `status` that the page tests read as "no status" today |
| P4 (8/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentDeleteDialog.js:15-23 | The Escape listener repeats `DocumentUploadModal.js:138-146`, and the dialog has no focus trap | Accepted (decision 2026-12-15): two cases, each a few lines; the same as `OwnerFormModal` and the upload modal |
| P4 (6/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentCard.js:62 | `{t.statuses[status]}`: an archived card still shows Active, Expiring soon or Expired from its expiration date | Accepted (decision 2026-12-15): the Archived switch says which list it is, and the expiry tabs work the same in both views |

## PR review findings (2026-12-16)

PuoK24 requested changes on #4310 with two points. Both are fixed, tests first (decision 2026-12-16).

| # | Where | Finding | Decision |
|---|---|---|---|
| 1 | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:86-111 and :148-174 | A list read that is still in flight when a card is removed (after Archive, Restore, Delete or a 404) is applied when it answers, so a list read before the action brings the card back. This is the P4 above that was accepted on 2026-12-15. | Fixed (decision 2026-12-16): `fetchList` keeps the read in flight in `pendingReadRef` (its `onFailure`) and clears it when the current read settles. When `removeDocument` drops a card from the shown view, `restartPendingRead` calls `fetchList` again for the current view with the same `onFailure`, if a read was in flight. `fetchList` moves `reloadRequestRef` on, so the old read is dropped, and the new data (for example the reload after an upload) still arrives. No read is started when none was in flight. The view guard and the focus on the heading are unchanged. |
| 2 | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentManageActions.js:39-41 and services/documentService.js:95-101 | The card was removed with the id in the answer, so an answer that names another document removes the wrong card and leaves the right one. | Fixed (decision 2026-12-16): `archiveDocument`, `unarchiveDocument` and `deleteDocument` reject with the unreadable `DocumentApiError` (status `null`) when `document.id` is not the requested id; the card shows the generic action text and stays. On success the component hands its own `document.id` to `onRemoved`. |

Appendix (confidence 3-4):

- (4/10) `_hostOwnersColors.scss` makes the documents styles read a hostowners file. The page already imports `HostOwners.scss` for the modal classes, so no new dependency direction; a global danger token in `styles/sass/_variables.scss` would be the cleaner home, but would touch every feature.
- (3/10) About 1,460 added lines: tests 787, code 395, texts 176, styles 101. Kept as one PR (see Notes).

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Archived list | 500 or network | "says why the archived list failed with 500" | `listError` | `manage.loadError` and Retry; the switch stays |
| Archived list | 401 / 403 | "… with 403" | `accessErrorText` | The access text, no Retry |
| View switch | The left view answers last | "ignores the late answer of the view it left" | `reloadRequestRef` | Nothing |
| Archive / Restore | 404 (gone, other host, deleted) | page and component 404 tests | `isGone` | The card goes; `errors.notFound` |
| Archive / Restore | 409 after the retries | "keeps the card with the conflict text on 409" | inline alert | `errors.conflict`; the card stays |
| Archive / Restore | 401 / 403 / 500 / network | "keeps the card and shows why" cases | inline alert | The access or the generic action text |
| Archive | Answers after a view switch | "does not remove a card from the other view …" | `listView === view` guard | The other view's list is untouched; the focus does not move |
| Archive / Restore / Delete | The card with the focus is removed | focus assertions in the page tests | `headingRef.current?.focus()` | The focus is on the page heading |
| Delete | Fails | "keeps the dialog open with the error in it" | `dialogError` | Alert in the dialog; Delete can be pressed again |
| Delete | Escape or Cancel while deleting | "keeps the dialog open and disabled while deleting" | `isDeleting` | Nothing closes |
| Delete | 404 | "closes the dialog and hands the not-found text …" | `isGone` | The dialog closes, the card goes, `errors.notFound` |
| Any action | Unreadable 200 | service unreadable cases | `DocumentApiError` status `null` | The generic action text |
| Any action | 200 that names another document | service "a document with another id" cases, component "an unreadable answer" case | `DocumentApiError` status `null` | The generic action text; the card stays |
| Any action | Success | "hands the id it asked for to the page, not an id from the answer" | `onRemoved(document.id, …)` | The card that was clicked goes |
| Archive / Restore / Delete | A list read (for example the reload after an upload) answers after the removal | "does not bring an archived card back when a reload that started before the archive answers late" | `restartPendingRead`, `reloadRequestRef` | The card stays gone; the fresh read's list is shown |
| Archive / Restore / Delete | No read in flight | "starts no extra read after a removal when no read is in flight" | `pendingReadRef` is `null` | Nothing; no request |
| Archive, then a view switch | The restarted read and the old read answer after the switch | "still ignores the late answers of the view it left after a removal started a fresh read" | `reloadRequestRef` | The other view's list is untouched |
| Any action | Never answers | none | none: the card's buttons stay on the busy label | The busy label; the other cards and the page still work; a reload clears it |

The request that never answers has no test and no timeout, but it is visible (the busy label) and limited to one card, so it is not a critical gap.

## Checks

- Tests written first and seen failing: 7 suites failed (3 on missing modules), 41 tests failed in the others.
- `hostdocuments` and `hostowners`, serially with `--runInBand`: 28 suites with 824 tests before, 31 suites with 933 tests after, all passing, no act or prop-type warnings.
- P3 fix (2026-12-15), tests first: the focus assertions after archive, restore, delete and a 404 failed (4 tests) before the fix; the Cancel test and the other-view test passed before and after.
- Full web suite (`CI=true npx react-scripts test --watchAll=false`, before the P3 fix): 5 suites fail, none from this change. `HostPayments` and `panoramaElitePagesPin` fail the same way on the `e4e19e90e` versions of the changed files (8 tests, 4 snapshots); `QuoteAvailabilitySection`, `eliteSitePropertyRequestPage` and `websiteEditorPageSiteProperties` pass alone, with and without the change, and time out only under the full run.
- Prettier 3.8.1 with `--end-of-line crlf`: every changed `.js` and `.scss` file passes. The four content files were already unformatted at `e4e19e90e` and are not reformatted; the new objects are in the expanded form Prettier keeps.
- ESLint (`react-app`, `react-app/jest`), per file and rule against `e4e19e90e`: no new findings. The 32 in `DocumentCard.test.js` and the 1 in `documentService.test.js` were there before.
- `HostOwners.scss` compiled with `sass` before and after the colour move: byte-identical.
- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) a removal that keeps the card (4 tests fail);
  - b) Delete without the dialog (7);
  - c) Escape closes while deleting (2);
  - d) a 404 that keeps the card (4);
  - e1) the page asks the archived view without `archived` (8);
  - e2) the service drops `archived=true` (1);
  - f) a late answer of the other view applied (1);
  - g) a removal applied to another view's list (1; run again after the P3 fix);
  - h) no focus on the heading after a removal (4).
- a ran again after the P3 fix (4).
- PR review fixes (2026-12-16), tests first: point 1, 2 page tests failed before the fix ("does not bring an archived card back …", "still ignores the late answers …"); "starts no extra read …" passed before and after, as a guard. Point 2, 4 tests failed before the fix (the 3 service "another id" cases and the component id test); the component "an unreadable answer" case passed before and after, as a guard.
- `hostdocuments` and `hostowners`, with `--runInBand`, after the PR review fixes: 31 suites with 933 tests before, 31 suites with 940 tests after, all passing. The React Router future-flag warnings come from `hostowners/pages/hostOwnerDetailRoute.test.jsx`, outside this change.
- Prettier 3.8.1 with `--end-of-line crlf` and ESLint against `a6446871d`, per file and rule, on the six changed `.js` files: no new findings (the 1 `no-script-url` in `documentService.test.js` was there before).
- Mutations for the PR review fixes, each restored and checked with SHA-256, each caught:
  - i) no restart after a removal (2 tests fail);
  - j) the old read dropped but no fresh read started (2);
  - k) the read in flight never cleared, so every removal reads again (2);
  - l) a read that is no longer current applied on success (3);
  - m) the service accepts another id (3);
  - n) the component removes the id from the answer (1).
- Line endings: every changed file is CRLF in the working copy.
