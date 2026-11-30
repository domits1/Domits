# feat(messaging-preferences): leave switched-off channels out of the host's inbox

Pull request: to be opened (stacked on the API pull request)
Issue: messaging preferences (scope: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-inbox-filter
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (7/10) | messageService.js `findHiddenPlatforms` | If the preference table is missing (migration not applied) or the read fails, `GET /threads` would answer 500 and the host would see an empty inbox. | Fixed: a failed read logs a warning and shows every channel. Test added. |
| P3 (7/10) | messageService.js `getThreads` | A host who is also the guest of another host's thread must not lose that thread because of their own host choices. | Fixed: only threads where the user is the host are filtered. |
| P3 (6/10) | messageService.js `findHiddenPlatforms` | A stored `DOMITS` row switched off (written by hand, the API refuses it) would hide direct guests. | Fixed: `isAlwaysShown` keeps DOMITS visible. Test added. |
| P3 (5/10) | getThreads | Hidden threads are only left out of the list; opening one by id, its messages and new incoming messages are unchanged. | Accepted: the scope is what the inbox shows. Nothing is deleted or stopped, so switching a channel back on shows everything again. |

## Not in scope

- The settings screen. It comes in its own pull request.
- Realtime: a message arriving on a hidden channel still reaches the websocket; the screen pull request decides how the inbox handles it.
