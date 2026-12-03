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
  { platform: "CHANNEX", enabled: overrides.CHANNEX ?? true, locked: false },
  { platform: "WHATSAPP", enabled: overrides.WHATSAPP ?? true, locked: false },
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

  test.each([true, false])("shows Airbnb, Vrbo and Expedia with the Booking.com state when it is %s", async (enabled) => {
    getMessagingPreferences.mockResolvedValue({ channels: channels({ CHANNEX: enabled }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText("Booking.com");

    expect(screen.getByText(/This switch also covers Airbnb, Vrbo and Expedia for now/)).toBeInTheDocument();
    expect(screen.getAllByText(/Follows the Booking.com switch for now/)).toHaveLength(3);
    ["Airbnb", "Vrbo", "Expedia"].forEach((name) => {
      expect(switchFor(name)).toBeDisabled();
      expect(switchFor(name).checked).toBe(enabled);
    });
  });

  test("shows the saved WhatsApp choice and saves a change", async () => {
    updateMessagingPreference.mockResolvedValue({ channels: channels({ WHATSAPP: false }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText("WhatsApp");
    expect(switchFor("WhatsApp")).toBeChecked();

    fireEvent.click(switchFor("WhatsApp"));

    await waitFor(() => expect(updateMessagingPreference).toHaveBeenCalledWith("WHATSAPP", false));
    await waitFor(() => expect(switchFor("WhatsApp")).not.toBeChecked());
    expect(bookingSwitch()).toBeChecked();
  });

  test("saves the switched channel and shows the saved result", async () => {
    updateMessagingPreference.mockResolvedValue({ channels: channels({ CHANNEX: false }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText("Booking.com");

    fireEvent.click(bookingSwitch());

    await waitFor(() => expect(updateMessagingPreference).toHaveBeenCalledWith("CHANNEX", false));
    await waitFor(() => expect(bookingSwitch()).not.toBeChecked());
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
