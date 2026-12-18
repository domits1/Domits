import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";

import HostProperty from "./HostPropertyEditor";
import { fetchPropertyAndListings, fetchStoredLocationPoint, savePropertyChanges } from "../services/hostPropertyApi";

jest.mock("../services/hostPropertyApi", () => ({
  ...jest.requireActual("../services/hostPropertyApi"),
  fetchPropertyAndListings: jest.fn(),
  fetchStoredLocationPoint: jest.fn(),
  savePropertyChanges: jest.fn(),
}));
jest.mock("../../../../hooks/useEffectiveHostId", () => ({
  __esModule: true,
  default: () => ({ managedHostId: null }),
}));
jest.mock("../../../review/components/ReviewSchedule", () => ({ __esModule: true, default: () => null }));
jest.mock("react-toastify", () => ({ toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }));

const PIN_MAP_TITLE = "Stored location of this property";
const HINT = "You changed the address. The pin still shows the saved address. Save your changes to update it.";
const MISSING_NOTE = "We couldn't place this address on the map yet. Save the address to try again.";
const LOAD_FAILED_NOTE = "We couldn't load the stored location. Reload the page to see it.";
const CITY_MAP_TITLE = "City map preview";
const FORM = { title: "Canal house", subtitle: "", description: "Two floors by the water." };

const loadedProperty = {
  data: {
    property: { id: "property-1", title: FORM.title, subtitle: "", description: FORM.description, status: "ACTIVE" },
    location: {
      street: "Damstraat",
      houseNumber: 1,
      postalCode: "1012AB",
      city: "Amsterdam",
      country: "Netherlands",
      latitude: 52.3740312,
      longitude: 4.8896901,
    },
  },
  hostPropertiesData: [],
};

const otherProperty = {
  ...loadedProperty,
  data: {
    property: { ...loadedProperty.data.property, id: "property-2", title: "Beach hut" },
    location: { ...loadedProperty.data.location, city: "Paris", latitude: 48.8566, longitude: 2.3522 },
  },
};

const renderEditor = async () => {
  fetchPropertyAndListings.mockResolvedValue(loadedProperty);
  savePropertyChanges.mockResolvedValue({
    normalizedForm: FORM,
    normalizedPricingForm: {},
    successMessage: "Saved",
  });
  render(
    <MemoryRouter initialEntries={["/hostdashboard/property?ID=property-1"]}>
      <Link to="/hostdashboard/property?ID=property-2">Open other listing</Link>
      <HostProperty />
    </MemoryRouter>
  );
  await screen.findByTitle(PIN_MAP_TITLE);
};

const pinQuery = () => new URL(screen.getByTitle(PIN_MAP_TITLE).src).searchParams.get("q");

const changeCityAndSave = async () => {
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Utrecht" } });
  fireEvent.click(await screen.findByRole("button", { name: /save/i }));
};

describe("the stored pin in the listing editor", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the stored point when the editor opens, without a hint", async () => {
    await renderEditor();

    expect(pinQuery()).toBe("52.3740312,4.8896901");
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("tells the host that the pin shows the saved address as soon as the address is changed", async () => {
    await renderEditor();

    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Utrecht" } });

    expect(screen.getByText(HINT)).toBeInTheDocument();
    expect(pinQuery()).toBe("52.3740312,4.8896901");
  });

  it("reads the point again after a save, and drops the hint", async () => {
    await renderEditor();
    fetchStoredLocationPoint.mockResolvedValue({ latitude: 52.09, longitude: 5.12 });

    await changeCityAndSave();

    await waitFor(() => expect(pinQuery()).toBe("52.0900000,5.1200000"));
    expect(fetchStoredLocationPoint).toHaveBeenCalledWith("property-1");
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("shows the note instead of the old pin when the saved address could not be placed", async () => {
    await renderEditor();
    fetchStoredLocationPoint.mockResolvedValue(null);

    await changeCityAndSave();

    expect(await screen.findByText(MISSING_NOTE)).toBeInTheDocument();
    expect(screen.queryByTitle(PIN_MAP_TITLE)).not.toBeInTheDocument();
  });

  it("says the stored location could not be loaded, not that the address could not be placed, when the read fails", async () => {
    await renderEditor();
    fetchStoredLocationPoint.mockResolvedValue({ failed: true });

    await changeCityAndSave();

    expect(await screen.findByText(LOAD_FAILED_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(MISSING_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByTitle(PIN_MAP_TITLE)).not.toBeInTheDocument();
    expect(screen.getByTitle(CITY_MAP_TITLE)).toBeInTheDocument();
  });

  it("shows the pin again when a later save can read the point", async () => {
    await renderEditor();
    fetchStoredLocationPoint.mockResolvedValueOnce({ failed: true });
    await changeCityAndSave();
    await screen.findByText(LOAD_FAILED_NOTE);
    fetchStoredLocationPoint.mockResolvedValue({ latitude: 52.09, longitude: 5.12 });

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(pinQuery()).toBe("52.0900000,5.1200000"));
    expect(screen.queryByText(LOAD_FAILED_NOTE)).not.toBeInTheDocument();
  });

  // The refetch is awaited, so the host can open another listing before it answers. The answer belongs to the
  // listing they left and must not replace the pin, or the note, of the one they are looking at.
  it.each([
    ["a point", { latitude: 52.09, longitude: 5.12 }],
    ["a failed read", { failed: true }],
  ])("ignores %s that arrives after the host opened another listing", async (_label, lateAnswer) => {
    await renderEditor();
    let answerLate;
    fetchStoredLocationPoint.mockReturnValue(new Promise((resolve) => (answerLate = resolve)));
    await changeCityAndSave();
    await waitFor(() => expect(fetchStoredLocationPoint).toHaveBeenCalledWith("property-1"));

    fetchPropertyAndListings.mockResolvedValue(otherProperty);
    fireEvent.click(screen.getByText("Open other listing"));
    await waitFor(() => expect(pinQuery()).toBe("48.8566000,2.3522000"));
    await act(async () => answerLate(lateAnswer));

    expect(pinQuery()).toBe("48.8566000,2.3522000");
    expect(screen.queryByText(LOAD_FAILED_NOTE)).not.toBeInTheDocument();
  });

  // An incomplete address is saved without a location, so the backend keeps the old pin. The hint must stay true.
  it("keeps the hint and the old pin when the address was saved incomplete", async () => {
    await renderEditor();
    fetchStoredLocationPoint.mockResolvedValue({ latitude: 52.3740312, longitude: 4.8896901 });

    fireEvent.change(screen.getByLabelText("Street"), { target: { value: "" } });
    fireEvent.click(await screen.findByRole("button", { name: /save/i }));

    await waitFor(() => expect(fetchStoredLocationPoint).toHaveBeenCalled());
    expect(screen.getByText(HINT)).toBeInTheDocument();
    expect(pinQuery()).toBe("52.3740312,4.8896901");
  });
});
