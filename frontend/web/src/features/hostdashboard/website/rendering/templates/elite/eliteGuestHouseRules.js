import { parseHouseRules, parsePropertyRules } from "../../../../../../utils/policyDisplayUtils";

const PERMISSION_SUFFIX = " allowed";
const FLAG_BY_TEXT = new Map([
  ["true", true],
  ["false", false],
]);
const RESTRICTION_BY_PERMISSION = new Map([
  ["Children allowed", "Not suitable for children"],
  ["Infants allowed", "Not suitable for infants"],
  ["Parties / Events allowed", "No parties or events"],
]);

export const readHouseRuleFlag = (value) =>
  typeof value === "string" ? FLAG_BY_TEXT.get(value.trim().toLowerCase()) : value;

const isPermission = ({ label }) => label.endsWith(PERMISSION_SUFFIX);

const toGuestHouseRule = (houseRule) => {
  const { label, value } = houseRule;
  const flag = readHouseRuleFlag(value);
  if (flag === false && isPermission(houseRule)) {
    return RESTRICTION_BY_PERMISSION.get(label) || `No ${label.slice(0, -PERMISSION_SUFFIX.length).toLowerCase()}`;
  }
  if (typeof flag === "boolean") {
    return flag && !isPermission(houseRule) ? label : "";
  }
  const text = typeof value === "number" || typeof value === "string" ? String(value).trim() : "";
  return text ? `${label}: ${text}` : "";
};

const withTrimmedName = (rule) => ({ ...rule, rule: typeof rule?.rule === "string" ? rule.rule.trim() : rule?.rule });

export const readGuestHouseRules = (rule) => {
  const namedRule = withTrimmedName(rule);
  return [...parseHouseRules([namedRule], {}), ...parsePropertyRules([namedRule], {}).filter(isPermission)].map(
    (houseRule) => ({
      label: houseRule.label,
      flag: readHouseRuleFlag(houseRule.value),
      text: toGuestHouseRule(houseRule),
    })
  );
};
