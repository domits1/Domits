# feat(distribution): tell a failed access check apart from "no access" on the Distribution guard (#506)

Issue: #506 (follow-up from #3917)
Reviewed commits: `686993470` (classification), `553ddb0e4` (guard), the `.catch` fix after them
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | `channexCertificationAccess.js`, `loadChannexAccessState` and `loadChannexAccess` | The signed-in-user lookup now exists twice. The sidebar function was left untouched on purpose, so the sidebar is byte-for-byte unchanged. | Accepted. A shared helper can follow as its own refactor. |
| P3 (6/10) | `channexCertificationAccess.js`, `catch { return CHANNEX_ACCESS_STATE.DENIED; }` around `Auth.currentAuthenticatedUser()` | Every Auth rejection counted as denied, including a token refresh that fails on the network. | Reversed in the review update below: only `"No current user"` is denied. |
| P3 (6/10) | `channexCertificationAccess.js`, `isDeniedStatus` | A 401 from an expired session reads as "not available", and Retry cannot fix it. | Reversed in the review update below: a 401 is now the error state. |
| P3 (6/10) | `ChannexInternalRoute.jsx`, `loadChannexAccessState().then(setState);` | No `.catch`. The function catches every path today, so it never rejects. A future edit that lets it reject would leave the guard on "Checking…" with nothing logged. | Fixed in the follow-up commit: the guard catches a rejection and shows the error state. Covered by the test "shows the error sentence and Retry when the access check rejects". |
| P3 (6/10) | `ChannexInternalRoute.test.jsx`, `jest.mock` | The mock repeats the `CHANNEX_ACCESS_STATE` values. | Accepted. `requireActual` would load `Auth` in the guard test. |

## Architecture and data flow

The guard stays a UX layer. The backend allowlist is the real protection for every `/integrations/channex/*` route, and it is unchanged. `GET /integrations/channex/admin-access` is not a protected route, so a non-allowlisted user gets `200 { allowed: false }`, never 403. Only a 403 or `allowed: false` means the allowlist said no. A 401 is an expired session, so it is the error state and Retry is offered.

```text
ChannexInternalRoute ── loadChannexAccessState() ── Auth user ──▶ GET admin-access

  Auth rejects "No current user" / no sub ....... denied
  Auth rejects with anything else ............... error
  { allowed: true } ............................. allowed  ──▶ page
  { allowed: false } or status 403 .............. denied   ──▶ "not available"
  no status (network), 401, 5xx, other 4xx,
  empty or non-boolean answer ................... error    ──▶ sentence + Retry

Pages2 sidebar ── loadChannexAccess() (boolean, unchanged) ── hidden on denied and on error
```

Retry sets the state to checking, so the button is gone while a check runs and cannot be clicked twice. The access function logs the real error with `console.error` for the error state only. Denied logs nothing.

## Not in scope

- Redirecting to sign-in on a 401.
- Backoff on Retry. Each click is one cheap read-only GET and cannot overlap.
- Making the boolean functions delegate to the new one.

## What already exists

- `requestChannex` already puts `status` on the error, so no API change was needed.
- The guard reuses `chdist-btn chdist-btn--primary`, `host-chdist__error` and the `<output>` checking sentence. No CSS was added.

## Failure modes

| Failure | Test | Handling | What the host sees |
|---|---|---|---|
| Network failure (also while reading the signed-in user), 401, 5xx or other 4xx | yes | `ERROR`, logged | Error sentence and Retry |
| Empty, text or non-boolean answer | yes | `ERROR`, logged | Error sentence and Retry |
| `allowed: false`, 403, signed out (`"No current user"`) | yes | `DENIED`, not logged | "Distribution isn't available for this account." |
| Retry double-clicked | yes | Button hidden while checking | One request |
| Unknown state value | yes | Default-deny | "Not available" |

No critical gap.

## Mutation checks

Each mutant was applied, a test went red, and the change was reverted.

- A 5xx classified as denied, `allowed: false` as error, a truthy `allowed` accepted, a signed-out user as error, and 403 not denied: all caught by `channexCertificationAccess.test.js`.
- Denied showing the error UI, error showing the denied sentence, the error sentence losing `role="alert"`, and the not-allowed fallback removed: all caught by `ChannexInternalRoute.test.jsx`.
- Retry not resetting to checking (double-click), Retry doing nothing, and the new `.catch` removed: caught.
- `loadChannexAccess` returning true on a throw: caught by the existing `Pages2` and `channexadmin` tests.

## Tests

The frontend/web suite has one failure, `panoramaElitePagesPin.test.jsx`, which fails the same way on `origin/acceptance`.

## Review update (PR #4033 review)

- A 401 is now the error state, not denied. Only 403 and `allowed: false` mean the allowlist said no. Mutation: putting `401 ||` back in `isDeniedStatus` turns the 401 case red.
- Signed-out detection reads `Auth.currentUserPoolUser()`. In `@aws-amplify/auth` 5.6.23 `currentAuthenticatedUser()` turns every failure, including a token refresh that fails on the network, into the same string `"The user is not authenticated"`, so its message cannot tell signed-out from network. `currentUserPoolUser()` rejects with exactly `"No current user"` when nobody is signed in and with the raw error otherwise. Only that string is denied. Anything else is the error state and is logged.
- Same user object: `currentAuthenticatedUser()` returns the object from `currentUserPoolUser()` unchanged, so `attributes.sub` is the same. No federated sign-in is used (`oauth: {}` in `aws-exports.js`, no `federatedSignIn` in `src`). The sidebar `loadChannexAccess` still uses `currentAuthenticatedUser()` and is untouched.
- Known limit: an expired or revoked refresh token also rejects with a raw error, so it shows the error state, and Retry cannot fix it until the user signs in again.
- Mutations, each turned a test red and was reverted: any rejection treated as denied, the signed-out match inverted, 403 not denied.
- Comments: the team rule is no new comments in code. The one comment this PR added is removed. Its reason lives here: unlike `loadChannexAccess`, `loadChannexAccessState` reports a failed check as the error state instead of reading it as "no access". `// UX guard only…` in `ChannexInternalRoute.jsx` and `// Kept so bookmarks…` already exist on `origin/acceptance`, so they are not part of this PR and stay.
