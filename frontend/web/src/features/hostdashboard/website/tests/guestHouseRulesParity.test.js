import {
  fingerprintGuestHouseRules,
  listGuestHouseRules,
} from "../../../../../../../backend/functions/PropertyHandler/business/service/websiteGuestHouseRules";

const hasGuestHouseRules = (listing) => listGuestHouseRules(listing).length > 0;
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import {
  fingerprintRequestHouseRules,
  listRequestHouseRules,
} from "../rendering/templates/elite/eliteSitePropertyRequestDetails";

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

const STAY_TIMES = [
  undefined,
  null,
  {},
  { checkIn: {}, checkOut: {} },
  { checkIn: { from: "15:00" } },
  { checkIn: { from: " 15:00 " } },
  { checkIn: { from: "  " } },
  { checkIn: { from: 0 } },
  { checkIn: { from: "", till: "20:00" } },
  { checkOut: { till: "11:00" } },
  { checkOut: { from: "10:00" } },
  { checkOut: { from: "10:00", till: "11:00" } },
  { checkOut: { from: "10:00", till: "" } },
  { checkIn: { from: null }, checkOut: { till: null } },
  { checkIn: { from: "15:00" }, checkOut: { till: "11:00" } },
];

const formInputOf = ({ rules, checkIn }) => {
  const model = buildWebsiteTemplateModel({ propertyDetails: { property: {}, rules, checkIn } });
  const { checkInLabel, checkOutLabel } = model.stay;
  return { rules: model.policies.rules, checkInLabel, checkOutLabel };
};
const formShowsHouseRules = (listing) => listRequestHouseRules(formInputOf(listing)).length > 0;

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

const LISTINGS = [
  ...RULE_LISTS.map((rules) => ({ rules })),
  ...STAY_TIMES.flatMap((checkIn) =>
    [[], [{ rule: "SmokeDetector", value: true }], [{ rule: "PetsAllowed", value: false }]].map((rules) => ({
      rules,
      checkIn,
    }))
  ),
];

describe("the house rules the server asks the guest to accept", () => {
  it("are there exactly when the request form shows house rules, check-in and check-out times included", () => {
    const mismatches = LISTINGS.filter((listing) => hasGuestHouseRules(listing) !== formShowsHouseRules(listing));

    expect(mismatches).toEqual([]);
    expect(LISTINGS.filter((listing) => hasGuestHouseRules(listing)).length).toBeGreaterThan(50);
    expect(LISTINGS.filter((listing) => !hasGuestHouseRules(listing)).length).toBeGreaterThan(50);
  });

  it("have the same fingerprint on the server and in the request form", () => {
    const mismatches = LISTINGS.filter(
      (listing) =>
        fingerprintGuestHouseRules(listGuestHouseRules(listing)) !== fingerprintRequestHouseRules(formInputOf(listing))
    );

    expect(mismatches).toEqual([]);
  });

  it("get another fingerprint for every other list the request form shows", () => {
    const shownByFingerprint = new Map();
    const clashes = [];
    LISTINGS.forEach((listing) => {
      const input = formInputOf(listing);
      const shown = JSON.stringify(listRequestHouseRules(input));
      const fingerprint = fingerprintRequestHouseRules(input);
      if (shownByFingerprint.has(fingerprint) && shownByFingerprint.get(fingerprint) !== shown) {
        clashes.push([shown, shownByFingerprint.get(fingerprint)]);
      }
      shownByFingerprint.set(fingerprint, shown);
    });

    expect(clashes).toEqual([]);
    expect(new Set(shownByFingerprint.values()).size).toBeGreaterThan(30);
  });

  it("are there for a listing with only a check-in or a check-out time", () => {
    expect(hasGuestHouseRules({ rules: [], checkIn: { checkIn: { from: "15:00" } } })).toBe(true);
    expect(hasGuestHouseRules({ rules: [], checkIn: { checkOut: { till: "11:00" } } })).toBe(true);
  });

  it.each([undefined, null, {}, "PetsAllowed"])("are not there for rules given as %j", (rules) => {
    expect(hasGuestHouseRules({ rules })).toBe(false);
  });
});
