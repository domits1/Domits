/**
 * @jest-environment jsdom
 */

import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MessagingPreferencesPage from "./MessagingPreferencesPage";
import { getMessagingPreferences, updateMessagingPreference } from "../services/messagingPreferencesService";

jest.mock("../services/messagingPreferencesService", () => ({
  getMessagingPreferences: jest.fn(),
  updateMessagingPreference: jest.fn(),
}));

const channels = (overrides = {}) => [
  { platform: "DOMITS", enabled: true, locked: true },
  ...["CHANNEX", "BOOKING_COM", "AIRBNB", "VRBO", "EXPEDIA", "WHATSAPP"].map((platform) => ({
    platform,
    enabled: overrides[platform] ?? true,
    locked: false,
  })),
];

const switchFor = (name) => screen.getByRole("switch", { name: `Show ${name} in the inbox` });
const bookingSwitch = () => switchFor("Booking.com");

describe("MessagingPreferencesPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMessagingPreferences.mockResolvedValue({ channels: channels() });
  });

  test("shows Booking.com with its saved state and the Channex label", async () => {
    render(<MessagingPreferencesPage />);

    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    expect(bookingSwitch()).toBeChecked();
    expect(bookingSwitch()).toBeEnabled();
    expect(screen.getAllByText("Channex")).toHaveLength(4);
    expect(screen.getByText("Changes save automatically")).toBeInTheDocument();
  });

  test("keeps Domits on without a switch", async () => {
    render(<MessagingPreferencesPage />);

    expect(await screen.findByText("Domits")).toBeInTheDocument();
    expect(screen.getByText("Always on")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Show Domits in the inbox" })).not.toBeInTheDocument();
  });

  test.each([
    ["Booking.com", "BOOKING_COM"],
    ["Airbnb", "AIRBNB"],
    ["Vrbo", "VRBO"],
    ["Expedia", "EXPEDIA"],
    ["WhatsApp", "WHATSAPP"],
  ])("switches off %s and leaves the other channels on", async (name, platform) => {
    updateMessagingPreference.mockResolvedValue({ channels: channels({ [platform]: false }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText(name);
    expect(switchFor(name)).toBeChecked();

    fireEvent.click(switchFor(name));

    await waitFor(() => expect(updateMessagingPreference).toHaveBeenCalledWith(platform, false));
    await waitFor(() => expect(switchFor(name)).not.toBeChecked());
    expect(screen.getAllByRole("switch", { checked: true })).toHaveLength(4);
  });

  test("shows a channel that was switched off before", async () => {
    getMessagingPreferences.mockResolvedValue({ channels: channels({ AIRBNB: false }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText("Airbnb");

    expect(switchFor("Airbnb")).not.toBeChecked();
    expect(switchFor("Airbnb")).toBeEnabled();
    expect(bookingSwitch()).toBeChecked();
  });

  test("keeps the old state and says what to do when saving fails", async () => {
    updateMessagingPreference.mockRejectedValue(new Error("Network down"));
    render(<MessagingPreferencesPage />);
    await screen.findByText("Booking.com");

    fireEvent.click(bookingSwitch());

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't save this change. Try again in a moment.");
    expect(bookingSwitch()).toBeChecked();
  });

  test("says what to do when the channels cannot be loaded", async () => {
    getMessagingPreferences.mockRejectedValue(new Error("Forbidden"));
    render(<MessagingPreferencesPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't load your channels. Refresh the page to try again."
    );
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
