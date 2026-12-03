# Host response AI provider dependency

Pull request: not opened. Issue: AI-assisted host response generation (no issue ID supplied).
Review target: complete dependency diff against `origin/acceptance` (`eea59dc97`).
Result: four-pass review executed; independent review fixes applied; live validation pending.
Validation: provider tests, targeted ESLint, syntax checks, template parse and diff checks passed.

## Architecture and reuse

Component flow: authorized caller ▶ atomic DynamoDB quota ▶ Comprehend language/PII checks
▶ guarded Bedrock Converse ▶ output structure/PII validation ▶ suggestion text. No review writes.
Uses existing AWS SDK/IAM credential chain; no API keys or new secret store.
No suitable AI integration or `research/host-response-ai-translation` ref exists in origin.
User explicitly authorized adding the dependency. Keep this prerequisite PR separate from the endpoint PR.

## Findings and decisions

- [P1] (confidence: 10/10) `template.yaml:68`: `bedrock:GuardrailIdentifier` used an
  unversioned ARN, denying numeric-version inference. Fixed to `${Guardrail.GuardrailArn}:${Version.Version}`;
  static template regression test verifies the version/output pairing.
- [P2] (confidence: 10/10) `responseSuggestionProvider.js:66`: catch-all output-screen
  errors became502, hiding abort504/throttling429. Preserve SDK errors for outer sanitization;
  only privacy/language rejections become502. Added both regression paths.
- Provider errors must not reach controller logging with content/credentials: replaced by generic errors without causes.
- Privacy detection is probabilistic; reject all detected PII and uncertain/non-English language results.
- Prompt rules alone cannot enforce grounding: versioned guardrail adds prompt-attack, PII,
  contextual grounding/relevance and denied-commitment policies. No claim of perfect semantic enforcement.
- Shared quota is an atomic conditional update, 10 attempts per actor per UTC hour, including failed attempts.
  Actor keys are hashed; TTL is cleanup only. Hour boundaries permit two adjacent bursts; no in-memory fallback.
- AWS documents explicit PII enum values (no `ALL`): configured supported entity types;
  Comprehend independently blocks every returned PII entity before model invocation and after inference.
- [P2] (confidence: 9/10) `template.yaml:40-41`: default Classic grounding is designed for
  grounded QA/summarization, not conversational replies, so legitimate gratitude may be blocked.
  Accepted only behind disabled-by-default activation: live reply fixtures/threshold approval are
  mandatory before enabling. Standard grounding requires cross-region processing, deliberately deferred.
- [P1] (confidence: 9/10) `responseSuggestionProvider.js:39`: inherited Stockholm region has
  no Comprehend endpoint. Fixed: require explicit `REVIEW_AI_REGION` from supported EU regions
  (eu-west-1, eu-west-2, eu-central-1), used for all three clients. Missing/Stockholm config fails503.
  Processing public text outside the Lambda region requires owner/data-residency approval before activation.

## Deployment and failure modes

Deploy `backend/infrastructure/review-response-ai/template.yaml` separately using the existing
ReviewSystem role and an approved in-region foundation-model ARN with Converse/guardrail support.
Deploy the stack in the explicitly approved `REVIEW_AI_REGION`, which must support the chosen model,
Comprehend and the guardrail policies. "In-region" means this AI stack region, not Lambda's Stockholm region.
Set `REVIEW_AI_MODEL_ID` to that model ID/ARN, `REVIEW_AI_QUOTA_TABLE` to QuotaTable,
`REVIEW_AI_GUARDRAIL_ID` to GuardrailArn, `REVIEW_AI_GUARDRAIL_VERSION` to GuardrailVersion.
Leave `REVIEW_AI_ENABLED` unset until region/model access, data-processing approval, input/output
privacy, prompt-injection/commitment fixtures, grounding thresholds, costs and the 10-second budget
are evaluated in an isolated environment. Then explicitly set it to `true`; unset it for rollback.
No deployment, real inference, model invocation logging configuration, or guest data transmission performed here.
Disable Bedrock invocation payload logging in the target account; SDK/application code logs no content.
Changes to Guardrail require a new version resource/description before updating the configured numeric version.

Mocked tests cover missing configuration503, PII/language400, quota/throttling429, cancellation504,
provider/blocked/invalid/sensitive output502, payload minimization and error sanitization.
The endpoint dependency supplies an overall timeout; each AWS call receives its abort signal; retries are disabled.
Every failure has a visible generic error; manual host responses do not depend on these resources.

## Not in scope

- Endpoint/authentication: separate feature PR; this adapter must only be called after host authorization.
- Frontend, response persistence/publication, non-English support: excluded from this backend dependency.
- Live resource validation and model safety evaluation: deployment prerequisites, not established by mocks.

References: [Converse guardrails](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-use-converse-api.html),
[grounding qualifiers](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html),
[Comprehend PII](https://docs.aws.amazon.com/comprehend/latest/APIReference/API_DetectPiiEntities.html).
Supported endpoint reference: [Comprehend regions](https://docs.aws.amazon.com/general/latest/gr/comprehend.html).
