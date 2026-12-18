# #2600 A host cancels a website booking (button and confirm step)

Branch: `2600-website-booking-host-cancel-button`, PR B of two. It was built on PR A (#4325, the backend), which is merged and deployed; acceptance was merged in afterwards with a merge commit (7f01db374), so the diff against acceptance holds only the button part. Reviewed: every commit before it was made, then the whole branch once more as a reviewer.

## What changed

- A "Cancel booking" card on the host's reservation page, only for a website booking (`STANDALONE_SITE`) that is Paid or Awaiting Payment and not checked out. These are the same rules the backend checks; the backend still decides.
- A confirm step. Paid: "The guest gets a full refund of {amount}. This cannot be undone.", where the amount is `total_price_minor`, the amount the backend refunds. Awaiting Payment: "The guest's payment link stops working and nothing is charged. This cannot be undone."
- One PATCH `cancel-website-booking` (#4325). After a confirmed answer the page shows the booking as cancelled with today's date and the refund status, and the card shows the outcome, without a reload.

```
Cancel booking ▶ confirm step ──Keep booking──▶ nothing is sent
                     │ confirm: one request, both buttons off while it runs
                     ▼
     PATCH cancel-website-booking ──no answer in 35 s──▶ "could not confirm; reload first"
          │
          ├ 200 with status Cancelled ▶ page: Cancelled, date, refund status
          │      ├ refund null ──────────▶ "Nothing was charged, and the payment link no longer works."
          │      ├ refund refunded ──────▶ "The guest gets a full refund of €X." (X from amountCents)
          │      └ any other status ─────▶ warning: "not confirmed yet, so Domits support arranges it"
          ├ 200 with anything else ─────▶ "could not confirm; reload first"
          ├ 400 403 404 409 ────────────▶ the backend's reason (nothing changed)
          ├ 401, or no token ───────────▶ "You are signed out. Sign in again, then cancel the booking."
          ├ 500 ────────────────────────▶ "The booking was not cancelled. Please try again."
          └ 502 504, no connection ─────▶ "could not confirm; reload first"
```

## What could go wrong and how it is closed

| Risk | Closed by | Test |
|---|---|---|
| A double click sends two cancel requests | A ref is set before the request and cleared after it, so a second click in the same render stops at once; the button is also disabled. The backend's conditional cancel (#4325) stays behind it | two clicks inside one `act()`: 2 calls before the fix, 1 after |
| The request times out or the connection drops | The wait stops after 35 s (API Gateway answers within 29 s). For 502, 504, a lost connection or no answer the host reads "We could not confirm the cancellation. Reload the page to see whether the booking is cancelled before you try again.", because the cancel and refund may have gone through. The booking is not shown as cancelled | table of answers; fake timers: still waiting at 34.999 s, message at 35 s |
| A raw gateway text reaches the host | The backend's reason is only shown for 400, 403, 404 and 409; never for 5xx | "Endpoint request timed out" and "Internal server error" rows |
| An empty or unexpected 200 is read as a cancel, and a paid booking shows "nothing charged" | Only an answer with `status: "Cancelled"` counts; anything else gets the "could not confirm" text | "an answer that does not confirm the cancel" |
| The button shows for a booking that cannot be cancelled | Website source, Paid or Awaiting Payment, no `checked_out_at`; a broken condition turns the test red | marketplace, request, cancelled, checked out, failed |
| The outcome is lost or only shown in a toast that disappears | The card shows the outcome until the host leaves the page; the page shows status, date and refund status at once | refunded, not confirmed, unpaid |
| The page decides the outcome instead of the backend | The text comes from the answer: `refund` null, `refund.status`, `refund.amountCents`; a status the page does not know counts as not confirmed | util table, page tests |
| A late answer lands on another booking the host opened meanwhile | The outcome and the page update only apply to the booking id the cancel was for; the card is keyed by that id | outcome not carried over; answer after leaving |
| The confirm step names a different amount than the refund | The amount comes from `total_price_minor`, read and checked the same way as in `cancelPaid`; without it the backend refunds nothing and answers 409 with "Contact Domits support" | `total_price` 2450 with `total_price_minor` "240000" shows €2,400.00 |

## Findings from the gate and the final review

| Where | Finding | Done |
|---|---|---|
| HostReservationDetails.js | After leaving for another booking during the request, the answer marked that other booking as cancelled | Fixed in b50bc801f with a test |
| WebsiteBookingCancelCard.jsx | `role="status"` on a div fails the SonarCloud gate on new code (seen on #4298) | Fixed in 3d79b6c82: the outcome text is an `<output>` |
| websiteBookingCancel.js | A 403 or 404 made by API Gateway itself (for example on a wrong URL) would show its raw text | Not taken over: only with a broken configuration, and then every action on the page fails |
| WebsiteBookingCancelCard.jsx | The confirm step has no `role="dialog"`, no focus move and no Escape | Not taken over: the page's other confirm modals work the same way; a change belongs to all of them |
| hostReservationDetailsTranslations.js | The new texts are English in every language | Same as the other actions on this page (`checkOutAction` also lives only in the English default) |

## Open before a first host

- A refund that is still pending at Stripe (an iDEAL refund can start pending) is shown to the host and emailed to the guest as "support arranges it". Nothing tells support yet and nothing follows the pending refund (no `refund.updated` webhook); see the #4325 record. Someone has to watch bookings with `refund_status = unknown` until that exists.
- The backend allows a host cancel with a full refund during or after the stay, as long as nobody checked the guest out (`assertBookingNotClosed` only checks `checked_out_at`); the button follows that rule. Whether that is wanted is a product decision.
- After a reload the outcome text is gone; the page then shows the refund status row as for every cancelled booking ("Unknown" for the support case).

## Screenshots

Local build of this branch, logged in as a host. The host's account has no paid website booking, so one paid website booking (€845.00, guest "Sample Guest") was added to the host's reservation list in the browser through request interception; nothing was stored. Emails and ids are blurred.

Every PATCH from that browser was answered in the browser or blocked, from before the login on. A self-test before the login proved both (a PATCH without a mock was blocked; with a mock it got the mock's 418). The error state comes from a mocked 504 with API Gateway's text. Counter at the end: two PATCH requests answered in the browser (the self-test and the confirm), one blocked (the self-test), none sent to the bookings API.

| The button | The confirm step | An error |
|---|---|---|
| ![Cancel booking card](assets/2600-website-booking-host-cancel-button/1-cancel-button.png) | ![Confirm step with the refund amount](assets/2600-website-booking-host-cancel-button/2-confirm-step.png) | ![Gateway timeout in the confirm step](assets/2600-website-booking-host-cancel-button/3-error-state.png) |

## Checks

- Commits: 6f4db6c13 (one request), 83ecf9940 (failures and timeout), 0919cae0c (outcome from the answer), b50bc801f (late answer), 8787de815 (button visibility tests), 485c06ce6 (stored refund amount), 3d79b6c82 (output element). Each started with a failing test, except the test-only and refactor commits.
- Before every commit the whole web and backend suites ran: web 437 suites green; backend only the two known PropertyHandler suites red, which need a live database. One web run hit the known `HostTasks.test.js` flake, in a file this branch does not touch; the rerun was green before the commit.
- Prettier: new files formatted; in the two existing files the number of Prettier deviations is the same as on acceptance.
- Size against acceptance: 8 code and test files, 670 lines, before this record and the screenshots.
