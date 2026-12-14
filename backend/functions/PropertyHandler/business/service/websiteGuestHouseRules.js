const PERMISSION_RULE_NAMES = new Set([
  "ChildrenAllowed",
  "SuitableForChildren",
  "SuitableForInfants",
  "InfantsAllowed",
  "PetsAllowed",
  "SmokingAllowed",
  "EventsAllowed",
  "PartiesAllowed",
  "Parties/EventsAllowed",
  "CookingAllowed",
  "cookingAllowed",
]);
const OTHER_GUEST_RULE_NAMES = new Set(["QuietHours", "MaxGuests"]);
const FLAG_BY_TEXT = new Map([
  ["true", true],
  ["false", false],
]);

const readFlag = (value) => (typeof value === "string" ? FLAG_BY_TEXT.get(value.trim().toLowerCase()) : value);

const tellsTheGuest = (rule) => {
  const name = typeof rule?.rule === "string" ? rule.rule.trim() : rule?.rule;
  const isPermission = PERMISSION_RULE_NAMES.has(name);
  const value = rule?.value;
  if ((!isPermission && !OTHER_GUEST_RULE_NAMES.has(name)) || value === null || value === undefined) {
    return false;
  }
  const flag = readFlag(value);
  if (typeof flag === "boolean") {
    return isPermission ? !flag : flag;
  }
  return (typeof value === "number" || typeof value === "string") && String(value).trim() !== "";
};

const cleanTime = (value) =>
  String(value || "")
    .replaceAll(/\s+/g, " ")
    .trim();

export const readGuestStayTimes = (checkIn) => ({
  checkInFrom: cleanTime(checkIn?.checkIn?.from),
  checkOutBy: cleanTime(checkIn?.checkOut?.from) || cleanTime(checkIn?.checkOut?.till),
});

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const toRuleEntry = (rule) => {
  const flag = readFlag(rule.value);
  const value = typeof flag === "boolean" ? String(flag) : String(rule.value).trim();
  return `${String(rule.rule).trim()}=${value}`;
};

export const listGuestHouseRules = ({ rules, checkIn } = {}) => {
  const ruleEntries = Array.isArray(rules) ? rules.filter(tellsTheGuest).map(toRuleEntry) : [];
  const { checkInFrom, checkOutBy } = readGuestStayTimes(checkIn);
  return [
    ...new Set(ruleEntries),
    ...(checkInFrom ? [`checkIn=${checkInFrom}`] : []),
    ...(checkOutBy ? [`checkOut=${checkOutBy}`] : []),
  ];
};

export const fingerprintGuestHouseRules = (guestHouseRules) => {
  const text = JSON.stringify(guestHouseRules);
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};
