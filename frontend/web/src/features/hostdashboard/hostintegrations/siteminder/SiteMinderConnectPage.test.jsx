/**
 * @jest-environment jsdom
 */

import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitForElementToBeRemoved, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import SiteMinderConnectPage from "./SiteMinderConnectPage";
import { getSiteMinderHotels, isSiteMinderEnabled, linkSiteMinderVilla } from "./siteMinderApi";
import { fetchListingsFromHostDashboard } from "../../../../services/hostPropertyService";
import { LanguageContext } from "../../../../context/LanguageContext";

jest.mock("./siteMinderApi", () => ({
  SITEMINDER_GENERAL_ERROR: "SITEMINDER_REQUEST_FAILED",
  getSiteMinderHotels: jest.fn(),
  isSiteMinderEnabled: jest.fn(),
  linkSiteMinderVilla: jest.fn(),
}));
jest.mock("../../../../services/hostPropertyService", () => ({ fetchListingsFromHostDashboard: jest.fn() }));
jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: jest.fn(() => "access-token") }));

const listing = (id, title) => ({ property: { id, title } });
const room = (roomTypeCode, roomTypeName, domitsPropertyIds = [], inSiteMinder = true) => ({
  roomTypeCode,
  roomTypeName,
  domitsPropertyIds,
  inSiteMinder,
});
const hotel = (rooms, roomsError = null, hotelCode = "PMSXTEST1") => ({ hotelCode, rooms, roomsError });

const renderPage = (language = "en") =>
  render(
    <MemoryRouter initialEntries={["/hostdashboard/integrations-marketplace/siteminder"]}>
      <LanguageContext.Provider value={{ language }}>
        <Routes>
          <Route path="/hostdashboard/integrations-marketplace" element={<p>Marketplace</p>} />
          <Route path="/hostdashboard/integrations-marketplace/siteminder" element={<SiteMinderConnectPage />} />
        </Routes>
      </LanguageContext.Provider>
    </MemoryRouter>
  );

const roomRow = async (name) => (await screen.findByText(name)).closest("li");
const optionsOf = (row) => within(within(row).getByRole("combobox")).getAllByRole("option").map((o) => o.textContent);

const chooseAndLink = (row, villaId) => {
  fireEvent.change(within(row).getByRole("combobox"), { target: { value: villaId } });
  fireEvent.click(within(row).getByRole("button", { name: "Link" }));
};

beforeEach(() => {
  isSiteMinderEnabled.mockReset().mockReturnValue(true);
  linkSiteMinderVilla.mockReset().mockResolvedValue({ fullSyncQueued: true });
  getSiteMinderHotels.mockReset().mockResolvedValue([hotel([room("DLX", "Deluxe"), room("STD", "Standard")])]);
  fetchListingsFromHostDashboard.mockReset().mockResolvedValue({
    status: 200,
    listings: [listing("villa-1", "Canal House"), listing("villa-2", "City Loft")],
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => console.error.mockRestore());

test("sends the host back to the marketplace while SiteMinder is off", () => {
  isSiteMinderEnabled.mockReturnValue(false);
  renderPage();
  expect(screen.getByText("Marketplace")).toBeInTheDocument();
  expect(getSiteMinderHotels).not.toHaveBeenCalled();
});

test("shows each hotel with its rooms and only offers properties that are not linked yet", async () => {
  getSiteMinderHotels.mockResolvedValue([
    hotel([room("DLX", "Deluxe", ["villa-1"]), room("STD", "Standard")]),
    hotel([room("SUI", "Suite")], null, "PMSXTEST2"),
  ]);
  renderPage();

  expect(await screen.findByRole("heading", { name: "Hotel PMSXTEST1" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Hotel PMSXTEST2" })).toBeInTheDocument();

  const linked = await roomRow("Deluxe");
  expect(within(linked).getByText("Linked to Canal House")).toBeInTheDocument();
  expect(within(linked).queryByRole("combobox")).not.toBeInTheDocument();

  expect(optionsOf(await roomRow("Standard"))).toEqual(["Choose a property", "City Loft"]);
  expect(optionsOf(await roomRow("Suite"))).toEqual(["Choose a property", "City Loft"]);
});

test("cannot link before a property is chosen", async () => {
  renderPage();
  expect(within(await roomRow("Deluxe")).getByRole("button", { name: "Link" })).toBeDisabled();
});

test.each([
  [true, "Linked. Domits is sending the availability of this property to SiteMinder."],
  [false, "Linked. The availability is sent when the SiteMinder sync is turned on."],
])("links the property and tells the host what happens with the availability (%p)", async (fullSyncQueued, message) => {
  linkSiteMinderVilla.mockResolvedValue({ fullSyncQueued });
  renderPage();
  const row = await roomRow("Deluxe");
  getSiteMinderHotels.mockResolvedValue([hotel([room("DLX", "Deluxe", ["villa-2"]), room("STD", "Standard")])]);

  chooseAndLink(row, "villa-2");

  expect(await within(row).findByText(message)).toBeInTheDocument();
  expect(within(row).getByText("Linked to City Loft")).toBeInTheDocument();
  expect(linkSiteMinderVilla).toHaveBeenCalledWith({
    hotelCode: "PMSXTEST1",
    roomTypeCode: "DLX",
    domitsPropertyId: "villa-2",
  });
});

test("blocks every link button while one link is running", async () => {
  let finish;
  linkSiteMinderVilla.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  renderPage();
  const deluxe = await roomRow("Deluxe");
  const standard = await roomRow("Standard");
  fireEvent.change(within(standard).getByRole("combobox"), { target: { value: "villa-1" } });

  chooseAndLink(deluxe, "villa-1");

  expect(within(deluxe).getByRole("button", { name: "Linking..." })).toBeDisabled();
  expect(within(standard).getByRole("button", { name: "Link" })).toBeDisabled();
  fireEvent.click(within(standard).getByRole("button", { name: "Link" }));
  expect(linkSiteMinderVilla).toHaveBeenCalledTimes(1);

  await act(async () => finish({ fullSyncQueued: true }));
  expect(within(standard).getByRole("button", { name: "Link" })).toBeEnabled();
});

test.each([
  ["SITEMINDER_VILLA_ALREADY_LINKED", "This property is already linked to another room. Ask Domits to change it."],
  ["SITEMINDER_ROOM_TYPE_ALREADY_MAPPED", "This room is already linked to another property."],
  ["SITEMINDER_PROPERTY_ALREADY_MAPPED", "This property is already linked in another SiteMinder hotel."],
  ["SITEMINDER_HOTEL_NOT_ASSIGNED", "This hotel is not assigned to your account. Contact Domits."],
  ["SITEMINDER_ROOM_TYPE_NOT_FOUND", "SiteMinder no longer has this room. Refresh the page."],
  ["SITEMINDER_HOTEL_HAS_NO_ROOM_RATES", "This hotel has no rooms with a rate plan in SiteMinder yet."],
  ["SITEMINDER_MAPPING_PROPERTY_NOT_OWNED", "This property was not found on your account."],
  ["SITEMINDER_MAPPING_PROPERTY_NOT_FOUND", "This property was not found on your account."],
  ["SITEMINDER_UNAVAILABLE", "SiteMinder did not answer. Try again later."],
  ["SOMETHING_NEW", "Something went wrong. Try again later."],
])("explains the refusal %s in plain words", async (code, message) => {
  linkSiteMinderVilla.mockRejectedValue(Object.assign(new Error(code), { code }));
  renderPage();
  const row = await roomRow("Deluxe");

  chooseAndLink(row, "villa-1");

  expect(await within(row).findByRole("alert")).toHaveTextContent(message);
  expect(getSiteMinderHotels).toHaveBeenCalledTimes(2);
});

const STALE_LIST = "The list could not be refreshed, so it may be out of date.";

test("keeps the confirmation and the new link when the list cannot be refreshed afterwards", async () => {
  renderPage();
  const row = await roomRow("Deluxe");
  getSiteMinderHotels.mockRejectedValueOnce(new Error("down"));

  chooseAndLink(row, "villa-2");

  expect(await screen.findByText(STALE_LIST)).toBeInTheDocument();
  expect(within(row).getByText("Linked to City Loft")).toBeInTheDocument();
  expect(within(row).getByRole("status")).toHaveTextContent("Linked. Domits is sending");
  expect(optionsOf(await roomRow("Standard"))).toEqual(["Choose a property", "Canal House"]);
  expect(screen.queryByText("Your SiteMinder hotels could not be loaded.")).not.toBeInTheDocument();

  getSiteMinderHotels.mockResolvedValue([hotel([room("DLX", "Deluxe", ["villa-2"]), room("STD", "Standard")])]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await waitForElementToBeRemoved(() => screen.queryByText(STALE_LIST));
  expect(within(await roomRow("Deluxe")).getByRole("status")).toHaveTextContent("Linked. Domits is sending");
});

test("keeps the reason of a refusal when the list cannot be refreshed afterwards", async () => {
  linkSiteMinderVilla.mockRejectedValue(Object.assign(new Error("no"), { code: "SITEMINDER_PROPERTY_ALREADY_MAPPED" }));
  renderPage();
  const row = await roomRow("Deluxe");
  getSiteMinderHotels.mockRejectedValueOnce(new Error("down"));

  chooseAndLink(row, "villa-1");

  expect(await screen.findByText(STALE_LIST)).toBeInTheDocument();
  expect(within(row).getByRole("alert")).toHaveTextContent("already linked in another SiteMinder hotel");
  expect(within(row).getByRole("combobox")).toBeInTheDocument();
});

test.each([
  ["the room", [hotel([room("STD", "Standard")])]],
  ["the hotel", []],
])("still shows why a link was refused when %s is gone from the new list", async (_, refreshed) => {
  linkSiteMinderVilla.mockRejectedValue(Object.assign(new Error("no"), { code: "SITEMINDER_ROOM_TYPE_NOT_FOUND" }));
  renderPage();
  const row = await roomRow("Deluxe");
  getSiteMinderHotels.mockResolvedValue(refreshed);

  chooseAndLink(row, "villa-1");

  expect(await screen.findByRole("alert")).toHaveTextContent("Deluxe: SiteMinder no longer has this room.");
  expect(screen.queryByText("DLX")).not.toBeInTheDocument();
});

test("does not let the host link while the list is being refreshed", async () => {
  renderPage();
  const row = await roomRow("Deluxe");
  getSiteMinderHotels.mockRejectedValueOnce(new Error("down"));
  chooseAndLink(row, "villa-2");
  await screen.findByText(STALE_LIST);

  getSiteMinderHotels.mockReturnValue(new Promise(() => {}));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(within(await roomRow("Standard")).getByRole("combobox")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
});

test("warns about a room that SiteMinder no longer returns and a room with two properties", async () => {
  getSiteMinderHotels.mockResolvedValue([
    hotel([room("OLD", "Old room", ["villa-1"], false), room("DLX", "Deluxe", ["villa-1", "villa-2"])]),
  ]);
  renderPage();

  const gone = await roomRow("Old room");
  expect(within(gone).getByText("SiteMinder no longer returns this room. Ask Domits to check it.")).toBeInTheDocument();
  expect(within(gone).queryByRole("combobox")).not.toBeInTheDocument();

  const shared = await roomRow("Deluxe");
  expect(within(shared).getByText("Linked to Canal House, City Loft")).toBeInTheDocument();
  expect(
    within(shared).getByText("More than one property is linked to this room. Ask Domits to fix it.")
  ).toBeInTheDocument();
});

test("keeps an unanswered hotel apart from a hotel without rooms, and can try again", async () => {
  getSiteMinderHotels.mockResolvedValue([hotel([], "SITEMINDER_UNAVAILABLE"), hotel([], null, "PMSXTEST2")]);
  renderPage();

  expect(await screen.findByText("SiteMinder did not answer. Try again later.")).toBeInTheDocument();
  expect(
    screen.getByText("This hotel has no rooms with a rate plan yet. Add them in SiteMinder, then try again.")
  ).toBeInTheDocument();

  getSiteMinderHotels.mockResolvedValue([hotel([room("DLX", "Deluxe")])]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Deluxe")).toBeInTheDocument();
});

test("does not offer a property that is linked in a hotel that does not answer", async () => {
  getSiteMinderHotels.mockResolvedValue([
    hotel([room("DLX", "Deluxe", ["villa-1"])], "SITEMINDER_UNAVAILABLE"),
    hotel([room("SUI", "Suite")], null, "PMSXTEST2"),
  ]);
  renderPage();

  expect(within(await roomRow("Deluxe")).getByText("Linked to Canal House")).toBeInTheDocument();
  expect(optionsOf(await roomRow("Suite"))).toEqual(["Choose a property", "City Loft"]);
});

test("says what to do when no hotel is assigned yet", async () => {
  getSiteMinderHotels.mockResolvedValue([]);
  renderPage();
  expect(await screen.findByRole("heading", { name: "No SiteMinder hotel yet" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Contact Domits" })).toHaveAttribute("href", "/contact");
});

test.each([
  ["the hotels", () => getSiteMinderHotels.mockRejectedValueOnce(new Error("down"))],
  ["the properties", () => fetchListingsFromHostDashboard.mockResolvedValueOnce({ status: 500, listings: null })],
])("offers a retry when %s cannot be loaded", async (_, arrange) => {
  arrange();
  renderPage();

  expect(await screen.findByRole("alert")).toHaveTextContent("Your SiteMinder hotels could not be loaded.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Deluxe")).toBeInTheDocument();
});

test("says so when the host has no property left to link", async () => {
  fetchListingsFromHostDashboard.mockResolvedValue({ status: 404, listings: null });
  renderPage();
  const row = await roomRow("Deluxe");
  expect(within(row).getByText("You have no property left to link.")).toBeInTheDocument();
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
});

test("names the room for each property choice and link button", async () => {
  renderPage();
  const row = await roomRow("Standard");

  expect(within(row).getByRole("combobox")).toHaveAccessibleDescription("Standard STD");
  expect(within(row).getByRole("button", { name: "Link" })).toHaveAccessibleDescription("Standard STD");
});

test("drops the message of an earlier attempt when the host loads the page again", async () => {
  getSiteMinderHotels.mockResolvedValue([hotel([room("DLX", "Deluxe")]), hotel([], "SITEMINDER_UNAVAILABLE", "PMSXTEST2")]);
  linkSiteMinderVilla.mockRejectedValue(Object.assign(new Error("no"), { code: "SITEMINDER_UNAVAILABLE" }));
  renderPage();
  chooseAndLink(await roomRow("Deluxe"), "villa-1");
  expect(await screen.findByRole("alert")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await screen.findByText("Deluxe");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("does not let the host reload the page while a link is running", async () => {
  getSiteMinderHotels.mockResolvedValue([hotel([room("DLX", "Deluxe")]), hotel([], "SITEMINDER_UNAVAILABLE", "PMSXTEST2")]);
  linkSiteMinderVilla.mockReturnValue(new Promise(() => {}));
  renderPage();

  chooseAndLink(await roomRow("Deluxe"), "villa-1");

  expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
});

test("uses the language of the dashboard", async () => {
  renderPage("nl");
  expect(await screen.findByText("Koppel elke accommodatie aan een kamertype in SiteMinder.")).toBeInTheDocument();
});
