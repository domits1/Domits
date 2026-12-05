# Translation guardrail prerequisite

Four-pass review: existing generation guardrail contains QA grounding and denied commitments.
[P1] (confidence8/10) translation cannot omit content qualifiers to bypass those policies;
existing promises must be faithfully translated rather than rejected as new generation.
Fix: separately versioned translation guardrail using the same Bedrock service, credentials and model.
IAM explicitly allows both pinned ARN:version pairs. Translation guardrail has privacy and prompt-attack
checks, no QA grounding or commitment denial. Model meaning fidelity remains probabilistic and requires
English/Spanish fixtures and adversarial evaluation before REVIEW_TRANSLATION_ENABLED=true.
Set REVIEW_TRANSLATION_GUARDRAIL_ID/REVIEW_TRANSLATION_GUARDRAIL_VERSION from the new outputs.
No deployment performed. Existing generation policy unchanged. No new dependencies or providers.
Validation: template contract test verifies both pinned versions and absence of conflicting policies.
Final validation: all32 ReviewSystem suites/753 tests passed; modified JavaScript lint and diff checks passed.
Not in scope: endpoint, frontend, region/model approval and deployment (separate feature/operations).
