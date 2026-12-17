import { describe, expect, it } from "@jest/globals";
import {
  MAX_SITE_PROPERTIES,
  findMainSitePropertySlug,
  listNewSitePropertyIds,
  listOtherSitePropertyIds,
  normalizeSiteProperties,
  withNormalizedSiteProperties,
} from "../../functions/PropertyHandler/business/service/websiteSiteProperties.js";

const MAIN = "property-main";
const entry = (propertyId, slug) => ({ propertyId, slug });

describe("the property list of a website", () => {
  it("keeps the order and cleans ids and slugs", () => {
    expect(
      normalizeSiteProperties([entry(` ${MAIN} `, " Villa-Main "), entry("property-2", "beach-house")], MAIN)
    ).toEqual([entry(MAIN, "villa-main"), entry("property-2", "beach-house")]);
  });

  it("accepts an empty list, which keeps the website at one property", () => {
    expect(normalizeSiteProperties([], MAIN)).toEqual([]);
  });

  it.each([
    ["not an array", { 0: entry(MAIN, "main") }, "must be an array"],
    ["an entry that is not an object", [entry(MAIN, "main"), "property-2"], "entry 1 must be a plain object"],
    ["an entry without a property id", [entry(MAIN, "main"), entry(" ", "two")], "entry 1 needs a propertyId"],
    ["a slug with a space", [entry(MAIN, "villa main")], "entry 0 needs a slug"],
    ["a slug with a slash", [entry(MAIN, "villa/main")], "entry 0 needs a slug"],
    ["a slug with two hyphens in a row", [entry(MAIN, "villa--main")], "entry 0 needs a slug"],
    ["an empty slug", [entry(MAIN, "")], "entry 0 needs a slug"],
    ["a slug that is too long", [entry(MAIN, "a".repeat(61))], "entry 0 needs a slug"],
    ["a property listed twice", [entry(MAIN, "main"), entry(MAIN, "other")], "must not list a property or a slug twice"],
    ["a slug used twice", [entry(MAIN, "main"), entry("property-2", "main")], "must not list a property or a slug twice"],
    ["a list without the main property", [entry("property-2", "two")], "must list the main property"],
  ])("refuses %s", (_label, value, message) => {
    expect(() => normalizeSiteProperties(value, MAIN)).toThrow(new RegExp(`^siteProperties ${message}`));
  });

  it("holds up to 100 properties, the main one included", () => {
    expect(MAX_SITE_PROPERTIES).toBe(100);
  });

  it(`refuses more than ${MAX_SITE_PROPERTIES} properties, the main one included`, () => {
    const full = Array.from({ length: MAX_SITE_PROPERTIES }, (_, index) =>
      entry(index === 0 ? MAIN : `property-${index}`, `p${index}`)
    );

    expect(normalizeSiteProperties(full, MAIN)).toHaveLength(MAX_SITE_PROPERTIES);
    expect(() => normalizeSiteProperties([...full, entry("property-extra", "extra")], MAIN)).toThrow(
      new RegExp(`^siteProperties can hold at most ${MAX_SITE_PROPERTIES} properties`)
    );
  });

  it("accepts a slug of exactly the maximum length", () => {
    expect(normalizeSiteProperties([entry(MAIN, "a".repeat(60))], MAIN)).toEqual([entry(MAIN, "a".repeat(60))]);
  });
});

describe("overrides that may carry a property list", () => {
  it("returns overrides without a list as they are", () => {
    const overrides = { heroTitle: "Villa" };

    expect(withNormalizedSiteProperties(overrides, MAIN)).toBe(overrides);
    expect(withNormalizedSiteProperties(undefined, MAIN)).toBeUndefined();
    expect(listOtherSitePropertyIds(overrides, MAIN)).toEqual([]);
    expect(listOtherSitePropertyIds(null, MAIN)).toEqual([]);
  });

  it("cleans the list and keeps every other override", () => {
    const overrides = { heroTitle: "Villa", siteProperties: [entry(MAIN, " MAIN ")] };

    expect(withNormalizedSiteProperties(overrides, MAIN)).toEqual({
      heroTitle: "Villa",
      siteProperties: [entry(MAIN, "main")],
    });
    expect(overrides.siteProperties[0].slug).toBe(" MAIN ");
  });

  it("lists every property except the main one", () => {
    const overrides = { siteProperties: [entry("property-2", "two"), entry(MAIN, "main"), entry("property-3", "three")] };

    expect(listOtherSitePropertyIds(overrides, MAIN)).toEqual(["property-2", "property-3"]);
  });

  it("refuses an invalid list instead of skipping it", () => {
    expect(() => listOtherSitePropertyIds({ siteProperties: "property-2" }, MAIN)).toThrow(TypeError);
    expect(() => withNormalizedSiteProperties({ siteProperties: [entry("property-2", "two")] }, MAIN)).toThrow(
      /must list the main property/
    );
  });
});

describe("the slug the host gave the main property", () => {
  it("reads it cleaned from the stored list", () => {
    const overrides = { siteProperties: [entry("property-2", "two"), entry(` ${MAIN} `, " Villa-Main ")] };

    expect(findMainSitePropertySlug(overrides, MAIN)).toBe("villa-main");
  });

  it.each([
    ["no list", {}],
    ["a list without the main property", { siteProperties: [entry("property-2", "two")] }],
    ["a slug that is not a path segment", { siteProperties: [entry(MAIN, "../main")] }],
    ["a list that is not an array", { siteProperties: "villa-main" }],
    ["entries that are not objects", { siteProperties: [null, "villa-main"] }],
    ["no overrides", null],
  ])("finds none, without throwing, for %s", (_label, overrides) => {
    expect(findMainSitePropertySlug(overrides, MAIN)).toBe("");
  });
});

describe("the properties a save has not stored yet", () => {
  const overrides = { siteProperties: [entry(MAIN, "main"), entry("property-2", "two"), entry("property-3", "three")] };

  it("leaves out the main property and every property either stored list holds", () => {
    const stored = [
      { siteProperties: [entry(" property-2 ", "old-slug")] },
      { siteProperties: [entry("property-3", "three")] },
    ];

    expect(listNewSitePropertyIds(overrides, MAIN, stored)).toEqual([]);
    expect(listNewSitePropertyIds(overrides, MAIN, [stored[1]])).toEqual(["property-2"]);
    expect(listNewSitePropertyIds(overrides, MAIN, [])).toEqual(["property-2", "property-3"]);
  });

  it.each([
    ["no stored draft", [undefined, undefined]],
    ["a stored list that is not an array", [{ siteProperties: "property-2" }, null]],
    [
      "stored entries that are not objects or have no id",
      [{ siteProperties: [null, "property-2", { slug: "two" }] }, {}],
    ],
  ])("trusts nothing from %s and never throws on it", (_label, stored) => {
    expect(listNewSitePropertyIds(overrides, MAIN, stored)).toEqual(["property-2", "property-3"]);
  });

  it("still refuses an invalid new list", () => {
    expect(() => listNewSitePropertyIds({ siteProperties: [entry("property-2", "two")] }, MAIN, [overrides])).toThrow(
      /must list the main property/
    );
  });
});
