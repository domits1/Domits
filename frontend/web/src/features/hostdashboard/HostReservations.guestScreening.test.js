/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageContext } from "../../context/LanguageContext";
import HostReservations from "./HostReservations";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token" }));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const booking = (id, guestname, extra = {}) => ({
  id,
  guestname,
  status: "Paid",
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
  ...extra,
});

const renderListWith = (bookings, language = "en") => {
  getReservationsFromToken.mockResolvedValue({
    response: [{ id: "property-1", title: "Villa", city: "Amsterdam", country: "Netherlands", rate: 100, photos: [], res: { response: bookings } }],
  });
  return render(
    <LanguageContext.Provider value={{ language }}>
      <MemoryRouter>
        <HostReservations />
      </MemoryRouter>
    </LanguageContext.Provider>
  );
};

const rowOf = async (guestname) => (await screen.findByText(guestname)).closest("tr");

describe("the guest screening in the reservations list", () => {
  test("each booking shows its own result", async () => {
    renderListWith([
      booking("booking-1", "Anna", { guestScreening: { status: "FLAGGED", reason: "Invalid Email" } }),
      booking("booking-2", "Bram", { guestScreening: { status: "PASSED", reason: null } }),
    ]);

    expect(within(await rowOf("Anna")).getByText("Screening flagged")).toBeInTheDocument();
    expect(within(await rowOf("Bram")).getByText("Screening passed")).toBeInTheDocument();
  });

  test("the reason stays on the details page", async () => {
    renderListWith([booking("booking-1", "Anna", { guestScreening: { status: "FLAGGED", reason: "Invalid Email" } })]);

    await rowOf("Anna");
    expect(screen.queryByText(/Invalid Email/)).toBeNull();
  });

  test("nothing is shown while the screening is off or there is no result", async () => {
    renderListWith([booking("booking-1", "Anna"), booking("booking-2", "Bram", { guestScreening: null })]);

    await rowOf("Bram");
    expect(screen.queryByText(/screen/i)).toBeNull();
  });

  test("follows the language of the host", async () => {
    renderListWith([booking("booking-1", "Anna", { guestScreening: { status: "FLAGGED", reason: null } })], "nl");

    expect(within(await rowOf("Anna")).getByText("Screening: let op")).toBeInTheDocument();
  });
});
