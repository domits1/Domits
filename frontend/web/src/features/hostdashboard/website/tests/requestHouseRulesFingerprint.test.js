import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import {
  fingerprintRequestHouseRules,
  listRequestHouseRules,
} from "../rendering/templates/elite/eliteSitePropertyRequestDetails";

const SHARED_WITH_THE_SERVER = [
  ["no house rules", [], undefined, "741638a5"],
  ["a ban", [{ rule: "PetsAllowed", value: false }], undefined, "8eff9f01"],
  [
    "rules and times written loosely",
    [
      { rule: " PetsAllowed ", value: "FALSE" },
      { rule: "SmokeDetector", value: true },
    ],
    { checkIn: { from: "15:00", till: "20:00" }, checkOut: { from: "", till: " 11:00 " } },
    "1d27328a",
  ],
  ["only times", [], { checkIn: { from: "15:00" }, checkOut: { till: "11:00" } }, "bb80e6f6"],
  ["both check-out times, the shown from first", [], { checkOut: { from: "10:00", till: "11:00" } }, "446aa321"],
  ["events banned", [{ rule: "EventsAllowed", value: false }], undefined, "1a655600"],
  ["parties banned", [{ rule: "PartiesAllowed", value: false }], undefined, "250bb0db"],
  [
    "quiet hours, a guest limit and a check-out from",
    [
      { rule: "QuietHours", value: "22:00" },
      { rule: "MaxGuests", value: 4 },
    ],
    { checkOut: { from: "10:00" } },
    "454726bf",
  ],
  [
    "two spellings of one rule",
    [
      { rule: "CookingAllowed", value: "false" },
      { rule: "cookingAllowed", value: false },
    ],
    undefined,
    "0753e33d",
  ],
  [
    "only what the guest may do and a blank time",
    [{ rule: "PetsAllowed", value: true }],
    { checkIn: { from: "  " } },
    "741638a5",
  ],
];

const NAMES = [
  "PetsAllowed",
  "SmokingAllowed",
  "EventsAllowed",
  "PartiesAllowed",
  "CookingAllowed",
  "QuietHours",
  "MaxGuests",
  "SmokeDetector",
];
const VALUES = [true, false, "true", " FALSE ", "", 0, 4, "22:00", null];
const TIMES = [
  undefined,
  { checkIn: { from: "15:00" } },
  { checkOut: { till: "11:00" } },
  { checkOut: { from: "10:00" } },
  { checkOut: { from: "10:00", till: "11:00" } },
  { checkOut: { from: "09:00", till: "11:00" } },
];

const formInputOf = ({ rules, checkIn }) => {
  const model = buildWebsiteTemplateModel({ propertyDetails: { property: {}, rules, checkIn } });
  const { checkInLabel, checkOutByLabel, checkInTime, checkOutTime } = model.stay;
  return { rules: model.policies.rules, checkInLabel, checkOutByLabel, checkInTime, checkOutTime };
};

describe("the fingerprint of the house rules the request page sends", () => {
  it.each(SHARED_WITH_THE_SERVER)("is the one the server signs for %s", (_, rules, checkIn, fingerprint) => {
    expect(fingerprintRequestHouseRules(formInputOf({ rules, checkIn }))).toBe(fingerprint);
  });

  it("differs for every other shown list, also when a listing stores both check-out times", () => {
    const listings = NAMES.flatMap((name) =>
      VALUES.flatMap((value) => TIMES.map((checkIn) => ({ rules: [{ rule: name, value }], checkIn })))
    );
    const shownByFingerprint = new Map();
    const clashes = [];
    listings.forEach((listing) => {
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
});
