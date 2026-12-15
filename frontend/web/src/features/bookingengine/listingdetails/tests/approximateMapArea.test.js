import {
  APPROXIMATE_AREA_DIAMETER_METERS,
  getApproximateCircleDiameterPixels,
  getGuestMap,
  hasValidCoordinates,
} from "../utils/approximateMapArea";

const METERS_PER_PIXEL_AT_ZOOM_ZERO = 156543.03392;
const ZOOM = 13;

const metersShown = (latitude) =>
  getApproximateCircleDiameterPixels(latitude) *
  ((METERS_PER_PIXEL_AT_ZOOM_ZERO * Math.cos((latitude * Math.PI) / 180)) / 2 ** ZOOM);

describe("hasValidCoordinates", () => {
  test.each([
    [{ latitude: 52.37, longitude: 4.89 }],
    [{ latitude: -8.51, longitude: 115.26 }],
    [{ latitude: 0, longitude: 0 }],
  ])("accepts %j", (location) => {
    expect(hasValidCoordinates(location)).toBe(true);
  });

  test.each([
    ["null location", null],
    ["undefined location", undefined],
    ["null latitude", { latitude: null, longitude: 4.89 }],
    ["null longitude", { latitude: 52.37, longitude: null }],
    ["missing longitude", { latitude: 52.37 }],
    ["NaN", { latitude: Number.NaN, longitude: 4.89 }],
    ["Infinity", { latitude: 52.37, longitude: Infinity }],
    ["numeric string latitude", { latitude: "52.37", longitude: 4.89 }],
    ["numeric string longitude", { latitude: 52.37, longitude: "4.89" }],
    ["invalid string", { latitude: "abc", longitude: "def" }],
    ["latitude above 90", { latitude: 90.5, longitude: 4.89 }],
    ["longitude below -180", { latitude: 52.37, longitude: -180.5 }],
  ])("rejects %s", (_label, location) => {
    expect(hasValidCoordinates(location)).toBe(false);
  });
});

describe("getGuestMap", () => {
  const address = {
    street: "Damstraat",
    houseNumber: "4711",
    houseNumberExtension: "zwart",
    postalCode: "1012AB",
    city: "Amsterdam",
    country: "Netherlands",
  };

  test("centres on the coordinates without a pin and sizes the circle", () => {
    const { url, circleDiameterPixels } = getGuestMap({ ...address, latitude: 52.37, longitude: 4.89 });
    const params = new URL(url).searchParams;
    expect(params.get("ll")).toBe("52.37,4.89");
    expect(params.has("q")).toBe(false);
    expect(params.get("output")).toBe("embed");
    expect(circleDiameterPixels).toBeGreaterThan(0);
  });

  test.each([
    ["positive", { latitude: 52.37403, longitude: 4.88969 }, "52.37,4.89"],
    ["negative", { latitude: -8.5069123, longitude: -73.9857 }, "-8.51,-73.99"],
    ["close to zero", { latitude: -0.001, longitude: 0.002 }, "0,0"],
  ])("rounds %s coordinates to two decimals in the url", (_label, coordinates, expected) => {
    const { url } = getGuestMap({ ...address, ...coordinates });
    expect(new URL(url).searchParams.get("ll")).toBe(expected);
  });

  test("falls back to the city and country when coordinates are not valid", () => {
    const { url, circleDiameterPixels } = getGuestMap({ ...address, latitude: null, longitude: null });
    const params = new URL(url).searchParams;
    expect(params.get("q")).toBe("Amsterdam, Netherlands");
    expect(params.get("z")).toBe("14");
    expect(params.has("ll")).toBe(false);
    expect(circleDiameterPixels).toBeNull();
  });

  test.each([
    ["with coordinates", { latitude: 52.37, longitude: 4.89 }],
    ["without coordinates", {}],
  ])("never puts the street, house number, extension or postal code in the url %s", (_label, coordinates) => {
    const { url } = getGuestMap({ ...address, ...coordinates });
    expect(decodeURIComponent(url)).not.toMatch(/Damstraat|4711|zwart|1012AB/);
  });
});

describe("getApproximateCircleDiameterPixels", () => {
  test.each([0, 30, 52.37, 60, -8.51, -45])("covers about the configured distance at latitude %s", (latitude) => {
    const metres = metersShown(latitude);
    expect(metres).toBeGreaterThan(APPROXIMATE_AREA_DIAMETER_METERS * 0.97);
    expect(metres).toBeLessThan(APPROXIMATE_AREA_DIAMETER_METERS * 1.03);
  });

  test.each([0, 30, 52.37, 60, -8.51, -45])("covers the whole rounded cell at latitude %s", (latitude) => {
    const METERS_PER_DEGREE = 111320;
    const halfCellDegrees = 0.005;
    const north = halfCellDegrees * METERS_PER_DEGREE;
    const east = north * Math.cos((latitude * Math.PI) / 180);
    expect(metersShown(latitude)).toBeGreaterThanOrEqual(2 * Math.hypot(north, east));
  });

  test("is larger in pixels further from the equator", () => {
    expect(getApproximateCircleDiameterPixels(60)).toBeGreaterThan(getApproximateCircleDiameterPixels(0));
  });

  test("stays within a size that fits the map near the poles", () => {
    expect(getApproximateCircleDiameterPixels(89)).toBeLessThanOrEqual(300);
  });
});
