import { describe, expect, it } from "@jest/globals";
import fc from "fast-check";
import { toExactCoordinates } from "../../functions/PropertyHandler/util/exactCoordinates.js";

const NO_COORDINATES = { latitude: null, longitude: null };

describe("toExactCoordinates", () => {
  it("keeps every digit of the stored point", () => {
    expect(toExactCoordinates(-8.5069123, 115.2625987)).toEqual({ latitude: -8.5069123, longitude: 115.2625987 });
  });

  it("accepts the decimal strings the database returns", () => {
    expect(toExactCoordinates("-8.5069123", "115.2625987")).toEqual({ latitude: -8.5069123, longitude: 115.2625987 });
  });

  it.each([
    [90, 180],
    [-90, -180],
    [0, 0],
  ])("accepts the limit %s, %s", (latitude, longitude) => {
    expect(toExactCoordinates(latitude, longitude)).toEqual({ latitude, longitude });
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an empty string", ""],
    ["a blank string", "  "],
    ["NaN", Number.NaN],
    ["text", "abc"],
    ["Infinity", Infinity],
  ])("gives no coordinates when one value is %s", (_label, bad) => {
    expect(toExactCoordinates(bad, 4.89)).toEqual(NO_COORDINATES);
    expect(toExactCoordinates(52.37, bad)).toEqual(NO_COORDINATES);
  });

  it.each([
    ["latitude above 90", 90.01, 4.89],
    ["latitude below -90", -90.01, 4.89],
    ["longitude above 180", 52.37, 180.01],
    ["longitude below -180", 52.37, -180.01],
  ])("gives no coordinates for %s", (_label, latitude, longitude) => {
    expect(toExactCoordinates(latitude, longitude)).toEqual(NO_COORDINATES);
  });

  it("returns every valid point unchanged", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          expect(toExactCoordinates(lat, lng)).toEqual({ latitude: lat + 0, longitude: lng + 0 });
        }
      )
    );
  });
});
