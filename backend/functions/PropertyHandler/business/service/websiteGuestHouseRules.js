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
  checkOutBy: cleanTime(checkIn?.checkOut?.till || checkIn?.checkOut?.from),
});

export const hasGuestHouseRules = ({ rules, checkIn } = {}) => {
  const { checkInFrom, checkOutBy } = readGuestStayTimes(checkIn);
  return (Array.isArray(rules) && rules.some(tellsTheGuest)) || Boolean(checkInFrom || checkOutBy);
};
