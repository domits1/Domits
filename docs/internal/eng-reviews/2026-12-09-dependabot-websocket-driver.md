# fix(deps): bump websocket-driver override to 0.8.3 to close Dependabot alerts

Pull request: not opened yet
Issue: none (websocket-driver Dependabot alerts in frontend/web)
Reviewed commit: working tree on b9848b7b7
Result: 1 finding, accepted (non-blocking)

## The fix

`websocket-driver` 0.7.5 has 7 high alerts and 1 critical alert. All are fixed in 0.8.3. The package is already pinned in the `overrides` of `frontend/web/package.json` (commit af34331fd), so the change raises that pin from `0.7.5` to `0.8.3` and runs `npm install`.

```
Package                Alerts                                              Before -> After
-------                -------                                             ---------------
websocket-driver       #476 #478 #479 #480 #481 #484 #485 (high), #477 (critical)   0.7.5 -> 0.8.3
websocket-extensions   (none, required by websocket-driver 0.8.3: >=0.2.0)          0.1.4 -> 0.3.0
```

No other versions change.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | `frontend/web/package.json`, `overrides` | Its only parent, `sockjs@0.3.24` (latest), declares `websocket-driver: ^0.7.4`, so 0.8.3 is outside that range and only installs through the override. 0.8.0 has one behaviour change: the draft-75/76 protocols (pre-2011) are now off by default (`allowDrafts`). | Accepted. All other 0.8.x changes are security fixes (changelog of faye/websocket-driver-node). Browsers use RFC 6455, not the draft protocols. The package only runs in the development server (react-scripts -> webpack-dev-server -> sockjs) and is not part of the production bundle. Domits code does not import it. A sockjs echo test over a real WebSocket passes with 0.8.3. |

## Not in scope

- Medium and low alerts for `glob`, `minimatch`, `terser` and `i18next`.

## Verification

- `git diff --stat`: `frontend/web/package.json` (1 line) and `frontend/web/package-lock.json` (9+, 9-).
- `npm ls websocket-driver websocket-extensions`: websocket-driver 0.8.3 (overridden, also used by faye-websocket `>=0.5.1`), websocket-extensions 0.3.0.
- `npm audit` in frontend/web: high 6 -> 1, critical 1 -> 0.
- sockjs echo test: a `ws` client connects to a sockjs server on `/sockjs-node/websocket`, sends a message and receives the echo.
- `npm run build` in frontend/web succeeds (with a temporary `src/aws-exports.js`, not committed).
