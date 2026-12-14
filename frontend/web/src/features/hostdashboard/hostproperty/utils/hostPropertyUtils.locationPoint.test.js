import { extractFetchedPropertyData, getLocationPayload } from "./hostPropertyUtils";

const LOCATION = {
  street: "Jalan Raya Sayan",
  houseNumber: 17,
  houseNumberExtension: "B",
  postalCode: "80571",
  city: "Ubud",
  country: "Indonesia",
};

const extractWith = (coordinates) => extractFetchedPropertyData({ location: { ...LOCATION, ...coordinates } }, []);

describe("the stored point in the editor data", () => {
  it("is kept separate from the address, with every digit", () => {
    const { locationPoint, address } = extractWith({ latitude: -8.5069123, longitude: 115.2625987 });

    expect(locationPoint).toEqual({ latitude: -8.5069123, longitude: 115.2625987 });
    expect(address).not.toHaveProperty("latitude");
    expect(address).not.toHaveProperty("longitude");
  });

  it.each([
    ["not stored", { latitude: null, longitude: null }],
    ["missing", {}],
    ["half stored", { latitude: -8.5, longitude: null }],
    ["sent as strings", { latitude: "-8.5069123", longitude: "115.2625987" }],
    ["outside the globe", { latitude: 95, longitude: 115.26 }],
  ])("is null when the point is %s", (_label, coordinates) => {
    expect(extractWith(coordinates).locationPoint).toBeNull();
  });

  // The point is only shown. It must never travel back to the backend with a save.
  it("is never part of the location that is sent when saving", () => {
    const { address } = extractWith({ latitude: -8.5069123, longitude: 115.2625987 });

    const payload = getLocationPayload({ ...address, latitude: -8.5069123, longitude: 115.2625987 });

    expect(Object.keys(payload).sort()).toEqual(
      ["city", "country", "houseNumber", "houseNumberExtension", "postalCode", "street"].sort()
    );
  });
});
