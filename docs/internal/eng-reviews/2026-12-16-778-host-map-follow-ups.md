# fix(hostproperty): host map follow-ups from the review of #4275 (#778)

Pull request: not opened yet
Issue: #778 (related only)
Branch: fix/778-host-map-follow-ups, from acceptance after #4275 was merged
Result: no blocking findings. Five reviews, one per code commit, each on the staged diff.

## What this closes from Karim's review of #4275

| Point | What was wrong | What we did |
|---|---|---|
| a | `savedAddressRef` was updated after a save even when the address was incomplete and no location was sent, so the "You changed the address" hint went away while the old pin stayed | It is updated only when `getLocationPayload(address)` is not undefined |
| b | A failed refetch after a good save said "We couldn't place this address on the map yet", which is wrong | `fetchStoredLocationPoint` returns `{ failed: true }` for a failed read and null for no point. A failed read shows no stored pin, keeps the city map, and says "We couldn't load the stored location. Reload the page to see it." |
| c | The refetch result was applied when the host had opened another listing during the await | The result is dropped when the open listing is no longer the one the read was made for |
| d | The comment "Any save can change it" was not true | Rewritten: an incomplete address sends no location, and the Photos tab returns before the refetch |
| e | The comment "only the host gets this url" was not fully true | Says the map provider (Google) also receives the exact point in the iframe url |
| f | The backend test fake changed the row in `set()`, and checked only through the host mapper | The row changes in `execute()`, and the raw stored columns are asserted too |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P5 (9/10) | hostPropertyApi.js, comment above `fetchStoredLocationPoint` | The old comment said a failure gives null, which contradicted the new `{ failed: true }` | Fixed in the same commit |
| P4 (6/10) | HostPropertyEditor.js:608, `setForm(normalizedForm)` after `await savePropertyChanges` | Existed before this branch. If the host opens another listing while the save request is still running, the saved form, the title update, the snapshots and the toast land on the new listing. The guard added here covers only the location refetch | Not fixed here. Needs its own ticket (abort or compare the listing after the save) |
| P5 (7/10) | hostLocationMap.js:8-9, `STORED_POINT_NOTE` | Existed before this branch. The host copy says "Only you and your co-hosts see this exact point", and the map provider receives it too | Not changed here. It is product and privacy wording, and a test pins the text |

## Decisions

- A failed read shows the city map, as a missing point does, with its own text. The old stored pin is never shown next to a possibly changed address.
- The listing guard is a ref kept in sync by an effect. The save handler's closure cannot see the newer id, and the load effect's `isMounted` flag covers loads only.
- `fetchStoredLocationPoint` has one caller, the editor, so the new return shape touches nothing else.

## Failure modes

- Incomplete address saved: hint and old pin stay. Tested.
- Refetch fails after a good save: load-failed text, no stored pin, city map. Tested at the api and the editor. A later good save brings the pin back. Tested.
- Refetch answers after the host opened another listing, with a point or with a failure: dropped. Tested for both.
- Repository builds the location update and never runs it: the backend test now fails. The old test passed.

## Tests and mutation checks

Mutations that failed the tests, restored from backups in the scratchpad:

- a: update the saved address on every save (1 test)
- b: the editor ignores `failed` (editor tests), and the api returns null on failure (api tests), 4 tests in total
- c: guard removed (2 tests, a late point and a late failure)
- f: the repository's clearing removed (1 test), and the repository's `.execute()` removed (1 test). The old test passed with `.execute()` removed.

Full suites after each commit were compared with the baseline taken before any edit (web 2 failing suites, the two known ones; backend 42 failing suites, the known ones). No new failing suite. Under load a few unrelated suites failed in some runs (`eliteSinglePropertyRequest`, `HostSettingsPrivacySecurity`, `listingReviewNotifier` and others) and each passed when run alone. This commit changes docs only, so it did not run the suites again.

## Not in scope

- The in-flight save window above.
- The wording of `STORED_POINT_NOTE`.
- Dragging the marker to correct the point.
