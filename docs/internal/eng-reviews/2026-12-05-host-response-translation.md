# Host response translation backend

Target: complete backend feature diff after translation-guardrail prerequisite, based on `3bbc228c9`.
Engineering review: architecture, code quality, tests and performance passes plus independent second opinion.
Result: all verified findings fixed, no remaining source blockers. All32 ReviewSystem suites/753 tests passed;
lint for all modified JavaScript, syntax and diff checks passed. Live quality evaluation remains pending.
Existing: HostReviewService identity validation, repository hostResponseQuery eligibility/manager ACL,
Bedrock model and IAM credentials, Comprehend detection/PII, DynamoDB atomic quota and safe exceptions.
Reused initialization/quota in `ResponseSuggestionProvider.prepare`; ordinary generation tests retained.
No additional provider, package, secret, frontend control, response write or notification.
Research ref `research/host-response-ai-translation` absent from origin (fetch verified).

## Contract and flow

POST `/reviews/{id}/response/translation` using existing Cognito authorizer; body
`{"text":"Thank you for staying with us!","targetLanguage":"es"}`.
Success: `{"translatedText":"¡Gracias por alojarse con nosotros!","sourceLanguage":"en","targetLanguage":"es"}`.
IDs in path only, no query/extra fields. One500-character plain-text draft, automatic source detection,
standardized supported codes `en`/`es` only. Uncertain/mixed or unsupported source language fails closed.
Existing published response is never read for automatic translation; only explicitly submitted text is processed.
Host identity ▶ eligible review query ▶ shared quota ▶ source detection/privacy ▶ name placeholders
▶ guarded Bedrock translation ▶ name restoration/language/privacy/format validation ▶ no-store suggestion.
Names are restored literally; other detected PII is blocked. No review/property/booking identifiers or actor
quota keys enter model inference. Privacy services necessarily receive submitted text to screen it.
Whitespace line boundaries and blank paragraph positions are validated; no trim of original draft.

## Findings and decisions

- [P1] (confidence10/10) provider `replace(token, name)` interprets replacement metacharacters.
  Fixed with callback replacement; regression includes `$&` and Unicode offsets before a name.
- [P2] (confidence10/10) newline count alone allowed shifted blank paragraphs. Validate blank-line positions;
  regression preserves line count while changing paragraph boundaries and is rejected.
- [P1] (confidence8/10) generation guardrail's grounding and denied commitments conflict with translation.
  Separate prerequisite config/version permits faithful source text; no assumption that absent tags disable policies.
- Model fidelity/property terminology and prompt-injection defenses are probabilistic; mocked tests cannot
  establish semantic quality. Require bilingual and adversarial fixtures before activation; host approval remains mandatory.

## Deployment and failure modes

Deploy the separate guardrail prerequisite and add API Gateway POST resource/Cognito/Lambda integration.
Set its translation ID/version outputs and `REVIEW_TRANSLATION_ENABLED=true` only after review;
existing REVIEW_AI_ENABLED, explicit approved EU region/model, quota and data-residency gates also apply.
Ten total attempts per host per UTC hour are shared with generation, including failures/same-language checks.
400 invalid input/PII/language,401 authentication,404 absent/ineligible/foreign review,429 quota/throttling,
502 provider/invalid output,503 configuration,504 timeout. Provider work aborts after10seconds;
late completion ignored, generic error without SDK cause reaches existing controller logs. No text logging.
Tests mock all external calls and cover success, language detection, names, privacy, authorization, length,
format, error/timeout/cancellation, no writes, and manual/generation regressions.
No deployment or real translation performed. No live language/meaning claims established by mocks.

## Not in scope

- Dutch/German/other languages require broader reviewed privacy/guardrail support; no silent detector bypass.
- Translating frontend controls, saving, overwriting drafts, publishing, model configuration changes.
- New infrastructure provider: only a policy/version dependency for the existing AWS integration is supplied.

Sources: [PII languages](https://docs.aws.amazon.com/comprehend/latest/dg/how-pii.html),
[guardrail grounding](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html).
