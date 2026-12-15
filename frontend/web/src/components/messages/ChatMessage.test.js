/**
 * @jest-environment jsdom
 */

import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import ChatMessage from "./ChatMessage";

jest.mock("./domits-logo.jpg", () => "domits-logo.jpg");

const baseMessage = {
  userId: "host-1",
  text: "Hello",
  createdAt: "2026-01-01T10:00:00.000Z",
};

describe("ChatMessage delivery status indicator", () => {
  test.each([
    ["pending", "…"],
    ["sent", "✓"],
    ["delivered", "✓✓"],
    ["failed", "!"],
  ])("renders %s deliveryStatus correctly", (deliveryStatus, expectedText) => {
    render(<ChatMessage message={{ ...baseMessage, deliveryStatus }} userId="host-1" />);
    expect(screen.getByText(expectedText, { selector: ".message-status", exact: true })).toBeInTheDocument();
  });

  test.each([undefined, "unknown"])(
    "renders no status indicator for missing or unsupported deliveryStatus: %s",
    (deliveryStatus) => {
      render(<ChatMessage message={{ ...baseMessage, deliveryStatus }} userId="host-1" />);
      expect(screen.queryByText(() => true, { selector: ".message-status" })).not.toBeInTheDocument();
    }
  );

  test("does not render a status indicator for incoming messages", () => {
    render(
      <ChatMessage message={{ ...baseMessage, userId: "guest-1", deliveryStatus: "delivered" }} userId="host-1" />
    );
    expect(screen.queryByText(() => true, { selector: ".message-status" })).not.toBeInTheDocument();
  });
});

describe("ChatMessage create task button", () => {
  const renderIncoming = (patch = {}, props = {}) => {
    const onCreateTask = jest.fn();
    const message = { ...baseMessage, id: "message-1", userId: "guest-9", text: "Could we get a baby cot?", ...patch };
    render(<ChatMessage message={message} userId="host-1" onCreateTask={onCreateTask} {...props} />);
    return { onCreateTask, message };
  };

  const getButton = () => screen.queryByRole("button", { name: "Create task from this message" });

  test("offers the message as a task and hands the message over when it is clicked", () => {
    const { onCreateTask, message } = renderIncoming();

    fireEvent.click(getButton());

    expect(onCreateTask).toHaveBeenCalledTimes(1);
    expect(onCreateTask).toHaveBeenCalledWith(message);
  });

  test("is not offered on a message the host sent", () => {
    renderIncoming({ userId: "host-1" });

    expect(getButton()).not.toBeInTheDocument();
  });

  test("is not offered on an automated message", () => {
    renderIncoming({ isAutomated: true, messageType: "booking_confirmation" });

    expect(getButton()).not.toBeInTheDocument();
  });

  test("is not offered on a message without text", () => {
    renderIncoming({ text: "", fileUrls: ["https://example.com/photo.jpg"] });

    expect(getButton()).not.toBeInTheDocument();
  });

  test("is not offered when nothing handles it", () => {
    renderIncoming({}, { onCreateTask: undefined });

    expect(getButton()).not.toBeInTheDocument();
  });
});

describe("ChatMessage channel label", () => {
  test.each([
    ["a guest message", "guest-1"],
    ["a host reply", "host-1"],
  ])("shows the channel on %s", (_label, senderId) => {
    render(<ChatMessage message={{ ...baseMessage, userId: senderId }} userId="host-1" channelLabel="WhatsApp" />);
    expect(screen.getByText("WhatsApp", { selector: ".message-channel" })).toBeInTheDocument();
  });

  test("shows no label without a channel", () => {
    render(<ChatMessage message={baseMessage} userId="host-1" />);
    expect(screen.queryByText(() => true, { selector: ".message-channel" })).not.toBeInTheDocument();
  });
});

describe("ChatMessage retry button", () => {
  const renderMessage = (patch = {}, props = {}) => {
    const onRetry = jest.fn();
    const message = { ...baseMessage, id: "message-1", deliveryStatus: "failed", ...patch };
    render(<ChatMessage message={message} userId="host-1" onRetry={onRetry} {...props} />);
    return { onRetry, message };
  };

  test("shows Retry next to the failed indicator of an outgoing message and reports the click", () => {
    const { onRetry, message } = renderMessage();

    expect(screen.getByText("!", { selector: ".message-status", exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(onRetry).toHaveBeenCalledWith(message);
  });

  test.each(["pending", "sent", "delivered", undefined])("shows no Retry for an outgoing %s message", (status) => {
    renderMessage({ deliveryStatus: status });

    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  test("shows no Retry for a failed incoming message", () => {
    renderMessage({ userId: "guest-1" });

    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  test("shows no Retry when the parent offers no retry handler", () => {
    render(<ChatMessage message={{ ...baseMessage, deliveryStatus: "failed" }} userId="host-1" />);

    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  test("while retrying, shows pending and a disabled Retry button", () => {
    const { onRetry } = renderMessage({}, { isRetrying: true });

    expect(screen.getByText("…", { selector: ".message-status", exact: true })).toBeInTheDocument();
    expect(screen.queryByText("!", { selector: ".message-status", exact: true })).not.toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Retry" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });
});

describe("ChatMessage attachment load errors", () => {
  const renderWithImage = (url, props = {}) => {
    const message = { ...baseMessage, id: "message-1", fileUrls: [url] };
    render(<ChatMessage message={message} userId="host-1" {...props} />);
    return message;
  };

  test("reports the message when an attachment image fails to load", () => {
    const onAttachmentError = jest.fn();
    const message = renderWithImage("https://signed.example.com/photo.jpg?X-Amz-Signature=abc", { onAttachmentError });

    fireEvent.error(screen.getByAltText("Attachment"));

    expect(onAttachmentError).toHaveBeenCalledTimes(1);
    expect(onAttachmentError).toHaveBeenCalledWith(message);
  });

  test("does not report a local preview that fails to load", () => {
    const onAttachmentError = jest.fn();
    renderWithImage("blob:photo-preview", { onAttachmentError });

    fireEvent.error(screen.getByAltText("Attachment"));

    expect(onAttachmentError).not.toHaveBeenCalled();
  });

  test("shows a failed image without a handler and without an error", () => {
    renderWithImage("https://signed.example.com/photo.jpg?X-Amz-Signature=abc");

    expect(() => fireEvent.error(screen.getByAltText("Attachment"))).not.toThrow();
  });
});
