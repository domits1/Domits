# fix(deps): bump minimatch and terser within range to close Dependabot alerts

Pull request: not opened yet
Issue: none (minimatch and terser Dependabot alerts in frontend/web and backend lockfiles)
Reviewed commit: working tree on b860a4f04
Result: 1 finding, accepted (non-blocking)

## The fix

Two transitive dependencies account for 1 medium and 2 low alerts. The patched versions are inside the ranges their parents already accept, so neither `package.json` changes. The change is `npm update minimatch terser` in `frontend/web/` and `npm update minimatch` in `backend/`.

```
Package     Where           Alerts          Before -> After
-------     -----           ------          ---------------
terser      frontend/web    #473 (medium)   5.46.0 -> 5.51.4
minimatch   frontend/web    #472 (low)      11.0.9 -> 11.0.12 (5 nested copies)
minimatch   backend         #471 (low)      11.0.9 -> 11.0.12 (copy under typeorm)
```

Parents declare `^5.x` for terser (terser-webpack-plugin `^5.31.1`, html-minifier-terser `^5.10.0`, metro-minify-terser `^5.15.0`, rollup-plugin-terser `^5.0.0`) and `^11.0.1` or `^11.0.5` for minimatch 11. No other versions change.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | `frontend/web/package-lock.json`, `node_modules/terser` | terser is the minifier in the production build (through terser-webpack-plugin), so this minor bump changes the build tooling. | Accepted. It stays inside `^5.31.1`, and `npm run build` compiles successfully with 5.51.4. The copy of minimatch under typeorm in backend is a runtime dependency (entity path matching); that is a patch release within `^11.0.5`, and the backend tests run in CI. |

## Not in scope

- `glob` (#475 backend, #483 frontend/web, medium). The advisory covers every version up to 14.0.5. The vulnerable copy is glob 7.2.3, required as `^7` by jest, rimraf, @babel/cli and workbox-build. There is no patched 7.x, and forcing glob 14 would break those tools (different API). Dev tooling only; the issue needs an absolute `ignore` pattern with braces in the `cwd` path.
- `i18next` (#464, medium) in `frontend/app/Domits/package.json`. The fix needs i18next 24 -> 26 (two majors) in the mobile app, which has no lockfile and no CI build. It needs a test in the app by its maintainer.

## Verification

- `git diff --stat`: only `frontend/web/package-lock.json` (18+, 18-) and `backend/package-lock.json` (3+, 3-) change.
- `npm ls terser minimatch`: every copy of terser is 5.51.4 and every copy of minimatch 11 is 11.0.12.
- `npm audit`: frontend/web low 1 -> 0, moderate 41 -> 40; backend low 1 -> 0.
- `npm run build` in frontend/web succeeds (with a temporary `src/aws-exports.js`, not committed).
- The backend tests were not run locally, because they call AWS with the configured credentials. CI runs them on the pull request.
