import React from "react";
import { render, screen } from "@testing-library/react";
import fs from "fs";
import path from "path";
import AccommodationCard from "./AccommodationCard";

jest.mock("swiper/css", () => ({}), { virtual: true });
jest.mock(
  "swiper/react",
  () => ({
    Swiper: ({ children }) => <div data-testid="swiper">{children}</div>,
    SwiperSlide: ({ children }) => <div>{children}</div>,
  }),
  { virtual: true }
);
jest.mock("swiper/modules", () => ({ EffectFade: {}, Navigation: {}, Pagination: {} }), { virtual: true });

jest.mock("../../features/guestdashboard/utils/authUtils", () => ({ getAccessToken: () => null }));
jest.mock("../../features/guestdashboard/services/wishlistService", () => ({
  updateWishlistItem: jest.fn(),
  isPropertyInAnyWishlist: jest.fn(),
}));
jest.mock("../../features/guestdashboard/components/WishlistChoice", () => () => null);
jest.mock("../../features/bookingengine/components/ShareModal", () => () => null);
jest.mock("../../components/toast/Toast", () => () => null);

const DESCRIPTION = "A long description that used to be shown on the card.";

const buildAccommodation = (overrides = {}) => ({
  property: { id: "property-1", title: "Canal house", description: DESCRIPTION },
  propertyImages: [],
  propertyPricing: { roomRate: 100, cleaning: 0 },
  propertyLocation: { city: "Amsterdam", country: "Netherlands" },
  propertyGeneralDetails: [
    { detail: "Guests", value: 4 },
    { detail: "Bedrooms", value: 2 },
    { detail: "Bathrooms", value: 1 },
  ],
  ...overrides,
});

const renderCard = (accommodation = buildAccommodation()) =>
  render(<AccommodationCard accommodation={accommodation} />);

describe("AccommodationCard", () => {
  test("shows guests, bedrooms and bathrooms as an icon with a number, without words", () => {
    renderCard();

    expect(screen.getByLabelText("4 guests")).toHaveTextContent(/^4$/);
    expect(screen.getByLabelText("2 bedrooms")).toHaveTextContent(/^2$/);
    expect(screen.getByLabelText("1 bathroom")).toHaveTextContent(/^1$/);
    expect(screen.queryByText(/guest\(s\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/bedroom\(s\)/i)).not.toBeInTheDocument();
  });

  test("shows 0 for a count the property does not have", () => {
    renderCard(buildAccommodation({ propertyGeneralDetails: [{ detail: "Guests", value: 3 }] }));

    expect(screen.getByLabelText("3 guests")).toBeInTheDocument();
    expect(screen.getByLabelText("0 bedrooms")).toBeInTheDocument();
    expect(screen.getByLabelText("0 bathrooms")).toBeInTheDocument();
  });

  test("shows the city and country instead of the description", () => {
    renderCard();

    expect(screen.getByText("Amsterdam, Netherlands")).toBeInTheDocument();
    expect(screen.queryByText(DESCRIPTION)).not.toBeInTheDocument();
  });

  test("shows only the part of the location that is known", () => {
    renderCard(buildAccommodation({ propertyLocation: { city: "  ", country: "Spain" } }));

    expect(screen.getByText("Spain")).toBeInTheDocument();
  });

  test("shows no location line when the property has no location, and still not the description", () => {
    renderCard(buildAccommodation({ propertyLocation: null }));

    expect(screen.queryByText(DESCRIPTION)).not.toBeInTheDocument();
    expect(screen.queryByText("No description available")).not.toBeInTheDocument();
    expect(document.querySelector(".accocard-location")).toBeNull();
  });

  test("switches between photos with the arrows that Swiper draws, not with the words prev and next", () => {
    const styles = fs.readFileSync(
      path.join(__dirname, "../../styles/sass/node-modules/swiper/modules/navigation.scss"),
      "utf8"
    );

    expect(styles).not.toMatch(/content:\s*['"](prev|next)['"]/);
    expect(styles).toMatch(/&-prev,[\s\S]*svg\s*\{\s*transform:\s*rotate\(180deg\)/);
  });
});
