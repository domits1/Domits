import { hasGuestHouseRules } from "../../../../../../../backend/functions/PropertyHandler/business/service/websiteGuestHouseRules";
import { readGuestHouseRules } from "../rendering/templates/elite/eliteGuestHouseRules";

const NAMES = [
  "ChildrenAllowed",
  "SuitableForChildren",
  "SuitableForInfants",
  "InfantsAllowed",
  "PetsAllowed",
  " PetsAllowed ",
  "petsallowed",
  "SmokingAllowed",
  "EventsAllowed",
  "PartiesAllowed",
  "Parties/EventsAllowed",
  "QuietHours",
  "MaxGuests",
  "CookingAllowed",
  "cookingAllowed",
  "ParkingAvailable",
  "SmokeDetector",
  "CancellationPolicy:Strict",
  "LateCheckinEnabled",
  "",
  42,
  undefined,
];
const VALUES = [true, false, "true", "false", " FALSE ", "TRUE", "yes", "", " ", 0, 4, NaN, null, undefined, {}, []];

const pageShowsHouseRules = (rules) =>
  Array.isArray(rules) && rules.some((rule) => readGuestHouseRules(rule).some(({ text }) => Boolean(text)));

const RULE_LISTS = [
  ...NAMES.flatMap((name) => VALUES.map((value) => [{ rule: name, value }])),
  [],
  [null],
  [
    { rule: "SmokeDetector", value: true },
    { rule: "PetsAllowed", value: "false" },
  ],
  [
    { rule: "PetsAllowed", value: true },
    { rule: "QuietHours", value: false },
  ],
];

describe("the house rules the server asks the guest to accept", () => {
  it("are there exactly when the property page and the request form show house rules", () => {
    const mismatches = RULE_LISTS.filter((rules) => hasGuestHouseRules(rules) !== pageShowsHouseRules(rules));

    expect(mismatches).toEqual([]);
    expect(RULE_LISTS.filter((rules) => hasGuestHouseRules(rules)).length).toBeGreaterThan(50);
    expect(RULE_LISTS.filter((rules) => !hasGuestHouseRules(rules)).length).toBeGreaterThan(50);
  });

  it.each([undefined, null, {}, "PetsAllowed"])("are not there for rules given as %j", (rules) => {
    expect(hasGuestHouseRules(rules)).toBe(false);
  });
});
