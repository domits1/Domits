import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlatformCard from "./PlatformCard";

const PLATFORM = { otaCode: "BookingCom", name: "Booking.com" };
const state = (overrides = {}) => ({
  label: "Live",
  tone: "success",
  switchOn: true,
  switchDisabled: false,
  note: null,
  ...overrides,
});

describe("PlatformCard", () => {
  test("shows the platform name, the badge and the switch state", () => {
    render(<PlatformCard platform={PLATFORM} state={state()} onToggle={jest.fn()} />);

    expect(screen.getByText("Booking.com")).toBeInTheDocument();
    expect(screen.getByText("Live")).toHaveClass("chdist-badge--success");
    expect(screen.getByRole("switch", { name: "Booking.com distribution" })).toBeChecked();
  });

  test.each([
    ["success", "chdist-badge--success"],
    ["error", "chdist-badge--error"],
    ["pending", "chdist-badge--pending"],
    ["neutral", "chdist-badge--neutral"],
  ])("gives the %s tone its own badge class", (tone, className) => {
    render(<PlatformCard platform={PLATFORM} state={state({ label: "Label", tone })} onToggle={jest.fn()} />);

    expect(screen.getByText("Label")).toHaveClass(className);
  });

  test("renders an off switch", () => {
    render(<PlatformCard platform={PLATFORM} state={state({ switchOn: false })} onToggle={jest.fn()} />);

    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  test("shows the note when there is one, and nothing when there is none", () => {
    const { rerender } = render(
      <PlatformCard
        platform={PLATFORM}
        state={state({ tone: "error", note: "Close your dates yourself." })}
        onToggle={jest.fn()}
      />
    );
    expect(screen.getByText("Close your dates yourself.")).toBeInTheDocument();

    rerender(<PlatformCard platform={PLATFORM} state={state()} onToggle={jest.fn()} />);
    expect(screen.queryByText("Close your dates yourself.")).not.toBeInTheDocument();
  });

  describe("the platform's own note", () => {
    const VRBO = {
      otaCode: "Vrbo",
      name: "Vrbo",
      note: "Existing Vrbo bookings are not imported; only new bookings come in.",
    };

    test("shows it on a card whose platform has one", () => {
      render(<PlatformCard platform={VRBO} state={state()} onToggle={jest.fn()} />);

      expect(screen.getByText(VRBO.note)).toBeInTheDocument();
    });

    test("shows nothing for a platform without one", () => {
      render(<PlatformCard platform={PLATFORM} state={state()} onToggle={jest.fn()} />);

      expect(screen.queryByText(VRBO.note)).not.toBeInTheDocument();
    });

    test("shows it next to the state's note without replacing either", () => {
      render(
        <PlatformCard
          platform={VRBO}
          state={state({ tone: "error", note: "Something needs your attention on Vrbo." })}
          onToggle={jest.fn()}
        />
      );

      expect(screen.getByText("Something needs your attention on Vrbo.")).toBeInTheDocument();
      expect(screen.getByText(VRBO.note)).toBeInTheDocument();
    });
  });

  test("disables the switch when the state locks it", () => {
    render(<PlatformCard platform={PLATFORM} state={state({ switchDisabled: true })} onToggle={jest.fn()} />);

    expect(screen.getByRole("switch")).toBeDisabled();
  });

  test("disables the switch when no toggle handler is given, so it never looks usable while it does nothing", () => {
    render(<PlatformCard platform={PLATFORM} state={state()} />);

    expect(screen.getByRole("switch")).toBeDisabled();
  });

  test("reports the requested direction with the OTA code when the host flips the switch", async () => {
    const user = userEvent.setup();
    const onToggle = jest.fn();
    const { rerender } = render(
      <PlatformCard platform={PLATFORM} state={state({ switchOn: false })} onToggle={onToggle} />
    );

    await user.click(screen.getByRole("switch"));
    expect(onToggle).toHaveBeenLastCalledWith({ otaCode: "BookingCom", turnOn: true });

    rerender(<PlatformCard platform={PLATFORM} state={state({ switchOn: true })} onToggle={onToggle} turnOffEnabled />);
    await user.click(screen.getByRole("switch"));
    expect(onToggle).toHaveBeenLastCalledWith({ otaCode: "BookingCom", turnOn: false });
  });

  test("keeps a switch that is on disabled by default, even with a handler, because turning off does not exist yet", async () => {
    const user = userEvent.setup();
    const onToggle = jest.fn();
    render(<PlatformCard platform={PLATFORM} state={state({ switchOn: true })} onToggle={onToggle} />);

    expect(screen.getByRole("switch")).toBeDisabled();
    await user.click(screen.getByRole("switch"));
    expect(onToggle).not.toHaveBeenCalled();
  });

  test("enables a switch that is on once turnOffEnabled is set", () => {
    render(<PlatformCard platform={PLATFORM} state={state({ switchOn: true })} onToggle={jest.fn()} turnOffEnabled />);

    expect(screen.getByRole("switch")).toBeEnabled();
  });

  test("turnOffEnabled does not unlock a switch the state locks", () => {
    render(
      <PlatformCard
        platform={PLATFORM}
        state={state({ switchOn: true, switchDisabled: true })}
        onToggle={jest.fn()}
        turnOffEnabled
      />
    );

    expect(screen.getByRole("switch")).toBeDisabled();
  });

  test("says turning off isn't available yet for a switch that is on without turnOffEnabled", () => {
    render(<PlatformCard platform={PLATFORM} state={state({ switchOn: true })} onToggle={jest.fn()} />);

    expect(screen.getByText("Turning off isn't available yet.")).toBeInTheDocument();
  });

  test.each([
    ["turnOffEnabled is set", { switchOn: true }, true],
    ["the switch is off", { switchOn: false }, false],
  ])("does not say turning off isn't available when %s", (_name, overrides, turnOffEnabled) => {
    render(
      <PlatformCard
        platform={PLATFORM}
        state={state(overrides)}
        onToggle={jest.fn()}
        turnOffEnabled={turnOffEnabled}
      />
    );

    expect(screen.queryByText("Turning off isn't available yet.")).not.toBeInTheDocument();
  });

  test("keeps the state's own note and does not add the unavailable note next to it", () => {
    const note = "We couldn't check this connection. Click Refresh to try again.";
    render(
      <PlatformCard
        platform={PLATFORM}
        state={state({ switchOn: true, switchDisabled: true, note })}
        onToggle={jest.fn()}
      />
    );

    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText("Turning off isn't available yet.")).not.toBeInTheDocument();
  });

  test("an off switch with a handler is enabled without turnOffEnabled", () => {
    render(<PlatformCard platform={PLATFORM} state={state({ switchOn: false })} onToggle={jest.fn()} />);

    expect(screen.getByRole("switch")).toBeEnabled();
  });

  test("does not call the handler when the switch is locked", async () => {
    const user = userEvent.setup();
    const onToggle = jest.fn();
    render(<PlatformCard platform={PLATFORM} state={state({ switchDisabled: true })} onToggle={onToggle} />);

    await user.click(screen.getByRole("switch"));

    expect(onToggle).not.toHaveBeenCalled();
  });
});
