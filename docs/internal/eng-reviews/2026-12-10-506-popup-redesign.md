# feat(distribution): redesign the connect and turn-off popups (#506)

Pull request: #4249
Issue: #506
Reviewed commits: `ebb237179`, `71577a1ad`, `994b0199b` on `feat/506-popup-redesign` (built on #4237, merged), each reviewed before its commit
Result: no blocking findings, no P2/P3

The popups now follow Enes's mock screens (saved for the report as `2026-12-09-mock-checklist-*.png` and `2026-12-09-mock-disconnect-*.png`).

```
Connect checklist                              Turn-off confirm
─────────────────                              ────────────────
[logo]                                         [ ! ]
Connect Airbnb                          ✕      Turn off Airbnb?                      ✕
Your listing must already exist on Airbnb.     (lines from describeDisconnectConfirm)
──────────────────────────────────────         ──────────────────────────────────────
☐ I am the owner of the Airbnb account,        ☐ I have snoozed or unlisted this
  not a co-host                                  listing on Airbnb.   (Airbnb only)
──────────────────────────────────────         ──────────────────────────────────────
☐ No other channel manager is connected
  to this listing
──────────────────────────────────────
                      Cancel  Continue                           Cancel  Turn off
```

## Changes

- `ChannexModalShell` gets an optional `icon`, shown above the title. The connect popup passes the platform logo, the turn-off popup a red "!". Both are decorative (`alt=""` / `aria-hidden`): the title says the same.
- Checklist lines are one fact each, so every line can get its own "How do I do this?" guide in the next PR: Booking.com 1 line, Airbnb 2 (owner, not a co-host / no other channel manager), Vrbo 2 (no other property management system / iCal links removed). "PMS" from the mock is written out, because hosts do not all know the term.
- "I will disconnect only with the switch on this page" is gone (Enes's decision): the Channex screen says it under the frame, and a host who turns off a channel inside Channex is now detected and shown as "switched off outside Domits" (#4152, #4229).
- One shared look for all Distribution popups: wider (30rem), bigger title, rows with lines between them, a bigger green checkbox.
- Refactor first, in its own commit: the platform logos moved from `PlatformCard` to `utils/platformLogos.js`, so the popup and the tile share them.

## Findings

None that needed a decision. Noted:

| Severity | Where | Note |
|---|---|---|
| note (confidence 9/10, impact nil today) | `connectChecklist.js`, `describeConnectChecklist` | An OTA without its own lines now gets an empty list, so Continue is enabled at once. Before, every OTA had at least the disconnect line. Only Booking.com, Airbnb and Vrbo exist (`PLATFORMS`), and a new OTA needs its own lines written anyway. |

## What already exists

- `ChannexModalShell` already handles focus, Escape, the backdrop and the pinned header; the icon is one more optional slot, not a new popup.
- `describeDisconnectConfirm` (incl. #4229's outside-switched-off text) is unchanged; only the popup around it changed.

## Failure modes

| New path | Realistic failure | Test | Handling | What the host sees |
|---|---|---|---|---|
| Logo in the popup | logo missing for an OTA | no | `src` undefined, image hidden by `alt=""` | the popup without a logo |
| Checklist | an OTA with no lines | yes (`[]`) | Continue enabled | goes straight to Channex |

## Not checked in the browser

The turn-off popup: turn-off is still locked until Rakib's unlock PR, and unlocked it would really disconnect a channel. Its tests cover the icon in both the normal and the outside-switched-off version.

## Not in scope

- "How do I do this?" links and the step-by-step guide: next PR, needs Channex staging screenshots.
- Button text "Disconnect" from the mock: the tab says "turn off" everywhere, so the button stays "Turn off".
