import {
  ADDRESS_CHANGED_HINT,
  LOAD_FAILED_NOTE,
  MISSING_POINT_NOTE,
  STORED_POINT_NOTE,
  buildCityMapUrl,
  buildStoredPointMapUrl,
  getHostMap,
  getStoredPoint,
  isSameAddress,
} from "./hostLocationMap";

const ADDRESS = {
  street: "Damstraat",
  houseNumber: "4711zwart",
  postalCode: "1012AB",
  city: "Amsterdam",
  country: "Netherlands",
};
const ADDRESS_WORDS = /Damstraat|4711|zwart|1012AB/;
const POINT = { latitude: 52.3740312, longitude: 4.8896901 };

describe("getStoredPoint", () => {
  test.each([
    [POINT],
    [{ latitude: -8.5069123, longitude: 115.2625987 }],
    [{ latitude: 0, longitude: 0 }],
    [{ latitude: 90, longitude: 180 }],
    [{ latitude: -90, longitude: -180 }],
  ])("accepts %j", (location) => {
    expect(getStoredPoint(location)).toEqual({ latitude: location.latitude, longitude: location.longitude });
  });

  test.each([
    ["null", null],
    ["undefined", undefined],
    ["null latitude", { latitude: null, longitude: 4.89 }],
    ["null longitude", { latitude: 52.37, longitude: null }],
    ["a half point", { latitude: 52.37 }],
    ["NaN", { latitude: Number.NaN, longitude: 4.89 }],
    ["Infinity", { latitude: 52.37, longitude: Infinity }],
    ["a numeric string latitude", { latitude: "52.37", longitude: 4.89 }],
    ["a numeric string longitude", { latitude: 52.37, longitude: "4.89" }],
    ["latitude above 90", { latitude: 90.01, longitude: 4.89 }],
    ["latitude below -90", { latitude: -90.01, longitude: 4.89 }],
    ["longitude above 180", { latitude: 52.37, longitude: 180.01 }],
    ["longitude below -180", { latitude: 52.37, longitude: -180.01 }],
  ])("rejects %s", (_label, location) => {
    expect(getStoredPoint(location)).toBeNull();
  });
});

describe("buildStoredPointMapUrl", () => {
  test("puts the stored point in q, which makes the map show a pin", () => {
    const params = new URL(buildStoredPointMapUrl(POINT)).searchParams;

    expect(params.get("q")).toBe("52.3740312,4.8896901");
    expect(params.get("output")).toBe("embed");
    expect(params.has("ll")).toBe(false);
  });

  test("keeps the sign of a point south or west of the origin", () => {
    const params = new URL(buildStoredPointMapUrl({ latitude: -8.5069123, longitude: -73.9857 })).searchParams;

    expect(params.get("q")).toBe("-8.5069123,-73.9857000");
  });

  // A very small number would print as 1e-7, which a map cannot read.
  test("never writes a coordinate in exponent form", () => {
    const params = new URL(buildStoredPointMapUrl({ latitude: 0.0000001, longitude: 1e-7 })).searchParams;

    expect(params.get("q")).toBe("0.0000001,0.0000001");
  });
});

describe("getHostMap", () => {
  test("shows the stored point with a pin, and says who sees it", () => {
    const map = getHostMap(POINT, ADDRESS);

    expect(map.kind).toBe("stored");
    expect(map.url).toBe(buildStoredPointMapUrl(POINT));
    expect(map.note).toBe(
      "The pin is the location stored for your property. Only you and your co-hosts see this exact point. Guests see an approximate area until their booking is confirmed."
    );
    expect(STORED_POINT_NOTE).toBe(map.note);
  });

  test("says the stored location could not be loaded, and still shows the city, when the read failed", () => {
    const map = getHostMap(null, ADDRESS, { loadFailed: true });

    expect(map.kind).toBe("city");
    expect(map.note).toBe("We couldn't load the stored location. Reload the page to see it.");
    expect(LOAD_FAILED_NOTE).toBe(map.note);
    expect(new URL(map.url).searchParams.get("q")).toBe("Amsterdam, Netherlands");
  });

  test("never builds the url from the address when there is a point", () => {
    expect(decodeURIComponent(getHostMap(POINT, ADDRESS).url)).not.toMatch(ADDRESS_WORDS);
  });

  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a half point", { latitude: 52.37, longitude: null }],
    ["out of range", { latitude: 95, longitude: 4.89 }],
    ["numeric strings", { latitude: "52.37", longitude: "4.89" }],
  ])("explains it and shows the city when the point is %s", (_label, point) => {
    const map = getHostMap(point, ADDRESS);

    expect(map.kind).toBe("city");
    expect(map.note).toBe("We couldn't place this address on the map yet. Save the address to try again.");
    expect(MISSING_POINT_NOTE).toBe(map.note);
    expect(new URL(map.url).searchParams.get("q")).toBe("Amsterdam, Netherlands");
  });

  test("never puts the street, house number or postal code in the city url", () => {
    expect(decodeURIComponent(getHostMap(null, ADDRESS).url)).not.toMatch(ADDRESS_WORDS);
    expect(decodeURIComponent(buildCityMapUrl(ADDRESS))).not.toMatch(ADDRESS_WORDS);
  });

  test("has no map at all without a point, a city and a country", () => {
    expect(getHostMap(null, { ...ADDRESS, city: "", country: "" })).toMatchObject({ kind: "city", url: null });
  });

  test("never says that guests only see an approximate area", () => {
    [getHostMap(POINT, ADDRESS), getHostMap(null, ADDRESS)].forEach((map) =>
      expect(map.note).not.toMatch(/only see the approximate/i)
    );
  });
});

describe("isSameAddress", () => {
  const SAVED = {
    street: "Damstraat",
    houseNumber: "1",
    postalCode: "1012AB",
    city: "Amsterdam",
    country: "Netherlands",
  };

  test("is true for the same address, also with other spacing", () => {
    expect(isSameAddress(SAVED, { ...SAVED })).toBe(true);
    expect(isSameAddress(SAVED, { ...SAVED, street: " Damstraat ", city: "Amsterdam " })).toBe(true);
  });

  test.each([
    ["street", { street: "Damrak" }],
    ["house number", { houseNumber: "2" }],
    ["postal code", { postalCode: "1012CD" }],
    ["city", { city: "Utrecht" }],
    ["country", { country: "Belgium" }],
  ])("is false when the %s changed", (_label, change) => {
    expect(isSameAddress(SAVED, { ...SAVED, ...change })).toBe(false);
  });

  test("is true when there is nothing to compare with", () => {
    expect(isSameAddress(SAVED, null)).toBe(true);
    expect(isSameAddress(null, SAVED)).toBe(true);
  });
});

describe("getHostMap hint", () => {
  test("tells the host that the pin shows the saved address when the address was changed", () => {
    const map = getHostMap(POINT, ADDRESS, { addressChanged: true });

    expect(map.hint).toBe(ADDRESS_CHANGED_HINT);
    expect(ADDRESS_CHANGED_HINT).toBe(
      "You changed the address. The pin still shows the saved address. Save your changes to update it."
    );
  });

  test("has no hint for an unchanged address", () => {
    expect(getHostMap(POINT, ADDRESS).hint).toBeNull();
    expect(getHostMap(POINT, ADDRESS, { addressChanged: false }).hint).toBeNull();
  });

  test("has no hint without a pin, because the note already says to save", () => {
    expect(getHostMap(null, ADDRESS, { addressChanged: true }).hint).toBeNull();
  });
});
