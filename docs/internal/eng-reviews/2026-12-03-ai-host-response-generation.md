# AI-assisted host response generation backend

Pull request: not opened. Issue: AI-assisted host response generation (no issue ID supplied).
Review target: complete feature diff against prerequisite `feat/ai-host-response-provider` (`8cb23917d`).
Result: four-pass staged-diff review and independent second opinion complete; no blocking feature findings.
Validation:124 focused tests passed; targeted ESLint (Babel import-attributes parser), syntax and diff checks passed.
Full regression:30 ReviewSystem suites,686 tests passed, including existing manual response behavior.

## Architecture and existing behavior

Component flow: Cognito authorization ▶ controller ▶ ReviewService ▶ HostReviewService
▶ existing host-response SQL eligibility/ACL ▶ public-only context ▶ bounded provider ▶ suggestion JSON.
No arrows to response save, review publication, or notification delivery.
The legacy create/update response flows are `saveHostResponse` draft/edit/publish and
repository `createResponse`/`updateResponse`; none is called by generation.
Reuse the current username-based property owner/active Property Operations Manager access policy,
active property, published property-review and verified-stay rules. Do not mix in legacy host_id/sub checks.

## API

`POST /reviews/{id}/response/suggestion`, authenticated using existing API Gateway Cognito authorizer.
JSON body `{}` or `{"tone":"friendly"}`. Allowed tones: professional (default), friendly, appreciative, apologetic.
Review ID belongs in the path. No frontend review content, identity, extra fields or query parameters accepted.
Success200: `{"suggestion":"..."}` with `Cache-Control: no-store`; maximum500 characters, plain text.
Errors use existing controller JSON:400 invalid input/privacy/unsupported language,401 missing identity,
404 foreign/missing/ineligible review,429 shared quota,502 provider/invalid output,503 configuration,504 timeout.
All >=500 bodies retain existing generic error wording; status distinguishes the cause.
API Gateway must add the new POST resource using the existing Cognito authorizer, Lambda integration,
and standard OPTIONS/CORS setup before deployment; repository route registration does not deploy AWS resources.

## Four-pass findings and decisions

- Architecture: no new AI provider in the feature PR; depends on the separately reviewed AWS provider PR.
  Missing research ref was verified against origin; user authorized adding provider dependencies.
- Code quality: use an explicit projection both in SQL and at the provider boundary. Never send private feedback,
  reservation fields, guest contacts, authentication data or actor quota keys to the generation model.
- Tests: exercise authorization/input/tone/privacy-boundary/error/timeouts, SQL eligibility, controller and route,
  no automatic writes, and manual-response regression. Provider safety checks are mocked, not proof of model quality.
- Performance: one indexed review lookup, no history scan;10-second race covers quota/privacy/model/output checks.
  Abort every AWS operation and ignore late completions; no retries. Shared quota lives in the prerequisite.
- Provider errors are replaced without causes before existing controller server-error logging.

## Failure modes and deployment limits

Malformed IDs/body/tone fail before provider calls; inaccessible reviews return404 without inference.
Corrupt public context fails400. Provider errors map to safe statuses; hanging provider aborts504 even if
the underlying implementation ignores cancellation. Tests cover each path and absence of response writes.
Manual response draft/edit/publish/delete continues independently of AI configuration/outages.
The prerequisite deployment document records explicit regional approval, conservative English-only privacy,
probabilistic detectors, Classic grounding's conversational limitation, and required live fixture evaluation.
Keep `REVIEW_AI_ENABLED` unset until those gates pass; no resources were deployed and no live inference ran.
Hosts must review suggestions before choosing to save/publish through the existing manual endpoints.

## Not in scope

- Frontend controls, automatic saving/publication, translation and booking context: excluded by requirements.
- Deploying AWS/API Gateway resources or approving data residency/model quality: operational follow-up.
- Existing 8,380-line divergence on the original branch: preserved; two focused branches keep each PR below500 lines.
