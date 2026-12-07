import { PropertyModel } from "../stores/models/propertyModel";

const baseParams = {
  title: "Beach house",
  subtitle: "Close to the sea",
  description: "Two bedrooms",
  guestCapacity: 4,
  registrationNumber: "",
  status: "",
  propertyType: "House",
  createdAt: 1,
  updatedAt: 1,
};

describe("PropertyModel booking type", () => {
  it.each(["inquiry", "direct"])("keeps the booking type %s it is given", (bookingType) => {
    const model = new PropertyModel({ ...baseParams, bookingType });

    expect(model.bookingType).toBe(bookingType);
  });

  it("leaves the booking type out when none is given, so other callers keep the backend default", () => {
    const model = new PropertyModel(baseParams);

    expect(model.bookingType).toBeUndefined();
  });

  it("rejects a booking type the backend does not know", () => {
    expect(() => new PropertyModel({ ...baseParams, bookingType: "instant" })).toThrow(
      "propertyModel - Booking type must be direct or inquiry."
    );
  });
});
