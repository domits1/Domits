# Channex review provider adapter

Issue #3237

Reviewed the feature diff against origin/acceptance in four passes covering architecture, code quality, tests and performance. An independent reviewer identified the same deployment and HTTP resource concerns recorded below. Both are fixed.

## Findings

| Severity | Evidence | Decision |
|---|---|---|
| P1 (10/10) | .github/workflows/deploy.yml:181 copies shared code to the package root with cp -r ./backend/functions/.shared ./deploy_temp/.shared | Place the adapter at the Review System package root and use its existing shared import convention. |
| P2 (9/10) | providerClient.js:553 branches on if (!response.ok) before reading the response body | Cancel the failed response body before returning the sanitized error and assert cancellation for error statuses. |
| P1 (10/10) | channexReviewProvider.js:44 checks externalPropertyId against propertyId | Both reads verify the returned owner scope. This is required because the existing key may cover multiple listings. The cross-property tests enforce this boundary. |

## Existing infrastructure and decision

The shared provider client supplies Channex authentication, the base URL, JSON parsing, the abort deadline and Retry-After parsing. The adapter reuses the listing ownership rule, active Channex mapping and integration credential store used by the distribution connect flow.

A single page per call keeps work proportional to the requested page size. The existing all-pages walker serves a different caller and would fetch extra data. ARI retries start at 60 seconds and run through a durable worker. Synchronous reads instead use one short jittered retry and return long cooldowns to callers.

```text
Verified caller -> listing ownership -> active mapping -> credential store
                -> shared client -> validate review scope -> provider read model
```

## Failure modes and checks

| Failure | Handling and test |
|---|---|
| Foreign listing or provider property | Reject before secret access or before returning any review. Both collection and detail paths have coverage. |
| Missing or invalid credential | Return a permanent configuration error. Tests verify the transport stays idle. |
| Malformed detail | Return a permanent invalid-response error. Tests include bad envelopes, inconsistent IDs and null score entries. |
| HTTP rejection | Return stable status and retry metadata without the upstream body. Tests cover each requested status and bound attempts. |
| Connection failure or slow response | Surface a transient transport or timeout error after at most two attempts. Mocked fetch failures and aborts exercise both paths. |

## Scope

- The adapter only reads provider reviews. No route, migration, persistence, synchronization or write integration is included.
- Verification uses mocked Channex requests. Live property configuration and API behavior still require staging verification before connecting a product caller.
