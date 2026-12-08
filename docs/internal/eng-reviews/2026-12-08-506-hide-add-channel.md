# fix(distribution): hide the account-level + Add channel button on the real Distribution tab (#506)

Pull request: [to fill in]
Issue: #506
Reviewed commit: staged diff on acceptance after #4215 (2 files)
Result: no blocking findings

Found in the acceptance live check of 8 Dec. With `REACT_APP_REAL_DISTRIBUTION=true` the platform cards replace everything account-level, but the old "+ Add channel" button stayed in the header, disabled (`MOCK_CONNECT_FLOW_ENABLED` is false). A host saw a button that does nothing. Connecting now happens per platform card.

```
REACT_APP_REAL_DISTRIBUTION=true  ─▶ platform cards, no + Add channel   (changed)
unset (production today)          ─▶ legacy view with + Add channel     (as before)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10), live check | `HostChannelDistribution.js`, header button | The button rendered in real mode although it can never be enabled there. | Fixed: rendered only with the account-level view (`showAccountLevel`), the same condition that already hides the status and the empty state. Tests for both modes. |

## What already exists

- `showAccountLevel` already hides the other account-level parts in real mode; the button now follows it instead of a new flag.

## Failure modes

None new: the change only removes a disabled button in real mode.

## Not in scope

- Removing the legacy account-level view and `MOCK_CONNECT_FLOW_ENABLED`: after production runs on the real tab.
