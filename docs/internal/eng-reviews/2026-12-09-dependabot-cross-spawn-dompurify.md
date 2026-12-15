# fix(deps): bump cross-spawn and dompurify within range to close Dependabot alerts

Pull request: not opened yet
Issue: none (Dependabot alerts in frontend/web and backend lockfiles)
Reviewed commit: working tree on 2686624fc
Result: 1 finding, accepted (non-blocking)

## The fix

Two transitive dependencies account for 5 high, 2 critical and 1 medium alert. The patched versions are inside the ranges their parents already accept, so neither `package.json` changes. The change is `npm update cross-spawn dompurify` in `frontend/web/` and `npm update cross-spawn` in `backend/`.

```
Package       Where                   Alerts                                  Before -> After
-------       -----                   ------                                  ---------------
cross-spawn   frontend/web            #469 #482 (high), #466 (critical)       7.0.6 -> 7.1.2
cross-spawn   backend (dev)           #468 #474 (high), #465 (critical)       7.0.6 -> 7.1.2
dompurify     frontend/web            #470 (high), #467 (medium)              3.4.17 -> 3.5.1
```

Every parent of `cross-spawn` declares `^7.0.x` (eslint, execa, cross-env, react-dev-utils, patch-package, @react-native/debugger-shell). `dompurify` comes in through `jspdf`, which declares `^3.3.1`.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | `frontend/web/package-lock.json` | npm 11 made two changes besides the bumps: it removed an unused top-level copy of `@types/node-fetch@2.6.13`, and it added `"peer": true` to eight entries (cliui, node-fetch, string_decoder, tr46, webidl-conversions, whatwg-url, yargs, yargs-parser). | Accepted. `@aws-amplify/core` pins `@types/node-fetch` to 2.6.4 and keeps its own nested copy, which is unchanged (`npm ls @types/node-fetch`). The `peer` flags are metadata only; no version changes. |

## Not in scope

- `websocket-driver` 0.7.5 -> 0.8.3 (8 high, 1 critical in frontend/web). It is pinned in the `overrides` of `frontend/web/package.json`, and its only parent, `sockjs@0.3.24` (latest), declares `^0.7.4`. The fix has to force a version outside that range, so it gets its own pull request with a dev-server check.
- Medium and low alerts for `glob`, `minimatch`, `terser` and `i18next`.

## Verification

- `git diff --stat`: only `frontend/web/package-lock.json` (16+, 18-) and `backend/package-lock.json` (3+, 3-) change.
- `npm ls cross-spawn dompurify`: every installed copy is cross-spawn 7.1.2 and dompurify 3.5.1.
- `npm audit` in frontend/web: critical 2 -> 1 (the remaining one is websocket-driver). In backend: critical 1 -> 0.
- `npm run build` in frontend/web succeeds (with a temporary `src/aws-exports.js`, not committed).
- The backend tests were not run locally, because they call AWS with the configured credentials. CI runs them on the pull request.
