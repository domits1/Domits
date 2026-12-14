import { describe, expect, it } from "@jest/globals";
import {
  fingerprintGuestHouseRules,
  listGuestHouseRules,
} from "../../functions/PropertyHandler/business/service/websiteGuestHouseRules.js";

const SHARED_WITH_THE_PAGE = [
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

describe("the fingerprint of the house rules the server signs", () => {
  it.each(SHARED_WITH_THE_PAGE)("is the one the request page sends for %s", (_, rules, checkIn, fingerprint) => {
    expect(fingerprintGuestHouseRules(listGuestHouseRules({ rules, checkIn }))).toBe(fingerprint);
  });
});
