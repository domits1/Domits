# 506 - confirm for a channel switched off outside Domits

## Why

A card that is `NEEDS_ATTENTION` with `attentionReason: "DISCONNECTED_OUTSIDE_DOMITS"` was already switched off in Channex. Switching it off in Domits only clears the card on the backend and changes nothing on the platform. The normal confirm says the listing "will be closed for new bookings" and, for Airbnb, asks the host to tick a snooze box. Both statements are false here, so this case gets its own confirm.

## Rules

- The outside confirm applies only when `label === "NEEDS_ATTENTION"` and `attentionReason === "DISCONNECTED_OUTSIDE_DOMITS"`. Checking the reason alone would also match a stale or mislabelled card. Checking the label alone would catch `DISCONNECT_FAILED`, where turning off really does act on the platform and the normal confirm is correct.
- Any other reason, `null` or an unknown value gets the normal confirm. Failing towards the normal confirm is safer, because it warns about closing dates.
- The outside confirm has no Airbnb checkbox and no upcoming-bookings line for every platform. Nothing is changed on the platform, so there is nothing to snooze, and the count would suggest an effect that does not happen.
- The text says Domits only stops showing it as connected and tells the host to close their dates on the platform themselves. It does not claim anything about what the platform does.

## Where the data comes from

`PlatformCardsSection` already passes the whole channel to `useDisconnectFlow.start`, and the hook stores it unchanged. `DisconnectFlowLayer` was the one place that dropped the channel fields, passing only `upcomingBookingCount`. It now also passes `label` and `attentionReason` to `DisconnectConfirmModal`, which hands them to `describeDisconnectConfirm`.

`describeDisconnectConfirm` now also returns `confirmLabel`: "Turn off" normally, "Confirm" in the outside case. The modal renders it, so the button is no longer hardcoded.

## Not changed

- The flow keeps the channel it was started with. A refresh while the modal is open does not change the modal.
- The "Turning off {name}..." progress line is the same in both cases.
- `confirm` still calls `disconnectChannel`, so the backend is the single place that decides what turning off does.
- `PlatformCard`, `PlatformCardsSection`, `HostChannelDistribution`, `distributionStates`, `ConnectChecklistModal` and `connectChecklist` are untouched, because another PR is open on them.
- Branched from `origin/acceptance` without the unlock PR (`feature/506-unlock-turn-off`). This change touches no file of that PR, and with `REACT_APP_REAL_DISTRIBUTION` unset (Jest, mock preview) turn-off is available, so it can be tested.

## Tests

Outside case for Booking.com, Airbnb and Vrbo (title, text, no checkbox, no bookings line, Confirm calls `onConfirm`); normal confirm unchanged including the Airbnb checkbox; `DISCONNECT_FAILED`, `null`, an unknown reason, a non-`NEEDS_ATTENTION` label and a missing label all get the normal confirm; `DisconnectFlowLayer` passes the channel fields on.

Mutation checks, each reverted: dropping the reason check (6 tests failed), dropping the label check (2), changing the text (6), adding the Airbnb checkbox to the outside case (2), keeping "Turn off" as the button (7).
