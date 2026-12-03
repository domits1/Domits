# feat(distribution): turn distribution on through the real route

Pull request: pending
Issue: #506
Reviewed commit: staged diff before the code commit
Result: no blocking findings

## Change

`enableDistribution` was the last host distribution call that stayed mock when `REACT_APP_REAL_DISTRIBUTION=true`. In real mode it now sends `POST /integrations/channex/host/listings/{propertyId}/distribution` through `requestChannex`. The body is `{ chosenTimezone }` only when the host picked a timezone, otherwise `{}`. The mock is kept as `mockEnableDistribution` and is still used when the variable is unset. `disconnectChannel` and `DISCONNECT_AVAILABLE` are not touched, so the turn-off lock stays.

```text
useConnectFlow
      |
      v
enableDistribution  (hostDistributionApi.js, chosen once at module load)
      |
      +-- variable unset  --> mockEnableDistribution
      |
      +-- variable "true" --> realApi.enableDistribution --> requestChannex POST
                                                              |
                                          { status } or Error(.status, .responseBody.errorCode)
                                                              |
                                          classifyEnableError (unchanged), then the listings are read again
```

## Findings

- [P3] (confidence: 6/10) hooks/useConnectFlow.js:108-111: `withTimeout` stops waiting after `ENABLE_TIMEOUT_MS` but does not abort the `fetch`. A turn-on that outlives the timeout can still finish on the server. This does not block: the route is idempotent (`ALREADY_CONNECTED`, and a `PROVISIONING` listing is resumed), and the hook already sets `unconfirmedSetupPropertyId` when the re-read cannot confirm. Reported, not changed here.
- [P3] (confidence: 8/10) services/hostDistributionRealApi.js:41-45: an empty-string `chosenTimezone` sends `{}`, not `{ chosenTimezone: "" }`. This is intended, since the backend must receive a timezone only when the host picked one. A test covers it.

## Not in scope

- Turning off (`disconnectChannel`, `DISCONNECT_AVAILABLE`): the lock stays until its own backend route is live.
- Aborting a timed-out request: needs `AbortController` support in `requestChannex`, which every Channex call shares.
- Setting `REACT_APP_REAL_DISTRIBUTION` anywhere: no flag is committed as `true`.
- A route guard on `/distribution`: tracked separately, and needed before `MOCK_CONNECT_FLOW_ENABLED` goes live.

## What already exists

- `requestChannex` already sends a JSON body with `Content-Type: application/json` and throws errors with `.status` and `.responseBody`, so no new request code was needed.
- `utils/enableErrors.js` already classifies the error codes of this route.
- `useConnectFlow` already re-reads the listings after enabling and already omits `chosenTimezone` when none was picked.
- The mock keeps the same signature and answer shape, so hooks and components do not change.

## Failure modes

```text
Failure                                  Test                      Handling                        What the host sees
---------------------------------------  ------------------------  ------------------------------  ---------------------------
422 / 409 / 503 / 502 with errorCode     passes an error through   classifyEnableError             a specific message
                                         unchanged                 (existing tests)
Network failure (no response)            requestChannex tests      requestChannex wraps the error  the generic try-again message
Request outlives the timeout             useConnectFlow tests      unconfirmed-setup state         a message to check the listing
Variable "true" sends the mock by        switch test: real route   none needed                     n/a
mistake (real host sees fake success)    when "true"
Wrong path or body (mutation checks)     path, body and switch     n/a                             n/a
                                         tests each failed
```

No critical gap: every path has a test, handling and a visible message.

## Mutation checks

Each mutation failed at least one test and was reverted:

- Wrong path (`"enable"` instead of `"distribution"`): 2 tests failed.
- Body always `{ chosenTimezone }`: 1 test failed (the empty-string case).
- Switch always picks the mock: 1 test failed.

## Rollout

The change only runs where `REACT_APP_REAL_DISTRIBUTION=true`. Production and Jest keep the mock path, so nothing changes for hosts until the variable is set per environment.
