/**
 * @jest-environment jsdom
 */

import React from "react";
import "@testing-library/jest-dom";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ChatScreen from "./ChatScreen";
import { getMessageCapabilities } from "./messageCapabilities";

const mockSendMessage = jest.fn();
const mockRetryMessage = jest.fn();
const mockFetchMessages = jest.fn();
const mockRefreshAttachments = jest.fn();
let mockMessagesByThread = {};

jest.mock("./domits-logo.jpg", () => "domits-logo.jpg");
jest.mock("./MessageToast", () => ({ message, onClose }) => (
  <div data-testid="message-toast">
    {message}
    <button type="button" onClick={onClose}>
      Close toast
    </button>
  </div>
));

jest.mock("../../features/hostdashboard/hostmessages/hooks/useAuth", () => ({
  useAuth: () => ({ accessToken: "access-token-1" }),
}));

jest.mock("../../features/hostdashboard/hostmessages/hooks/useSendMessage", () => ({
  useSendMessage: () => ({
    sendMessage: mockSendMessage,
    retryMessage: mockRetryMessage,
    sending: false,
  }),
}));

jest.mock("../../features/hostdashboard/hostmessages/hooks/useFetchMessages", () => ({
  useFetchMessages: () => ({
    fetchMessages: mockFetchMessages,
    refreshAttachments: mockRefreshAttachments,
    messagesByRecipient: {},
    messagesByThread: mockMessagesByThread,
  }),
}));

jest.mock("../../features/hostdashboard/hostmessages/components/chatUploadAttachment", () => {
  const PropTypes = require("prop-types");

  function MockChatUploadAttachment({ onUploadComplete, onUploadError }) {
    const [busy, setBusy] = require("react").useState(false);
    return (
      <>
        <button type="button" onClick={() => setBusy(true)}>
          Start upload
        </button>
        {busy ? <span>Uploader busy</span> : null}
        <button
          type="button"
          onClick={() =>
            onUploadComplete({ url: "https://example.com/photo.jpg", name: "photo.jpg", type: "image/jpeg" })
          }>
          Attach
        </button>
        <button
          type="button"
          onClick={() =>
            onUploadComplete({ url: "https://example.com/lease.pdf", name: "lease.pdf", type: "application/pdf" })
          }>
          Attach PDF
        </button>
        <button
          type="button"
          onClick={() =>
            onUploadComplete({
              url: "https://example.com/photo.jpg",
              name: "photo.jpg",
              type: "image/jpeg",
              previewUrl: "blob:photo-preview",
            })
          }>
          Attach with preview
        </button>
        <button
          type="button"
          onClick={() =>
            onUploadComplete({
              url: "https://example.com/second.jpg",
              name: "second.jpg",
              type: "image/jpeg",
              previewUrl: "blob:second-preview",
            })
          }>
          Attach second with preview
        </button>
        <button type="button" onClick={() => onUploadError()}>
          Fail upload
        </button>
      </>
    );
  }

  MockChatUploadAttachment.propTypes = {
    onUploadComplete: PropTypes.func.isRequired,
    onUploadError: PropTypes.func,
  };

  return MockChatUploadAttachment;
});

jest.mock("./BookingTab", () => {
  const PropTypes = require("prop-types");

  function MockBookingTab({ bookingId }) {
    return <div data-testid="booking-tab" data-booking-id={bookingId || ""} />;
  }

  MockBookingTab.propTypes = {
    bookingId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  };

  return MockBookingTab;
});

describe("ChatScreen create task from a guest message", () => {
  const GUEST_MESSAGE = {
    id: "message-5",
    userId: "guest-9",
    senderId: "guest-9",
    recipientId: "host-1",
    text: "Could we get a baby cot?",
    createdAt: "2026-01-01T10:00:00.000Z",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockMessagesByThread = { "thread-1": [GUEST_MESSAGE] };
  });

  const renderHostChat = (props = {}) => {
    const onCreateTask = jest.fn();
    render(
      <ChatScreen
        userId="host-1"
        contactId="guest-9"
        contactName="Guest"
        threadId="thread-1"
        propertyId="property-1"
        bookingId="booking-7"
        dashboardType="host"
        capabilities={getMessageCapabilities("host")}
        onCreateTask={onCreateTask}
        {...props}
      />
    );
    return { onCreateTask };
  };

  const getButton = () => screen.queryByRole("button", { name: "Create task from this message" });

  test("hands over the message with the guest, the booking and the property of the conversation", () => {
    const { onCreateTask } = renderHostChat();

    fireEvent.click(getButton());

    expect(onCreateTask).toHaveBeenCalledWith({
      text: "Could we get a baby cot?",
      guestId: "guest-9",
      bookingId: "booking-7",
      propertyId: "property-1",
    });
  });

  test.each([
    ["on the guest dashboard", { dashboardType: "guest", capabilities: getMessageCapabilities("guest") }],
    ["in a WhatsApp conversation", { platform: "WHATSAPP" }],
    ["in a Channex conversation", { platform: "CHANNEX" }],
    ["without a booking", { bookingId: null }],
    ["without a property", { propertyId: null }],
    ["when nothing handles it", { onCreateTask: undefined }],
  ])("is not offered %s", (_name, props) => {
    renderHostChat(props);

    expect(getButton()).not.toBeInTheDocument();
  });
});

describe("ChatScreen reservation messaging", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMessagesByThread = {};
    mockSendMessage.mockResolvedValue({ success: true, saved: { id: "message-1", threadId: "thread-1" } });
  });

  const renderChatScreen = (props = {}) =>
    render(
      <ChatScreen
        userId="guest-1"
        contactId="host-1"
        contactName="Reservation Host"
        propertyId="property-1"
        bookingId="booking-1"
        dashboardType="guest"
        capabilities={getMessageCapabilities("guest")}
        {...props}
      />
    );

  test("keeps the reservation details folded above the input when there is no details panel", () => {
    renderChatScreen();

    const reservationDetails = screen.getByRole("group");
    expect(reservationDetails).not.toHaveAttribute("open");
    expect(within(reservationDetails).getByText("Reservation details")).toBeInTheDocument();
    expect(within(reservationDetails).getByTestId("booking-tab")).toHaveAttribute("data-booking-id", "booking-1");
  });

  test("leaves the reservation details out of the chat when the details panel shows them", () => {
    renderChatScreen({ bookingInDetailsPanel: true });

    expect(screen.queryByTestId("booking-tab")).not.toBeInTheDocument();
  });

  const typeAndSend = (text) => {
    fireEvent.change(screen.getByPlaceholderText("Type a message"), { target: { value: text } });
    fireEvent.click(screen.getByTitle("Send"));
  };

  test("fetches and sends guest messages with bookingId and bearer-token context", async () => {
    renderChatScreen();

    expect(mockFetchMessages).toHaveBeenCalledWith(
      "host-1",
      null,
      expect.objectContaining({
        bookingId: "booking-1",
        propertyId: "property-1",
        accessToken: "access-token-1",
      })
    );
    expect(screen.getByTestId("booking-tab")).toHaveAttribute("data-booking-id", "booking-1");

    typeAndSend("Hello host");

    await waitFor(() => {
      expect(mockSendMessage).toHaveBeenCalledWith(
        "host-1",
        "Hello host",
        [],
        expect.objectContaining({
          bookingId: "booking-1",
          propertyId: "property-1",
          hostId: "host-1",
          guestId: "guest-1",
          platform: "DOMITS",
        })
      );
    });
  });

  test("optimistic outgoing message shows pending status before the server responds", async () => {
    let resolveSend;
    mockSendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        })
    );

    renderChatScreen();
    typeAndSend("Hello host");

    await waitFor(() => {
      expect(screen.getByText("…", { selector: ".message-status", exact: true })).toBeInTheDocument();
    });

    resolveSend({ success: true, saved: { id: "message-1", threadId: "thread-1", deliveryStatus: "sent" } });

    await waitFor(() => {
      expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
    });
  });

  test("preserves the deliveryStatus returned by the send response", async () => {
    mockSendMessage.mockResolvedValue({
      success: true,
      saved: { id: "message-1", threadId: "thread-1", deliveryStatus: "sent" },
    });

    renderChatScreen();
    typeAndSend("Hello host");

    await waitFor(() => {
      expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
    });
  });

  test("keeps a message the server saved as failed and marks it as failed", async () => {
    mockSendMessage.mockResolvedValue({
      success: false,
      error: "UnifiedMessaging /send failed: 502",
      saved: { id: "message-1", threadId: "thread-1", deliveryStatus: "failed" },
    });

    renderChatScreen();
    typeAndSend("Hello host");

    await waitFor(() => {
      expect(screen.getByText("!", { selector: ".message-status", exact: true })).toBeInTheDocument();
    });
    expect(screen.getByText("Hello host", { selector: ".message-text" })).toBeInTheDocument();
    expect(screen.getByTestId("message-toast")).toBeInTheDocument();
  });

  test("keeps a message the server did not save as failed instead of removing it", async () => {
    mockSendMessage.mockResolvedValue({ success: false, error: "network error" });

    renderChatScreen();
    typeAndSend("Hello host");

    await waitFor(() => {
      expect(screen.getByTestId("message-toast")).toBeInTheDocument();
    });
    expect(screen.getByText("Hello host", { selector: ".message-text" })).toBeInTheDocument();
    expect(screen.getByText("!", { selector: ".message-status", exact: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  describe("retry of a failed reply", () => {
    const failedHistoryMessage = {
      id: "message-1",
      userId: "host-1",
      senderId: "host-1",
      recipientId: "guest-1",
      threadId: "thread-1",
      text: "Hello guest",
      content: "Hello guest",
      createdAt: "2026-01-01T10:00:00.000Z",
      deliveryStatus: "failed",
      platform: "CHANNEX",
    };

    const renderHostThread = () => {
      mockMessagesByThread = { "thread-1": [failedHistoryMessage] };
      return render(
        <ChatScreen
          userId="host-1"
          contactId="guest-1"
          contactName="Guest"
          threadId="thread-1"
          platform="CHANNEX"
          dashboardType="host"
          capabilities={getMessageCapabilities("host")}
        />
      );
    };

    test("offers Retry on a failed message loaded from history", () => {
      renderHostThread();

      expect(screen.getByText("!", { selector: ".message-status", exact: true })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    });

    test("retries the saved message by id and shows it as sent without sending a new one", async () => {
      mockRetryMessage.mockResolvedValue({ success: true, saved: { id: "message-1", deliveryStatus: "sent" } });
      renderHostThread();

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
      });
      expect(mockRetryMessage).toHaveBeenCalledWith("message-1");
      expect(mockSendMessage).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
      expect(screen.getAllByText("Hello guest", { selector: ".message-text" })).toHaveLength(1);
    });

    test("shows failed again with the toast when the retry fails", async () => {
      mockRetryMessage.mockResolvedValue({
        success: false,
        error: "UnifiedMessaging /send failed: 502",
        saved: { id: "message-1", deliveryStatus: "failed" },
      });
      renderHostThread();

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByTestId("message-toast")).toBeInTheDocument();
      });
      expect(screen.getByText("!", { selector: ".message-status", exact: true })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Retry" })).not.toBeDisabled();
    });

    test("shows pending with a disabled button while the retry runs and sends once on a double click", async () => {
      let resolveRetry;
      mockRetryMessage.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          })
      );
      renderHostThread();

      const button = screen.getByRole("button", { name: "Retry" });
      fireEvent.click(button);
      fireEvent.click(button);

      await waitFor(() => {
        expect(screen.getByText("…", { selector: ".message-status", exact: true })).toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
      expect(mockRetryMessage).toHaveBeenCalledTimes(1);

      resolveRetry({ success: true, saved: { id: "message-1", deliveryStatus: "sent" } });
      await waitFor(() => {
        expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
      });
    });

    test("hides an unsent failed message in another conversation and still retries it to the original guest", async () => {
      mockSendMessage
        .mockResolvedValueOnce({ success: false, error: "network error" })
        .mockResolvedValueOnce({ success: true, saved: { id: "message-2", deliveryStatus: "sent" } });
      const screenProps = {
        userId: "host-1",
        contactName: "Guest",
        dashboardType: "host",
        capabilities: getMessageCapabilities("host"),
      };
      const { rerender } = render(<ChatScreen {...screenProps} contactId="guest-a" />);
      typeAndSend("Hello guest A");
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
      });

      rerender(<ChatScreen {...screenProps} contactId="guest-b" />);

      expect(screen.queryByText("Hello guest A", { selector: ".message-text" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

      rerender(<ChatScreen {...screenProps} contactId="guest-a" />);
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
      });
      expect(mockSendMessage.mock.calls[1][0]).toBe("guest-a");
    });

    test("sends a message that was never saved as a new message and replaces the failed one", async () => {
      mockSendMessage
        .mockResolvedValueOnce({ success: false, error: "network error" })
        .mockResolvedValueOnce({
          success: true,
          saved: { id: "message-2", threadId: "thread-1", deliveryStatus: "sent" },
        });
      renderChatScreen();
      typeAndSend("Hello host");
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
      });
      expect(mockRetryMessage).not.toHaveBeenCalled();
      expect(mockSendMessage).toHaveBeenCalledTimes(2);
      expect(mockSendMessage.mock.calls[1].slice(0, 3)).toEqual(mockSendMessage.mock.calls[0].slice(0, 3));
      expect(screen.getAllByText("Hello host", { selector: ".message-text" })).toHaveLength(1);
    });
  });

  describe("sender roles", () => {
    const sentOptions = (callIndex = 0) => mockSendMessage.mock.calls[callIndex][3];

    test.each([
      ["a host-dashboard user who is the guest of the thread", "host", "guest-1", "host-1"],
      ["a host-dashboard user who is the host of the thread", "host", "host-1", "guest-1"],
      ["a guest-dashboard user", "guest", "guest-1", "host-1"],
    ])("leaves the roles to the thread for %s", async (_label, dashboardType, userId, contactId) => {
      renderChatScreen({
        dashboardType,
        userId,
        contactId,
        threadId: "thread-1",
        capabilities: getMessageCapabilities(dashboardType),
      });

      typeAndSend("Hello");

      await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
      expect(sentOptions()).toEqual(expect.objectContaining({ threadId: "thread-1", hostId: null, guestId: null }));
    });

    test("sends the roles from the dashboard for a new chat without a thread", async () => {
      renderChatScreen({
        dashboardType: "host",
        userId: "host-1",
        contactId: "guest-1",
        capabilities: getMessageCapabilities("host"),
      });

      typeAndSend("Hello");

      await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
      expect(sentOptions()).toEqual(expect.objectContaining({ hostId: "host-1", guestId: "guest-1" }));
    });

    test("resends an unsaved message in a thread with the roles left to the thread", async () => {
      mockSendMessage
        .mockResolvedValueOnce({ success: false, error: "network error" })
        .mockResolvedValueOnce({ success: true, saved: { id: "message-2", threadId: "thread-1" } });
      renderChatScreen({
        dashboardType: "host",
        userId: "guest-1",
        contactId: "host-1",
        threadId: "thread-1",
        capabilities: getMessageCapabilities("host"),
      });
      typeAndSend("Hello");
      const retryButton = await screen.findByRole("button", { name: "Retry" });

      fireEvent.click(retryButton);

      await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(2));
      expect(sentOptions(1)).toEqual(expect.objectContaining({ hostId: null, guestId: null }));
    });
  });

  describe("attach button per channel", () => {
    const hostChat = ({ platform = "DOMITS", contactId = "guest-1", threadId = "thread-1", ...props } = {}) => (
      <ChatScreen
        userId="host-1"
        contactId={contactId}
        contactName="Guest"
        propertyId="property-1"
        threadId={threadId}
        platform={platform}
        dashboardType="host"
        capabilities={getMessageCapabilities("host")}
        {...props}
      />
    );
    const renderHostChat = (platform) => render(hostChat({ platform }));

    const whatsAppMessage = {
      id: "whatsapp-1",
      threadId: "thread-1",
      userId: "guest-1",
      recipientId: "host-1",
      text: "What time can we check in?",
      createdAt: "2026-12-14T10:00:00.000Z",
      metadata: { channel: "WHATSAPP", whatsappNumber: "31612345678" },
    };
    const domitsMessage = {
      ...whatsAppMessage,
      id: "domits-1",
      text: "Thank you!",
      metadata: { isAutomated: false },
    };
    const emailMessage = {
      ...whatsAppMessage,
      id: "email-1",
      text: "Is there parking?",
      metadata: { channel: "EMAIL" },
    };
    const channelLabels = () => screen.queryAllByText(/./, { selector: ".message-channel" });

    test("labels only the WhatsApp and email messages in a booking conversation", () => {
      mockMessagesByThread = { "thread-1": [whatsAppMessage, emailMessage, domitsMessage] };
      renderHostChat("DOMITS");

      expect(screen.getByText("Thank you!")).toBeInTheDocument();
      const [whatsAppLabel, emailLabel, ...others] = channelLabels();
      expect(whatsAppLabel).toHaveTextContent(/^WhatsApp$/);
      expect(whatsAppLabel.closest(".chat-message")).toHaveTextContent("What time can we check in?");
      expect(emailLabel).toHaveTextContent(/^Email$/);
      expect(emailLabel.closest(".chat-message")).toHaveTextContent("Is there parking?");
      expect(others).toEqual([]);
    });

    test.each([
      ["sent on WhatsApp", { channel: "WHATSAPP", whatsappNumber: "31612345678" }, 1],
      ["sent on Domits", { isAutomated: false }, 0],
    ])("labels the host's reply right after it was %s", async (_label, metadata, labelCount) => {
      mockSendMessage.mockResolvedValue({
        success: true,
        saved: {
          id: "reply-1",
          threadId: "thread-1",
          deliveryStatus: "sent",
          metadata: JSON.stringify(metadata),
        },
      });
      renderHostChat("DOMITS");
      typeAndSend("From 15:00.");

      expect(await screen.findByText("✓", { selector: ".message-status" })).toBeInTheDocument();
      expect(channelLabels()).toHaveLength(labelCount);
    });

    describe("note that the reply only goes on Domits", () => {
      const HOUR = 60 * 60 * 1000;
      const fromGuest = (hoursAgo) => ({
        ...whatsAppMessage,
        direction: "INBOUND",
        externalSenderType: "GUEST",
        createdAt: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
      });
      const note = () => screen.queryByText(/only gets your reply on Domits/);

      test.each([
        ["WhatsApp is not connected", 1, false, /WhatsApp is not connected/],
        ["the guest's message is more than 24 hours old", 25, true, /more than 24 hours old/],
      ])("shows when %s", (_label, hoursAgo, isWhatsAppConnected, text) => {
        mockMessagesByThread = { "thread-1": [fromGuest(hoursAgo)] };
        render(hostChat({ isWhatsAppConnected }));

        expect(note()).toHaveTextContent(text);
      });

      test.each([
        ["the reply goes on WhatsApp", { isWhatsAppConnected: true }],
        ["it is not known whether WhatsApp is connected", {}],
        ["it is a separate WhatsApp thread", { platform: "WHATSAPP", isWhatsAppConnected: false }],
        ["a guest has the chat open", { dashboardType: "guest", isWhatsAppConnected: false }],
      ])("does not show when %s", (_label, props) => {
        mockMessagesByThread = { "thread-1": [fromGuest(1)] };
        render(hostChat(props));

        expect(screen.getByText("What time can we check in?")).toBeInTheDocument();
        expect(note()).not.toBeInTheDocument();
      });
    });

    test("does not label each message in a separate WhatsApp thread, because the contact already has the label", () => {
      mockMessagesByThread = { "thread-1": [whatsAppMessage] };
      renderHostChat("WHATSAPP");

      expect(screen.getByText("What time can we check in?")).toBeInTheDocument();
      expect(channelLabels()).toHaveLength(0);
    });

    test("starts a fresh uploader when the host opens another thread", () => {
      const { rerender } = render(hostChat());
      fireEvent.click(screen.getByRole("button", { name: "Start upload" }));
      expect(screen.getByText("Uploader busy")).toBeInTheDocument();

      rerender(hostChat({ contactId: "guest-2", threadId: "thread-2" }));

      expect(screen.queryByText("Uploader busy")).not.toBeInTheDocument();
    });

    test("drops an unsent attachment, but keeps the typed text, when the host opens another thread", () => {
      const { rerender } = render(hostChat());

      fireEvent.click(screen.getByRole("button", { name: "Attach" }));
      fireEvent.change(screen.getByPlaceholderText("Type a message"), { target: { value: "Draft reply" } });
      expect(screen.getByRole("listitem", { name: "photo.jpg" })).toBeInTheDocument();

      rerender(hostChat({ platform: "CHANNEX", contactId: "guest-2", threadId: "thread-2" }));

      expect(screen.queryByRole("list", { name: "Attachments" })).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText("Type a message")).toHaveValue("Draft reply");
    });

    test("does not offer attachments on a Channex thread, which only supports text replies", () => {
      renderHostChat("CHANNEX");

      expect(screen.queryByRole("button", { name: "Attach" })).not.toBeInTheDocument();
    });

    test("does not offer attachments when the capability is missing", () => {
      render(
        <ChatScreen
          userId="host-1"
          contactId="guest-1"
          contactName="Guest"
          propertyId="property-1"
          threadId="thread-1"
          platform="DOMITS"
          dashboardType="host"
          capabilities={{ ...getMessageCapabilities("host"), canUseAttachments: false }}
        />
      );

      expect(screen.queryByRole("button", { name: "Attach" })).not.toBeInTheDocument();
    });

    test("places the attach button in the message row, left of the text field", () => {
      renderHostChat("DOMITS");

      const row = screen.getByPlaceholderText("Type a message").closest(".message-input-wrapper");
      const attach = within(row).getByRole("button", { name: "Attach" });

      expect(attach.compareDocumentPosition(screen.getByPlaceholderText("Type a message"))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    });

    test("removes the failure toast when it asks to close and shows it again on the next failure", () => {
      renderHostChat("DOMITS");

      fireEvent.click(screen.getByRole("button", { name: "Fail upload" }));
      fireEvent.click(screen.getByRole("button", { name: "Close toast" }));
      expect(screen.queryByTestId("message-toast")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Fail upload" }));
      expect(screen.getByTestId("message-toast")).toBeInTheDocument();
    });

    test("tells the host when an upload fails", () => {
      renderHostChat("DOMITS");

      fireEvent.click(screen.getByRole("button", { name: "Fail upload" }));

      expect(screen.getByTestId("message-toast")).toHaveTextContent("Attachment failed to upload");
    });

    test("still offers attachments on a Domits thread", () => {
      renderHostChat("DOMITS");

      expect(screen.getByRole("button", { name: "Attach" })).toBeInTheDocument();
    });
  });

  describe("attachment chips", () => {
    const renderHostChat = () =>
      render(
        <ChatScreen
          userId="host-1"
          contactId="guest-1"
          contactName="Guest"
          propertyId="property-1"
          threadId="thread-1"
          platform="DOMITS"
          dashboardType="host"
          capabilities={getMessageCapabilities("host")}
        />
      );
    const attach = (name) => fireEvent.click(screen.getByRole("button", { name }));
    const chip = (name) => screen.getByRole("listitem", { name });

    test("shows the thumbnail of an image attachment", () => {
      renderHostChat();

      attach("Attach");

      expect(within(chip("photo.jpg")).getByRole("img", { name: "photo.jpg" })).toHaveAttribute(
        "src",
        "https://example.com/photo.jpg"
      );
    });

    test("shows the file name and no image for a PDF attachment", () => {
      renderHostChat();

      attach("Attach PDF");

      expect(within(chip("lease.pdf")).getByText("lease.pdf")).toBeInTheDocument();
      expect(chip("lease.pdf").querySelector("img")).toBeNull();
    });

    test("falls back to the file name when the image cannot be loaded", () => {
      renderHostChat();
      attach("Attach");

      fireEvent.error(within(chip("photo.jpg")).getByRole("img", { name: "photo.jpg" }));

      expect(chip("photo.jpg").querySelector("img")).toBeNull();
      expect(within(chip("photo.jpg")).getByText("photo.jpg")).toBeInTheDocument();
    });

    test("gives the list and every chip an accessible name and a remove button", () => {
      renderHostChat();
      attach("Attach");
      attach("Attach PDF");

      const list = screen.getByRole("list", { name: "Attachments" });

      expect(within(list).getAllByRole("listitem")).toHaveLength(2);
      expect(within(chip("photo.jpg")).getByRole("button", { name: "Remove attachment" })).toBeInTheDocument();
      expect(within(chip("lease.pdf")).getByRole("button", { name: "Remove attachment" })).toBeInTheDocument();
    });

    test("removes only the attachment whose remove button was clicked", () => {
      renderHostChat();
      attach("Attach");
      attach("Attach PDF");

      fireEvent.click(within(chip("lease.pdf")).getByRole("button", { name: "Remove attachment" }));

      expect(screen.queryByRole("listitem", { name: "lease.pdf" })).not.toBeInTheDocument();
      expect(chip("photo.jpg")).toBeInTheDocument();
    });

    test("sends the remaining attachment urls and then clears the chips", async () => {
      renderHostChat();
      attach("Attach");
      attach("Attach PDF");
      fireEvent.click(within(chip("lease.pdf")).getByRole("button", { name: "Remove attachment" }));

      fireEvent.change(screen.getByPlaceholderText("Type a message"), { target: { value: "See photo" } });
      fireEvent.click(screen.getByTitle("Send"));

      await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
      expect(mockSendMessage.mock.calls[0][2]).toEqual(["https://example.com/photo.jpg"]);
      await waitFor(() => expect(screen.queryByRole("list", { name: "Attachments" })).not.toBeInTheDocument());
    });

    describe("preview popover", () => {
      const openPreview = () => fireEvent.click(screen.getByRole("button", { name: "Preview photo.jpg" }));

      test("lists only the image attachments", () => {
        renderHostChat();
        attach("Attach");
        attach("Attach PDF");

        openPreview();

        const dialog = screen.getByRole("dialog", { name: "Attachment previews" });
        expect(within(dialog).getAllByRole("img")).toHaveLength(1);
        expect(within(dialog).getByRole("img", { name: "photo.jpg" })).toBeInTheDocument();
      });

      test("closes with its close button", () => {
        renderHostChat();
        attach("Attach");
        openPreview();

        fireEvent.click(screen.getByRole("button", { name: "Close attachment previews" }));

        expect(screen.queryByRole("dialog", { name: "Attachment previews" })).not.toBeInTheDocument();
      });

      test("closes with the Escape key", () => {
        renderHostChat();
        attach("Attach");
        openPreview();

        fireEvent.keyDown(document, { key: "Escape" });

        expect(screen.queryByRole("dialog", { name: "Attachment previews" })).not.toBeInTheDocument();
      });

      test("offers no preview for a PDF", () => {
        renderHostChat();
        attach("Attach PDF");

        expect(screen.queryByRole("button", { name: /^Preview/ })).not.toBeInTheDocument();
      });
    });

    describe("local previews", () => {
      const originalRevokeObjectURL = URL.revokeObjectURL;
      const hostChat = (threadId = "thread-1") => (
        <ChatScreen
          userId="host-1"
          contactId="guest-1"
          contactName="Guest"
          propertyId="property-1"
          threadId={threadId}
          platform="DOMITS"
          dashboardType="host"
          capabilities={getMessageCapabilities("host")}
        />
      );

      beforeEach(() => {
        URL.revokeObjectURL = jest.fn();
      });

      afterEach(() => {
        cleanup();
        URL.revokeObjectURL = originalRevokeObjectURL;
      });

      test("shows the local preview in the chip thumbnail", () => {
        renderHostChat();

        attach("Attach with preview");

        expect(within(chip("photo.jpg")).getByRole("img", { name: "photo.jpg" })).toHaveAttribute(
          "src",
          "blob:photo-preview"
        );
      });

      test("shows the local preview in the preview card", () => {
        renderHostChat();
        attach("Attach with preview");

        fireEvent.click(screen.getByRole("button", { name: "Preview photo.jpg" }));

        const dialog = screen.getByRole("dialog", { name: "Attachment previews" });
        expect(within(dialog).getByRole("img", { name: "photo.jpg" })).toHaveAttribute("src", "blob:photo-preview");
      });

      test("sends only the uploaded url, never the local preview", async () => {
        renderHostChat();
        attach("Attach with preview");

        fireEvent.change(screen.getByPlaceholderText("Type a message"), { target: { value: "See photo" } });
        fireEvent.click(screen.getByTitle("Send"));

        await waitFor(() => expect(mockSendMessage).toHaveBeenCalledTimes(1));
        expect(mockSendMessage.mock.calls[0][2]).toEqual(["https://example.com/photo.jpg"]);
      });

      test("revokes the preview of the chip that is removed and keeps the other one", () => {
        renderHostChat();
        attach("Attach with preview");
        attach("Attach second with preview");

        fireEvent.click(within(chip("second.jpg")).getByRole("button", { name: "Remove attachment" }));

        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:second-preview");
      });

      test("revokes nothing when a chip without a preview is removed", () => {
        renderHostChat();
        attach("Attach PDF");

        fireEvent.click(within(chip("lease.pdf")).getByRole("button", { name: "Remove attachment" }));

        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      });

      test("revokes the previews of the chips when the host opens another thread", () => {
        const { rerender } = render(hostChat());
        attach("Attach with preview");
        attach("Attach second with preview");

        rerender(hostChat("thread-2"));

        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:second-preview");
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
      });

      test("revokes the previews of the chips when the chat is closed", () => {
        const { unmount } = render(hostChat());
        attach("Attach with preview");

        unmount();

        expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
      });

      describe("after the message is sent", () => {
        const SIGNED_PHOTO = "https://signed.example.com/photo.jpg?X-Amz-Signature=abc";
        const savedWithSignedUrl = (patch = {}) => ({
          success: true,
          saved: {
            id: "message-1",
            threadId: "thread-1",
            deliveryStatus: "sent",
            attachments: [{ url: SIGNED_PHOTO, type: "image", name: "photo.jpg" }],
            ...patch,
          },
        });
        const sendWithPreview = () => {
          attach("Attach with preview");
          fireEvent.change(screen.getByPlaceholderText("Type a message"), { target: { value: "See photo" } });
          fireEvent.click(screen.getByTitle("Send"));
        };
        const pendingSend = () => {
          const control = {};
          mockSendMessage.mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                control.resolve = resolve;
              })
          );
          return control;
        };
        const sentImage = () => screen.getByAltText("Attachment");

        test("shows the local preview in the sent message while the server answers, and sends the uploaded url", async () => {
          pendingSend();
          renderHostChat();

          sendWithPreview();

          await waitFor(() => expect(sentImage()).toHaveAttribute("src", "blob:photo-preview"));
          expect(mockSendMessage.mock.calls[0][2]).toEqual(["https://example.com/photo.jpg"]);
          expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        });

        test("clears the chips without revoking the preview the sent message still shows", async () => {
          const send = pendingSend();
          renderHostChat();
          sendWithPreview();
          await waitFor(() => expect(sentImage()).toBeInTheDocument());

          await act(async () =>
            send.resolve({ success: true, saved: { id: "message-1", threadId: "thread-1", deliveryStatus: "sent" } })
          );

          await waitFor(() => expect(screen.queryByRole("list", { name: "Attachments" })).not.toBeInTheDocument());
          expect(sentImage()).toHaveAttribute("src", "blob:photo-preview");
          expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        });

        test("switches to the signed url from the send response and revokes the local preview", async () => {
          const send = pendingSend();
          renderHostChat();
          sendWithPreview();
          await waitFor(() => expect(sentImage()).toHaveAttribute("src", "blob:photo-preview"));

          await act(async () => send.resolve(savedWithSignedUrl()));

          await waitFor(() => expect(sentImage()).toHaveAttribute("src", SIGNED_PHOTO));
          expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
          expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
        });

        test("reads signed urls that the response returns as a JSON string", async () => {
          const send = pendingSend();
          renderHostChat();
          sendWithPreview();
          await waitFor(() => expect(sentImage()).toBeInTheDocument());

          await act(async () =>
            send.resolve(
              savedWithSignedUrl({ attachments: JSON.stringify([{ url: SIGNED_PHOTO, type: "image", name: null }]) })
            )
          );

          await waitFor(() => expect(sentImage()).toHaveAttribute("src", SIGNED_PHOTO));
        });

        test("keeps the local preview and does not revoke it when the response has no attachments", async () => {
          const send = pendingSend();
          renderHostChat();
          sendWithPreview();
          await waitFor(() => expect(sentImage()).toBeInTheDocument());

          await act(async () =>
            send.resolve({ success: true, saved: { id: "message-1", threadId: "thread-1", deliveryStatus: "sent" } })
          );

          expect(await screen.findByText("✓", { selector: ".message-status", exact: true })).toBeInTheDocument();
          expect(sentImage()).toHaveAttribute("src", "blob:photo-preview");
          expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        });

        test("keeps the local preview of a message that failed and resends only the uploaded url", async () => {
          mockSendMessage
            .mockResolvedValueOnce({ success: false, error: "network error" })
            .mockResolvedValueOnce(savedWithSignedUrl());
          renderHostChat();

          sendWithPreview();
          expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();
          expect(sentImage()).toHaveAttribute("src", "blob:photo-preview");
          expect(URL.revokeObjectURL).not.toHaveBeenCalled();

          fireEvent.click(screen.getByRole("button", { name: "Retry" }));

          await waitFor(() => expect(sentImage()).toHaveAttribute("src", SIGNED_PHOTO));
          expect(mockSendMessage.mock.calls[1][2]).toEqual(["https://example.com/photo.jpg"]);
          expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
          expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
        });

        test("revokes the local preview of a message that never got a signed url when the chat closes", async () => {
          mockSendMessage.mockResolvedValueOnce({ success: false, error: "network error" });
          const { unmount } = render(hostChat());
          sendWithPreview();
          expect(await screen.findByRole("button", { name: "Retry" })).toBeInTheDocument();

          unmount();

          expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
          expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
        });
      });
    });
  });

  describe("attachment images that fail to load", () => {
    const withImage = (url) => ({
      id: "message-9",
      threadId: "thread-1",
      userId: "guest-1",
      senderId: "guest-1",
      recipientId: "host-1",
      text: "See photo",
      createdAt: "2026-01-01T10:00:00.000Z",
      fileUrls: [url],
    });
    const renderChat = () =>
      render(
        <ChatScreen
          userId="host-1"
          contactId="guest-1"
          contactName="Guest"
          propertyId="property-1"
          threadId="thread-1"
          platform="DOMITS"
          dashboardType="host"
          capabilities={getMessageCapabilities("host")}
        />
      );

    test("asks the hook to refresh the thread for the message of the image", () => {
      mockMessagesByThread = { "thread-1": [withImage("https://signed.example.com/photo.jpg?X-Amz-Signature=old")] };
      renderChat();

      fireEvent.error(screen.getByAltText("Attachment"));

      expect(mockRefreshAttachments).toHaveBeenCalledTimes(1);
      expect(mockRefreshAttachments).toHaveBeenCalledWith("guest-1", "thread-1", "message-9");
    });

    test("does not refresh the thread for a local preview that fails", () => {
      mockMessagesByThread = { "thread-1": [withImage("blob:photo-preview")] };
      renderChat();

      fireEvent.error(screen.getByAltText("Attachment"));

      expect(mockRefreshAttachments).not.toHaveBeenCalled();
    });
  });
});
