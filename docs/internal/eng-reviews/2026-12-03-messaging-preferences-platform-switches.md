# feat(messaging-preferences): a working switch per booking platform (#2260)

Pull request: to be opened (merge after the backend, #4134)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commits: the branch feat/messaging-preferences-platform-switches
Result: no blocking findings

## What changes

The Booking.com, Airbnb, Vrbo and Expedia cards each save their own choice (BOOKING_COM, AIRBNB, VRBO, EXPEDIA) instead of sharing CHANNEX. The "for now" texts from #4129 are gone. The layout, logos and Channex labels are unchanged.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | MessagingPreferencesPage.jsx `disabled={!channel \|\| savingPlatform !== null}` | Without #4134 the API does not return the new platforms. The four cards would look off and could not be used. | Merge #4134 first and wait until its Lambda is deployed. Written in the pull request. |
| P3 (7/10) | MessagingPreferencesPage.jsx `CHANNEL_CARDS` | CHANNEX has no card anymore, so a host cannot change that row. | Accepted: it only counts for a platform without its own choice, and each platform has a switch that overrides it. |
| P3 (5/10) | MessagingPreferencesPage.jsx `CHANNEL_CARDS` | Other platforms that Channex supports have no card. | Accepted: their conversations stay visible unless all four platforms are off (#4134). |

## What already exists

- The page, its loading, saving and error states, and the client that saves one platform (#4129, #4109).

## Failure modes

| Path | Failure | Test | What the host sees |
|---|---|---|---|
| Save one platform | network or server error | yes, existing | the old state and a text that says to try again |
| Load the channels | network or server error | yes, existing | a text that says to refresh |

## Not in scope

- Removing CHANNEX from the API. It stays as the fallback for choices saved before #4134.
- Refreshing an open inbox after a change. The inbox loads its conversations again when the host opens it.
