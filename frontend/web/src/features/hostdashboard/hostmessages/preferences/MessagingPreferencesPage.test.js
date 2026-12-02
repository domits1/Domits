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

describe("MessagingPreferencesPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getMessagingPreferences.mockResolvedValue({ channels: channels({ WHATSAPP: false }) });
  });

  test("shows every channel with its saved state", async () => {
    render(<MessagingPreferencesPage />);

    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(await screen.findByText("Booking platforms")).toBeInTheDocument();
    expect(switchFor("Booking platforms")).toBeChecked();
    expect(switchFor("WhatsApp")).not.toBeChecked();
  });

  test("keeps Domits on without a switch", async () => {
    render(<MessagingPreferencesPage />);

    expect(await screen.findByText("Domits")).toBeInTheDocument();
    expect(screen.getByText("Always on")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Show Domits in the inbox" })).not.toBeInTheDocument();
  });

  test("counts the shown channels and labels each switch", async () => {
    render(<MessagingPreferencesPage />);

    expect(await screen.findByText("2 of 3 channels shown")).toBeInTheDocument();
    expect(screen.getByText("Shown")).toBeInTheDocument();
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(screen.getByText("Changes save automatically")).toBeInTheDocument();
  });

  test("saves the switched channel and shows the saved result", async () => {
    updateMessagingPreference.mockResolvedValue({ channels: channels({ CHANNEX: false, WHATSAPP: false }) });
    render(<MessagingPreferencesPage />);
    await screen.findByText("Booking platforms");

    fireEvent.click(switchFor("Booking platforms"));

    await waitFor(() => expect(updateMessagingPreference).toHaveBeenCalledWith("CHANNEX", false));
    await waitFor(() => expect(switchFor("Booking platforms")).not.toBeChecked());
  });

  test("keeps the old state and says what to do when saving fails", async () => {
    updateMessagingPreference.mockRejectedValue(new Error("Network down"));
    render(<MessagingPreferencesPage />);
    await screen.findByText("WhatsApp");

    fireEvent.click(switchFor("WhatsApp"));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't save this change. Try again in a moment.");
    expect(switchFor("WhatsApp")).not.toBeChecked();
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
