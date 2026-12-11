export const CANCELLATION_POLICY_RULE_PREFIX = "CancellationPolicy:";

export const CANCELLATION_POLICY_NAMES = Object.freeze({
  flexible: "Flexible",
  moderate: "Moderate",
  limited: "Limited",
  firm: "Firm",
  "semi-strict": "Semi-strict",
  strict: "Strict",
  "super-strict": "Super-strict",
  "non-refundable": "Non-refundable",
});

export const CANCELLATION_POLICY_RULE_NAMES = Object.freeze(
  Object.values(CANCELLATION_POLICY_NAMES).map((name) => `${CANCELLATION_POLICY_RULE_PREFIX}${name}`)
);

export const toCancellationPolicyRuleName = (policyType) => {
  const policyId = String(policyType ?? "")
    .trim()
    .toLowerCase()
    .replaceAll(/\s+/g, "-")
    .replaceAll("_", "-");
  const name = Object.hasOwn(CANCELLATION_POLICY_NAMES, policyId) ? CANCELLATION_POLICY_NAMES[policyId] : null;
  return name ? `${CANCELLATION_POLICY_RULE_PREFIX}${name}` : null;
};

export const isCancellationPolicyRuleName = (ruleName) => CANCELLATION_POLICY_RULE_NAMES.includes(ruleName);
