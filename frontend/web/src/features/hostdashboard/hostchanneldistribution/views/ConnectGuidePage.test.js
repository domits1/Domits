import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ConnectGuidePage from "./ConnectGuidePage";

const renderGuide = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/hostdashboard/distribution/guide/:platform" element={<ConnectGuidePage />} />
      </Routes>
    </MemoryRouter>
  );

describe("ConnectGuidePage", () => {
  beforeEach(() => {
    jest.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("shows the platform's guide: a title and the two parts in order", () => {
    renderGuide("/hostdashboard/distribution/guide/booking-com");

    expect(screen.getByRole("heading", { level: 1, name: "Connect Booking.com" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "On Booking.com",
      "In Domits",
    ]);
  });

  test("starts with a back link to Distribution, above the title", () => {
    renderGuide("/hostdashboard/distribution/guide/booking-com");

    const back = screen.getByRole("link", { name: "Back to Distribution" });
    expect(back).toHaveAttribute("href", "/hostdashboard/distribution");
    const title = screen.getByRole("heading", { level: 1 });
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("numbers the steps on through both parts, so the host can follow one count", () => {
    renderGuide("/hostdashboard/distribution/guide/booking-com");

    const inDomits = screen.getByRole("heading", { level: 2, name: "In Domits" }).closest("section");
    expect(within(inDomits).getByRole("list")).toHaveAttribute("start", "4");
    expect(within(inDomits).getAllByRole("listitem")).toHaveLength(4);
  });

  test("shows each step's picture with its alt text", () => {
    renderGuide("/hostdashboard/distribution/guide/booking-com");

    expect(
      screen.getByRole("img", { name: "Create Channel form with Booking.com chosen and the Hotel ID field" })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(7);
  });

  test("a step without a picture shows only its text, no empty image", () => {
    renderGuide("/hostdashboard/distribution/guide/airbnb");

    const step = screen.getByText(/not as a co-host/).closest("li");
    expect(within(step).queryByRole("img")).not.toBeInTheDocument();
  });

  test("opened at #in-domits, it scrolls to the Domits part", () => {
    renderGuide("/hostdashboard/distribution/guide/vrbo#in-domits");

    const inDomits = screen.getByRole("heading", { level: 2, name: "In Domits" }).closest("section");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(Element.prototype.scrollIntoView.mock.instances[0]).toBe(inDomits);
  });

  test("opened without a hash, it does not scroll", () => {
    renderGuide("/hostdashboard/distribution/guide/vrbo");

    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  test("an unknown platform says there is no guide and links back to Distribution", () => {
    renderGuide("/hostdashboard/distribution/guide/google-vacation-rentals");

    expect(screen.getByText("We don't have a guide for this platform yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Distribution" })).toHaveAttribute(
      "href",
      "/hostdashboard/distribution"
    );
  });
});
