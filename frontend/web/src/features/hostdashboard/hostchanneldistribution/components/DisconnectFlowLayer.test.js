import React from "react";
import { render, screen } from "@testing-library/react";
import DisconnectFlowLayer from "./DisconnectFlowLayer";
import { DISCONNECT_STEP } from "../hooks/useDisconnectFlow";

const renderLayer = (channel) =>
  render(
    <DisconnectFlowLayer
      disconnectFlow={{
        step: DISCONNECT_STEP.CONFIRM,
        errorMessage: "",
        platform: { otaCode: "Vrbo", name: "Vrbo" },
        channel,
        confirm: jest.fn(),
        cancel: jest.fn(),
      }}
    />
  );

describe("DisconnectFlowLayer", () => {
  test("hands the channel's label and attentionReason to the confirm", () => {
    renderLayer({ label: "NEEDS_ATTENTION", attentionReason: "DISCONNECTED_OUTSIDE_DOMITS" });

    expect(screen.getByRole("dialog", { name: "Vrbo was switched off outside Domits" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  test("a channel with another reason gets the normal confirm", () => {
    renderLayer({ label: "NEEDS_ATTENTION", attentionReason: "DISCONNECT_FAILED" });

    expect(screen.getByRole("dialog", { name: "Turn off Vrbo?" })).toBeInTheDocument();
  });
});
