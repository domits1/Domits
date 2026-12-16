import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";

import { HostPropertyOverviewTab } from "./HostPropertyTabContent";

const ADDRESS = {
  street: "Damstraat",
  houseNumber: "4711zwart",
  postalCode: "1012AB",
  city: "Amsterdam",
  country: "Netherlands",
};
const ADDRESS_WORDS = /Damstraat|4711|zwart|1012AB/;
const POINT = { latitude: 52.3740312, longitude: 4.8896901 };
const PIN_MAP_TITLE = "Stored location of this property";
const CITY_MAP_TITLE = "City map preview";

const renderOverview = (props = {}) =>
  render(
    <HostPropertyOverviewTab
      form={{ title: "Canal house", subtitle: "", description: "Two floors by the water." }}
      updateField={jest.fn()}
      displayedPropertyType="Entire house"
      setCapacity={jest.fn()}
      capacity={{ propertyType: "Entire house", guests: 4, bedrooms: 2, beds: 2, bathrooms: 1 }}
      adjustCapacityField={jest.fn()}
      updateCapacityField={jest.fn()}
      address={ADDRESS}
      updateAddressField={jest.fn()}
      bookingType="direct"
      onBookingTypeChange={jest.fn()}
      {...props}
    />
  );

describe("map of the Overview tab", () => {
  it("shows the stored point with a pin, and who can see it", () => {
    renderOverview({ locationPoint: POINT });

    const src = new URL(screen.getByTitle(PIN_MAP_TITLE).src);
    expect(src.searchParams.get("q")).toBe("52.3740312,4.8896901");
    expect(decodeURIComponent(src.href)).not.toMatch(ADDRESS_WORDS);
    expect(
      screen.getByText(
        "The pin is the location stored for your property. Only you and your co-hosts see this exact point. Guests see an approximate area until their booking is confirmed."
      )
    ).toBeInTheDocument();
    expect(screen.queryByTitle(CITY_MAP_TITLE)).not.toBeInTheDocument();
  });

  it.each([
    ["no point", {}],
    ["a null point", { locationPoint: null }],
    ["a half point", { locationPoint: { latitude: 52.37, longitude: null } }],
    ["a point outside the globe", { locationPoint: { latitude: 52.37, longitude: 190 } }],
  ])("explains it and shows the city map for %s", (_label, props) => {
    renderOverview(props);

    expect(
      screen.getByText("We couldn't place this address on the map yet. Save the address to try again.")
    ).toBeInTheDocument();
    const src = new URL(screen.getByTitle(CITY_MAP_TITLE).src);
    expect(src.searchParams.get("q")).toBe("Amsterdam, Netherlands");
    expect(decodeURIComponent(src.href)).not.toMatch(ADDRESS_WORDS);
    expect(screen.queryByTitle(PIN_MAP_TITLE)).not.toBeInTheDocument();
  });

  it("shows the note and no map when there is neither a point nor a city", () => {
    renderOverview({ address: { ...ADDRESS, city: "", country: "" } });

    expect(screen.getByText(/We couldn't place this address on the map yet/)).toBeInTheDocument();
    expect(screen.queryByTitle(CITY_MAP_TITLE)).not.toBeInTheDocument();
    expect(screen.queryByTitle(PIN_MAP_TITLE)).not.toBeInTheDocument();
  });
});

describe("hint under the map of the Overview tab", () => {
  const HINT = "You changed the address. The pin still shows the saved address. Save your changes to update it.";

  it("tells the host that the pin shows the saved address when the address was changed", () => {
    renderOverview({ locationPoint: POINT, addressChanged: true });

    expect(screen.getByText(HINT)).toBeInTheDocument();
  });

  it.each([
    ["the address was not changed", { locationPoint: POINT, addressChanged: false }],
    ["there is no pin", { locationPoint: null, addressChanged: true }],
  ])("shows no hint when %s", (_label, props) => {
    renderOverview(props);

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
