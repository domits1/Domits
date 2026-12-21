import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
import { toApproximateCoordinates } from "../../functions/PropertyHandler/util/approximateCoordinates.js";
import { LocationMapping } from "../../functions/PropertyHandler/util/mapping/location.js";
import { EXACT_LOCATION_ROW } from "./support/publicLocation.js";

const decimalsOf = (value) => (String(value).split(".")[1] ?? "").length;

describe("toApproximateCoordinates", () => {
  it("rounds to two decimals", () => {
    expect(toApproximateCoordinates(52.37403, 4.88969)).toEqual({ latitude: 52.37, longitude: 4.89 });
  });

  it("rounds negative values to the nearest hundredth", () => {
    expect(toApproximateCoordinates(-8.5069, -73.9857)).toEqual({ latitude: -8.51, longitude: -73.99 });
  });

  it("accepts the decimal strings the database returns", () => {
    expect(toApproximateCoordinates("-8.5069123", "115.2625987")).toEqual({ latitude: -8.51, longitude: 115.26 });
  });

  it("never returns negative zero", () => {
    expect(Object.is(toApproximateCoordinates(-0.001, -0.002).latitude, 0)).toBe(true);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an empty string", ""],
    ["a blank string", "  "],
    ["NaN", Number.NaN],
    ["text", "abc"],
    ["Infinity", Infinity],
  ])("answers null coordinates for %s", (_label, bad) => {
    expect(toApproximateCoordinates(bad, 4.89)).toEqual({ latitude: null, longitude: null });
    expect(toApproximateCoordinates(52.37, bad)).toEqual({ latitude: null, longitude: null });
  });

  it.each([
    ["latitude above 90", 90.01, 4.89],
    ["latitude below -90", -90.01, 4.89],
    ["longitude above 180", 52.37, 180.01],
    ["longitude below -180", 52.37, -180.01],
    ["both out of range", 200, 400],
    // These round to exactly 90 and 180. They give null only while the range is checked before the rounding.
    ["latitude that rounds to 90", 90.001, 4.89],
    ["latitude that rounds to -90", -90.001, 4.89],
    ["longitude that rounds to 180", 52.37, 180.001],
    ["longitude that rounds to -180", 52.37, -180.001],
  ])("answers null coordinates for %s", (_label, latitude, longitude) => {
    expect(toApproximateCoordinates(latitude, longitude)).toEqual({ latitude: null, longitude: null });
  });

  it.each([
    [90, 180],
    [-90, -180],
  ])("still accepts the limits %s and %s", (latitude, longitude) => {
    expect(toApproximateCoordinates(latitude, longitude)).toEqual({ latitude, longitude });
  });

  it("answers null coordinates for any point outside the valid range", () => {
    const outsideLatitude = fc.oneof(fc.double({ min: 90.01, max: 1e6, noNaN: true }), fc.double({ min: -1e6, max: -90.01, noNaN: true }));
    const outsideLongitude = fc.oneof(fc.double({ min: 180.01, max: 1e6, noNaN: true }), fc.double({ min: -1e6, max: -180.01, noNaN: true }));
    fc.assert(
      fc.property(outsideLatitude, fc.double({ min: -180, max: 180, noNaN: true }), outsideLongitude, fc.double({ min: -90, max: 90, noNaN: true }), (badLat, lng, badLng, lat) => {
        expect(toApproximateCoordinates(badLat, lng)).toEqual({ latitude: null, longitude: null });
        expect(toApproximateCoordinates(lat, badLng)).toEqual({ latitude: null, longitude: null });
      })
    );
  });

  it("never returns more than two decimals and stays within 0.005 degrees of the input", () => {
    fc.assert(
      fc.property(fc.double({ min: -90, max: 90, noNaN: true }), fc.double({ min: -180, max: 180, noNaN: true }), (lat, lng) => {
        const result = toApproximateCoordinates(lat, lng);
        expect(decimalsOf(result.latitude)).toBeLessThanOrEqual(2);
        expect(decimalsOf(result.longitude)).toBeLessThanOrEqual(2);
        expect(Math.abs(result.latitude - lat)).toBeLessThanOrEqual(0.005 + 1e-9);
        expect(Math.abs(result.longitude - lng)).toBeLessThanOrEqual(0.005 + 1e-9);
      })
    );
  });
});

describe("LocationMapping coordinates", () => {
  it("gives guests the point rounded to at most two decimals", () => {
    const location = LocationMapping.mapDatabaseEntryToLocation(EXACT_LOCATION_ROW);
    expect(location).toEqual({
      property_id: "property-1",
      country: "Indonesia",
      city: "Ubud",
      latitude: -8.51,
      longitude: 115.26,
    });
    const serialized = JSON.stringify(location);
    expect(serialized).not.toContain("8.5069");
    expect(serialized).not.toContain("115.2625");
  });

  it("keeps null coordinates null so the city can be used instead", () => {
    const location = LocationMapping.mapDatabaseEntryToLocation({ ...EXACT_LOCATION_ROW, latitude: null, longitude: null });
    expect(location).toMatchObject({ latitude: null, longitude: null });
  });

  it("gives no coordinates for a stored point outside the valid range", () => {
    const location = LocationMapping.mapDatabaseEntryToLocation({ ...EXACT_LOCATION_ROW, latitude: "95.5", longitude: "115.2625987" });
    expect(location).toMatchObject({ latitude: null, longitude: null });
  });

  it("does not put coordinates in the full address", () => {
    const location = LocationMapping.mapDatabaseEntryToFullLocation(EXACT_LOCATION_ROW);
    expect(location).not.toHaveProperty("latitude");
    expect(location).not.toHaveProperty("longitude");
    expect(JSON.stringify(location)).not.toMatch(/8\.50|115\.26/);
  });
});
