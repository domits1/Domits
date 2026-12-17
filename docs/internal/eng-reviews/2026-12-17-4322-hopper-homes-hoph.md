# fix(distribution): Hopper Homes connectable through HOPH (#4322)

Pull request: (number after opening)
Issue: #4322 (follows #4329 and #4338)
Design: `docs/partner/integrations/channel_manager/channex/channex_new_channels_design.md`, section "Hopper Homes: HOPH in the connect screen"
Reviewed: the whole diff before the commit (self-review: no second reviewer was run)
Result: no blocking findings

After #4329 went live, the Channex connect screen did not offer Hopper Homes, so #4338 showed it as "Not available
yet". Channex support answered the same day (17 Dec, Andrew Yudin): the connect screen uses `HOPH` for Hopper Homes for
now, and `HPH` will be fixed. This PR asks for both and turns Hopper Homes back on.

```
connect screen channels=BDC,ABB,VRB,EXP,AGO,CTP,HOPH,HPH ─▶ Hopper Homes offered (HOPH today, HPH later)
channel list: HopperHomes | HOPH | HPH ─▶ otaCode HopperHomes ─▶ tile Syncing… / Live
```

## Changes

- Backend: `HOPH` added to the connect screen list and to the code map; `HPH` stays.
- Frontend: Hopper Homes is a normal platform again (tile, Sync status card row); Available in the marketplace.
- The checklist, note and guide for Hopper Homes were already in #4338.

## Findings

None. Both codes in the list are harmless: Channex ignores a code its screen does not know, as it did with `HPH`.

## Tests

- Backend: the connect screen filter and the `HOPH` code map, red without the change, green with it; whole suite only the 13 known baseline failures.
- Web: Hopper Homes Not connected and switchable, its Sync status card row, its marketplace card Available; whole suite only the two known Website-feature failures.

## Deploy check

After the merge and the backend deploy: open a tile on acceptance.domits.com and check that Hopper Homes is in the Channex screen's channel list. Only then the release to main. If it is missing, take the frontend part back out before the release.

## Not in scope

- Removing `HPH` once Channex fixes it: not needed, both stay harmless.
