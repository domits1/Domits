import React from "react";
import { act, render as renderWithoutRouter, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PlatformCardsSection from "./PlatformCardsSection";
import { DISMISS_ACTIONS } from "./modalTestHelpers";
import {
  createConnectSession,
  disconnectChannel,
  enableDistribution,
  getHostListings,
  refreshChannels,
} from "../services/hostDistributionApi";

import { fetchWebsiteSiteByPropertyId } from "../../website/services/websiteSiteService";

jest.mock("../services/hostDistributionApi");
jest.mock("../../website/services/websiteSiteService");

// The not-ready notice links to other dashboard pages, and a link needs a router around it.
const render = (ui) => renderWithoutRouter(ui, { wrapper: MemoryRouter });

const channel = (otaCode, label, mockOnly = {}) => ({ channexChannelId: `c-${otaCode}`, otaCode, label, ...mockOnly });
const listing = (propertyId, title, overrides = {}) => ({
  propertyId,
  title,
  distribution: { status: "READY", missing: [] },
  channels: [],
  ...overrides,
});

const LIVE_LISTING = listing("p1", "Canal House", {
  channels: [channel("BookingCom", "LIVE"), channel("Airbnb", "SYNCING")],
});

// A promise the test settles by hand, so "while the request is pending" can be asserted.
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const cardFor = (name) => screen.getByText(name).closest(".chdist-card");

describe("PlatformCardsSection", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    getHostListings.mockResolvedValue({ listings: [LIVE_LISTING] });
    fetchWebsiteSiteByPropertyId.mockResolvedValue(null);
  });

  describe("the two Domits cards (#4322)", () => {
    const tileNames = () =>
      [...document.querySelectorAll(".chdist-tile-grid .chdist-card__name")].map((name) => name.textContent);

    test("come first, before Booking.com, in one grid with the platforms", async () => {
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");

      expect(tileNames().slice(0, 3)).toEqual(["Domits OTA Booking Channel", "Domits Direct Bookings", "Booking.com"]);
      expect(tileNames()).toHaveLength(10);
    });

    test("have no switch", async () => {
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");

      expect(within(cardFor("Domits OTA Booking Channel")).queryByRole("switch")).not.toBeInTheDocument();
      expect(within(cardFor("Domits Direct Bookings")).queryByRole("switch")).not.toBeInTheDocument();
    });

    test("the website card says Live when the listing's website is published", async () => {
      fetchWebsiteSiteByPropertyId.mockResolvedValue({ site: { status: "PUBLISHED" } });
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");

      expect(await within(cardFor("Domits Direct Bookings")).findByText("Live")).toBeInTheDocument();
      expect(fetchWebsiteSiteByPropertyId).toHaveBeenCalledWith("p1");
    });

    test("the website card links to the Website page when there is no published website", async () => {
      fetchWebsiteSiteByPropertyId.mockResolvedValue({ site: { status: "DRAFT" } });
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");

      const link = await within(cardFor("Domits Direct Bookings")).findByRole("link", { name: "Build your website" });
      expect(link).toHaveAttribute("href", "/hostdashboard/website");
    });

    test("an unpublished listing shows the notice and only the two Domits cards", async () => {
      getHostListings.mockResolvedValue({
        listings: [listing("p0", "Draft", { distribution: { status: "NOT_ENABLED", missing: ["NOT_PUBLISHED"] } })],
      });
      render(<PlatformCardsSection />);

      expect(await screen.findByText("Publish your listing first")).toBeInTheDocument();
      expect(tileNames()).toEqual(["Domits OTA Booking Channel", "Domits Direct Bookings"]);
      const publish = within(cardFor("Domits OTA Booking Channel")).getByRole("link", { name: "Publish your listing" });
      expect(publish).toHaveAttribute("href", "/hostdashboard/listings");
    });
  });

  test("no card carries the Vrbo bookings note: it shows in the Vrbo connect popup instead", async () => {
    render(<PlatformCardsSection />);
    await screen.findByText("Vrbo");

    expect(within(cardFor("Vrbo")).queryByText(/Vrbo bookings/)).not.toBeInTheDocument();
  });

  test("puts Refresh on one line with the property picker, above the cards", async () => {
    getHostListings.mockResolvedValue({ listings: [LIVE_LISTING, listing("p2", "City Loft")] });
    render(<PlatformCardsSection />);

    const picker = await screen.findByRole("combobox", { name: "Property" });
    const toolbar = picker.closest(".host-chdist__toolbar");
    expect(within(toolbar).getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    const firstCard = cardFor("Booking.com");
    expect(toolbar.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("shows the Domits cards and all platforms as tiles in one grid", async () => {
    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    const grid = cardFor("Booking.com").parentElement;
    expect(grid).toHaveClass("chdist-tile-grid");
    expect(grid.querySelectorAll(".chdist-card")).toHaveLength(10);
  });

  // #4294: the Sync status card of the listing in the picker, under the tiles.
  test("under the tiles, shows the sync status of the selected listing", async () => {
    const syncStatus = {
      state: "IN_SYNC",
      lastSentAt: null,
      waitingCount: 0,
      upcomingBookingCount: 0,
      platforms: [],
      problems: [],
      problemCount: 0,
      postConnect: [],
    };
    getHostListings.mockResolvedValue({ listings: [{ ...LIVE_LISTING, syncStatus }] });
    render(<PlatformCardsSection />);

    const card = (await screen.findByRole("heading", { name: "Sync status" })).closest(".chdist-card");
    expect(within(card).getByText("All in sync")).toBeInTheDocument();
    expect(screen.getByText("Booking.com", { selector: ".chdist-card__name" }).compareDocumentPosition(card) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
  });

  test("a listing that is not ready shows no sync status card", async () => {
    getHostListings.mockResolvedValue({
      listings: [listing("p2", "Draft", { distribution: { status: "NOT_ENABLED", missing: ["MISSING_PRICE"] } })],
    });
    render(<PlatformCardsSection />);
    await screen.findByText("Add a price");

    expect(screen.queryByRole("heading", { name: "Sync status" })).not.toBeInTheDocument();
  });

  test("a failed refresh shows its error above the cards, next to where Refresh was clicked", async () => {
    const user = userEvent.setup();
    refreshChannels.mockRejectedValue(new Error("boom"));
    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    await user.click(screen.getByRole("button", { name: "Refresh" }));

    const error = await screen.findByText("We couldn't refresh your connections.");
    expect(error.compareDocumentPosition(cardFor("Booking.com")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("opens on the first listing that is ready, not on a draft listed before it", async () => {
    const draft = listing("p0", "", { distribution: { status: "NOT_ENABLED", missing: ["NOT_PUBLISHED"] } });
    getHostListings.mockResolvedValue({ listings: [draft, LIVE_LISTING] });
    render(<PlatformCardsSection />);

    expect(await screen.findByRole("combobox", { name: "Property" })).toHaveValue("p1");
    expect(screen.getByText("Booking.com")).toBeInTheDocument();
    expect(screen.queryByText("Publish your listing first")).not.toBeInTheDocument();
  });

  test("opens on the first listing when none is ready", async () => {
    const notReady = (id) => listing(id, `Draft ${id}`, { distribution: { status: "NOT_ENABLED", missing: ["NOT_PUBLISHED"] } });
    getHostListings.mockResolvedValue({ listings: [notReady("p0"), notReady("p9")] });
    render(<PlatformCardsSection />);

    expect(await screen.findByRole("combobox", { name: "Property" })).toHaveValue("p0");
  });

  test("with one listing there is no picker, and Refresh still sits above the cards", async () => {
    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    expect(screen.queryByRole("combobox", { name: "Property" })).not.toBeInTheDocument();
    const toolbar = screen.getByRole("button", { name: "Refresh" }).closest(".host-chdist__toolbar");
    expect(toolbar.compareDocumentPosition(cardFor("Booking.com")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("shows a loading sentence, then the platform cards in a fixed order", async () => {
    const pending = deferred();
    getHostListings.mockReturnValue(pending.promise);

    render(<PlatformCardsSection />);
    expect(screen.getByText("Loading your listings…").tagName).toBe("OUTPUT");

    pending.resolve({ listings: [LIVE_LISTING] });
    await screen.findByText("Booking.com");

    expect(screen.queryByText("Loading your listings…")).not.toBeInTheDocument();
    const names = screen.getAllByRole("switch").map((control) => control.getAttribute("aria-label"));
    expect(names).toEqual([
      "Booking.com distribution",
      "Airbnb distribution",
      "Vrbo distribution",
      "Expedia distribution",
      "Agoda distribution",
      "Trip.com distribution",
      "Hopper Homes distribution",
      "Google Vacation Rentals distribution",
    ]);
  });

  test("shows each card's own state", async () => {
    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
    expect(within(cardFor("Airbnb")).getByText("Syncing…")).toBeInTheDocument();
    expect(within(cardFor("Vrbo")).getByText("Not connected")).toBeInTheDocument();
  });

  describe("connect flow", () => {
    const URL_OK = "https://staging.channex.io/mock-connect?token=mock";
    const switchOf = (name) => screen.getByRole("switch", { name: `${name} distribution` });

    const openChecklist = async (user) => {
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");
      await user.click(switchOf("Vrbo"));
    };
    const tickAll = async (user) => {
      for (const box of screen.getAllByRole("checkbox")) await user.click(box);
    };
    const openIframe = async (user) => {
      createConnectSession.mockResolvedValue({ iframeUrl: URL_OK });
      refreshChannels.mockResolvedValue({ listing: LIVE_LISTING });
      await openChecklist(user);
      await tickAll(user);
      await user.click(screen.getByRole("button", { name: "Continue" }));
      await screen.findByTitle("Connect Vrbo through Channex");
    };

    test("on a ready listing every switch is usable, the ones that are on can be turned off", async () => {
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");

      expect(switchOf("Booking.com")).toBeEnabled();
      expect(switchOf("Airbnb")).toBeEnabled();
      expect(switchOf("Vrbo")).toBeEnabled();
    });

    describe("a listing that is not turned on", () => {
      const NOT_ENABLED = listing("p2", "City Loft", { distribution: { status: "NOT_ENABLED", missing: [] } });
      const NEEDS_TIMEZONE = listing("p3", "Ubud Retreat", {
        distribution: {
          status: "NOT_ENABLED",
          missing: [],
          timezone: { required: true, options: ["Asia/Jakarta", "Asia/Makassar"] },
        },
      });
      const ENABLED = listing("p2", "City Loft");

      const openChecklistFor = async (user, notEnabledListing) => {
        getHostListings.mockResolvedValue({ listings: [notEnabledListing] });
        render(<PlatformCardsSection />);
        await screen.findByText("Booking.com");
        await user.click(switchOf("Vrbo"));
      };

      test("has usable switches, and a switch starts the checklist without any request", async () => {
        const user = userEvent.setup();

        await openChecklistFor(user, NOT_ENABLED);

        expect(screen.getByRole("dialog", { name: "Connect Vrbo" })).toBeInTheDocument();
        expect(enableDistribution).not.toHaveBeenCalled();
        expect(createConnectSession).not.toHaveBeenCalled();
      });

      test("Continue turns it on with the listing id only, and only then asks for the session", async () => {
        const user = userEvent.setup();
        enableDistribution.mockResolvedValue({});
        createConnectSession.mockResolvedValue({ iframeUrl: URL_OK });
        await openChecklistFor(user, NOT_ENABLED);
        getHostListings.mockResolvedValue({ listings: [ENABLED] });
        await tickAll(user);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        await screen.findByTitle("Connect Vrbo through Channex");
        expect(enableDistribution).toHaveBeenCalledTimes(1);
        expect(enableDistribution).toHaveBeenCalledWith({ propertyId: "p2" });
        expect(createConnectSession).toHaveBeenCalledWith({ propertyId: "p2" });
        expect(enableDistribution.mock.invocationCallOrder[0]).toBeLessThan(
          createConnectSession.mock.invocationCallOrder[0]
        );
      });

      test("says it is setting up while the request is pending, with all switches locked", async () => {
        const user = userEvent.setup();
        enableDistribution.mockReturnValue(deferred().promise);
        await openChecklistFor(user, NOT_ENABLED);
        await tickAll(user);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(screen.getByText("Setting up your listing…").tagName).toBe("OUTPUT");
        screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
      });

      test("stays on the listing being turned on when it stops being ready, even if the host never picked it", async () => {
        const user = userEvent.setup();
        enableDistribution.mockResolvedValue({});
        const otherReady = listing("p5", "Harbour Flat");
        getHostListings.mockResolvedValue({ listings: [NOT_ENABLED, otherReady] });
        render(<PlatformCardsSection />);
        await screen.findByText("Booking.com");
        await user.click(switchOf("Vrbo"));
        getHostListings.mockResolvedValue({
          listings: [listing("p2", "City Loft", { distribution: { status: "PROVISIONING", missing: [] } }), otherReady],
        });
        await tickAll(user);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
        expect(screen.getByRole("combobox", { name: "Property" })).toHaveValue("p2");
      });

      test("stops at the Setting up notice when the fresh listing is not READY, with no Channex screen", async () => {
        const user = userEvent.setup();
        enableDistribution.mockResolvedValue({});
        await openChecklistFor(user, NOT_ENABLED);
        getHostListings.mockResolvedValue({
          listings: [listing("p2", "City Loft", { distribution: { status: "PROVISIONING", missing: [] } })],
        });
        await tickAll(user);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
        expect(screen.getByText("Setting up your listing…")).toBeInTheDocument();
        expect(createConnectSession).not.toHaveBeenCalled();
        expect(screen.queryByTitle("Connect Vrbo through Channex")).not.toBeInTheDocument();
        expect(screen.queryByRole("switch")).not.toBeInTheDocument();
      });

      test("asks for the timezone after the checklist, without enabling, and enables with the picked zone", async () => {
        const user = userEvent.setup();
        enableDistribution.mockResolvedValue({});
        createConnectSession.mockResolvedValue({ iframeUrl: URL_OK });
        await openChecklistFor(user, NEEDS_TIMEZONE);
        getHostListings.mockResolvedValue({ listings: [listing("p3", "Ubud Retreat")] });
        await tickAll(user);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(screen.getByRole("dialog", { name: "Choose a timezone" })).toBeInTheDocument();
        expect(enableDistribution).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

        await user.selectOptions(screen.getByRole("combobox", { name: "Timezone" }), "Asia/Makassar");
        await user.click(screen.getByRole("button", { name: "Continue" }));

        await screen.findByTitle("Connect Vrbo through Channex");
        expect(enableDistribution).toHaveBeenCalledWith({ propertyId: "p3", chosenTimezone: "Asia/Makassar" });
      });

      test("cancelling the timezone modal sends nothing and changes nothing", async () => {
        const user = userEvent.setup();
        await openChecklistFor(user, NEEDS_TIMEZONE);
        await tickAll(user);
        await user.click(screen.getByRole("button", { name: "Continue" }));

        await user.click(screen.getByRole("button", { name: "Cancel" }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(enableDistribution).not.toHaveBeenCalled();
        expect(createConnectSession).not.toHaveBeenCalled();
        expect(refreshChannels).not.toHaveBeenCalled();
        expect(switchOf("Vrbo")).toBeEnabled();
      });

      test("turning on worked but reading the listing again failed: Setting up with Retry, no error, and Retry finishes it", async () => {
        const user = userEvent.setup();
        enableDistribution.mockResolvedValue({});
        await openChecklistFor(user, NOT_ENABLED);
        await tickAll(user);
        getHostListings.mockRejectedValueOnce(new Error("network"));

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
        expect(screen.getByText("Setting up your listing…")).toBeInTheDocument();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(screen.queryByText("We couldn't set up this listing. Try again.")).not.toBeInTheDocument();
        expect(createConnectSession).not.toHaveBeenCalled();

        const pending = deferred();
        enableDistribution.mockReturnValue(pending.promise);
        getHostListings.mockResolvedValue({ listings: [ENABLED] });
        await user.click(screen.getByRole("button", { name: "Retry" }));

        expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
        expect(screen.queryByText("Booking.com")).not.toBeInTheDocument();

        pending.resolve({});
        expect(await screen.findByText("Booking.com")).toBeInTheDocument();
        expect(enableDistribution).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
      });

      test("shows only the Setting up notice with Retry for a listing that is still setting up", async () => {
        getHostListings.mockResolvedValue({
          listings: [listing("p4", "Lighthouse Cabin", { distribution: { status: "PROVISIONING", missing: [] } })],
        });

        render(<PlatformCardsSection />);

        expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
        expect(screen.getByText("Setting up your listing…").tagName).toBe("OUTPUT");
        expect(screen.queryByRole("switch")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
      });
    });

    describe("when turning a listing on fails", () => {
      const NOT_ENABLED = listing("p2", "City Loft", { distribution: { status: "NOT_ENABLED", missing: [] } });
      const requestError = (status, errorCode) =>
        Object.assign(new Error("failed"), { status, responseBody: { errorCode } });

      const turnOnWithFresh = async (user, fresh = NOT_ENABLED) => {
        getHostListings.mockResolvedValue({ listings: [NOT_ENABLED] });
        render(<PlatformCardsSection />);
        await screen.findByText("Booking.com");
        await user.click(switchOf("Vrbo"));
        await tickAll(user);
        getHostListings.mockResolvedValue({ listings: [fresh] });
        await user.click(screen.getByRole("button", { name: "Continue" }));
      };
      const turnOn = (user) => turnOnWithFresh(user);

      test("a 409 reads the listings again and the Setting up notice shows", async () => {
        const user = userEvent.setup();
        enableDistribution.mockRejectedValue(requestError(409, "DISTRIBUTION_ALREADY_IN_PROGRESS"));

        await turnOnWithFresh(
          user,
          listing("p2", "City Loft", { distribution: { status: "PROVISIONING", missing: [] } })
        );

        expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
        expect(getHostListings).toHaveBeenCalledTimes(2);
        expect(refreshChannels).not.toHaveBeenCalled();
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(createConnectSession).not.toHaveBeenCalled();
      });

      test("a 422 reads the listings again and shows what is missing instead of the cards", async () => {
        const user = userEvent.setup();
        enableDistribution.mockRejectedValue(requestError(422, "DISTRIBUTION_LISTING_NOT_READY"));

        await turnOnWithFresh(
          user,
          listing("p2", "City Loft", { distribution: { status: "NOT_ENABLED", missing: ["MISSING_PRICE"] } })
        );

        expect(await screen.findByText("Add a price")).toBeInTheDocument();
        expect(screen.queryByRole("switch")).not.toBeInTheDocument();
        expect(getHostListings).toHaveBeenCalledTimes(2);
        expect(createConnectSession).not.toHaveBeenCalled();
      });

      test("a 400 timezone required says so, and the next try asks for the timezone", async () => {
        const user = userEvent.setup();
        enableDistribution.mockRejectedValue(requestError(422, "DISTRIBUTION_TIMEZONE_CHOICE_NEEDED"));

        await turnOnWithFresh(
          user,
          listing("p2", "City Loft", {
            distribution: {
              status: "NOT_ENABLED",
              missing: [],
              timezone: { required: true, options: ["Asia/Jakarta"] },
            },
          })
        );

        expect(await screen.findByRole("alert")).toHaveTextContent("Choose a timezone to continue.");
        await waitFor(() => expect(switchOf("Vrbo")).toBeEnabled());

        await user.click(switchOf("Vrbo"));
        await tickAll(user);
        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(screen.getByRole("dialog", { name: "Choose a timezone" })).toBeInTheDocument();
      });

      test("a 503 try again says so on the cards and reads the listings again, so the host is never left without a message", async () => {
        const user = userEvent.setup();
        enableDistribution.mockRejectedValue(requestError(503, "DISTRIBUTION_TRY_AGAIN"));

        await turnOn(user);

        expect(await screen.findByRole("alert")).toHaveTextContent("Setting up didn't finish. Try again.");
        await waitFor(() => expect(switchOf("Vrbo")).toBeEnabled());
        expect(getHostListings).toHaveBeenCalledTimes(2);
      });

      test("a network error alerts and leaves the cards as they were, with no re-read", async () => {
        const user = userEvent.setup();
        enableDistribution.mockRejectedValue(new Error("Failed to fetch"));

        await turnOn(user);

        expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't set up this listing. Try again.");
        expect(getHostListings).toHaveBeenCalledTimes(1);
        expect(createConnectSession).not.toHaveBeenCalled();
        await waitFor(() => expect(switchOf("Vrbo")).toBeEnabled());
      });
    });

    test("a listing that is already READY never calls enable, from the first click to the Channex screen", async () => {
      const user = userEvent.setup();
      createConnectSession.mockResolvedValue({ iframeUrl: URL_OK });
      await openChecklist(user);
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      await screen.findByTitle("Connect Vrbo through Channex");
      expect(enableDistribution).not.toHaveBeenCalled();
    });

    test("turning a switch on opens the checklist for that platform without any request", async () => {
      const user = userEvent.setup();

      await openChecklist(user);

      expect(screen.getByRole("dialog", { name: "Connect Vrbo" })).toBeInTheDocument();
      expect(createConnectSession).not.toHaveBeenCalled();
      expect(refreshChannels).not.toHaveBeenCalled();
    });

    test("cancelling the checklist closes it with no request and no refresh", async () => {
      const user = userEvent.setup();
      await openChecklist(user);

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(createConnectSession).not.toHaveBeenCalled();
      expect(refreshChannels).not.toHaveBeenCalled();
    });

    test("a connect error belongs to the listing it failed for, not to the one picked next", async () => {
      const user = userEvent.setup();
      getHostListings.mockResolvedValue({ listings: [LIVE_LISTING, listing("p2", "Beach Apartment")] });
      createConnectSession.mockRejectedValue(new Error("boom"));
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");
      await user.click(switchOf("Vrbo"));
      await tickAll(user);
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't start the connection. Try again.");

      await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p2");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();

      await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p1");
      expect(screen.getByRole("alert")).toHaveTextContent("We couldn't start the connection. Try again.");
    });

    test("Refresh is locked while a flow is open or a request of it runs, and usable again when it ends", async () => {
      const user = userEvent.setup();
      const pending = deferred();
      createConnectSession.mockReturnValue(pending.promise);
      await openChecklist(user);
      const refreshButton = () => screen.getByRole("button", { name: "Refresh", hidden: true });

      expect(refreshButton()).toBeDisabled();
      await tickAll(user);
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(await screen.findByText("Connecting…")).toBeInTheDocument();
      expect(refreshButton()).toBeDisabled();

      pending.reject(new Error("boom"));
      await screen.findByRole("alert");
      expect(refreshButton()).toBeEnabled();
    });

    test("Continue asks for a session with the listing id only and opens the Channex screen", async () => {
      const user = userEvent.setup();
      createConnectSession.mockResolvedValue({ iframeUrl: URL_OK });
      await openChecklist(user);
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      const frame = await screen.findByTitle("Connect Vrbo through Channex");
      expect(frame).toHaveAttribute("src", URL_OK);
      expect(createConnectSession).toHaveBeenCalledTimes(1);
      expect(createConnectSession).toHaveBeenCalledWith({ propertyId: "p1" });
    });

    test("a failed session shows an alert and never opens the Channex screen", async () => {
      const user = userEvent.setup();
      createConnectSession.mockRejectedValue(new Error("boom"));
      await openChecklist(user);
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't start the connection. Try again.");
      expect(screen.queryByTitle("Connect Vrbo through Channex")).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(refreshChannels).not.toHaveBeenCalled();
      expect(getHostListings).toHaveBeenCalledTimes(1);
    });

    test("a listing that is not turned on says so and the listings are read again without a loading flash", async () => {
      const user = userEvent.setup();
      const notTurnedOn = Object.assign(new Error("conflict"), {
        status: 409,
        responseBody: { errorCode: "DISTRIBUTION_NOT_TURNED_ON" },
      });
      createConnectSession.mockRejectedValue(notTurnedOn);
      await openChecklist(user);
      const secondRead = deferred();
      getHostListings.mockReturnValue(secondRead.promise);
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("This listing isn't turned on yet.");
      await waitFor(() => expect(getHostListings).toHaveBeenCalledTimes(2));
      expect(screen.queryByText("Loading your listings…")).not.toBeInTheDocument();
      expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();

      const notEnabled = { ...LIVE_LISTING, distribution: { status: "NOT_ENABLED", missing: [] }, channels: [] };
      secondRead.resolve({ listings: [notEnabled] });
      await waitFor(() => expect(within(cardFor("Booking.com")).getByText("Not connected")).toBeInTheDocument());
    });

    test.each([
      ["the X button", (user) => user.click(screen.getByRole("button", { name: "Close" }))],
      ["Escape", (user) => user.keyboard("{Escape}")],
      ["the backdrop", (user) => user.click(screen.getByRole("button", { name: "Close backdrop" }))],
      ["the Done button", (user) => user.click(screen.getByRole("button", { name: "Done" }))],
    ])("closing the Channex screen with %s refreshes the listing exactly once", async (_name, dismiss) => {
      const user = userEvent.setup();
      await openIframe(user);

      await dismiss(user);

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(screenSwitchesSettled()).toBe(true));
      expect(refreshChannels).toHaveBeenCalledTimes(1);
      expect(refreshChannels).toHaveBeenCalledWith({ propertyId: "p1" });
    });

    // Refresh puts the "Refreshing…" sentence up while it runs; once it is gone the close has finished.
    const screenSwitchesSettled = () => screen.queryByText("Refreshing…") === null;

    test("locks all three switches while the checklist is open", async () => {
      const user = userEvent.setup();
      await openChecklist(user);

      screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
    });

    test("locks all three switches while connecting", async () => {
      const user = userEvent.setup();
      createConnectSession.mockReturnValue(deferred().promise);
      await openChecklist(user);
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(screen.getByText("Connecting…").tagName).toBe("OUTPUT");
      screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
    });

    test("locks the property picker while connecting, so the flow cannot end up under another listing", async () => {
      const user = userEvent.setup();
      getHostListings.mockResolvedValue({
        listings: [
          LIVE_LISTING,
          listing("p2", "Beach Apartment", { distribution: { status: "NOT_ENABLED", missing: ["MISSING_PRICE"] } }),
        ],
      });
      createConnectSession.mockReturnValue(deferred().promise);
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");
      await user.click(switchOf("Vrbo"));
      await tickAll(user);

      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(screen.getByRole("combobox", { name: "Property" })).toBeDisabled();
    });

    test("locks all three switches while the Channex screen is open, and unlocks them after it closes", async () => {
      const user = userEvent.setup();
      await openIframe(user);
      screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());

      await user.click(screen.getByRole("button", { name: "Done" }));

      await waitFor(() => expect(switchOf("Vrbo")).toBeEnabled());
    });
  });

  test("shows an error with Retry when the listings cannot be loaded, and Retry fetches again", async () => {
    const user = userEvent.setup();
    getHostListings.mockRejectedValueOnce(new Error("boom"));

    render(<PlatformCardsSection />);

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load your listings.");
    expect(console.error).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    expect(getHostListings).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("says so when the host has no listings", async () => {
    getHostListings.mockResolvedValue({ listings: [] });

    render(<PlatformCardsSection />);

    expect(await screen.findByText("You have no listings yet.")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  test("shows only the notice, without cards or Refresh, for a listing that is not ready", async () => {
    getHostListings.mockResolvedValue({
      listings: [
        listing("p2", "Beach Apartment", {
          distribution: { status: "NOT_ENABLED", missing: ["MISSING_ADDRESS", "MISSING_PRICE"] },
        }),
      ],
    });

    render(<PlatformCardsSection />);

    expect(await screen.findByText("Add the address")).toBeInTheDocument();
    expect(screen.getByText("Add a price")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
  });

  test("links each missing item to where the host fixes it for this listing", async () => {
    getHostListings.mockResolvedValue({
      listings: [listing("p2", "Beach Apartment", { distribution: { status: "NOT_ENABLED", missing: ["MISSING_PRICE"] } })],
    });

    render(<PlatformCardsSection />);

    expect(await screen.findByRole("link", { name: "Add a price" })).toHaveAttribute(
      "href",
      "/hostdashboard/property?ID=p2"
    );
  });

  describe("turning a switch off", () => {
    const TURN_OFF_LISTING = listing("p1", "Canal House", {
      channels: [
        channel("BookingCom", "LIVE", { upcomingBookingCount: 2 }),
        channel("Airbnb", "SYNCING", { upcomingBookingCount: 1 }),
      ],
    });
    const DISCONNECTING_LISTING = {
      ...TURN_OFF_LISTING,
      channels: [channel("BookingCom", "DISCONNECTING", { upcomingBookingCount: 2 }), TURN_OFF_LISTING.channels[1]],
    };
    const DISCONNECTING_ANSWER = {
      channel: { channexChannelId: "c-BookingCom", otaCode: "BookingCom", label: "DISCONNECTING" },
    };
    const requestError = (status, errorCode) =>
      Object.assign(new Error("failed"), { status, responseBody: { errorCode } });
    const switchOf = (name) => screen.getByRole("switch", { name: `${name} distribution` });

    const renderListings = async (listings = [TURN_OFF_LISTING]) => {
      getHostListings.mockResolvedValue({ listings });
      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");
    };
    const openConfirm = async (user, name = "Booking.com", listings) => {
      await renderListings(listings);
      await user.click(switchOf(name));
    };
    const confirmTurnOff = (user) => user.click(screen.getByRole("button", { name: "Turn off" }));

    test("a switch that is on stays disabled for a channel without an id, so no turn-off can be requested", async () => {
      const user = userEvent.setup();
      const noId = { otaCode: "BookingCom", label: "LIVE" };
      await renderListings([listing("p1", "Canal House", { channels: [noId, channel("Airbnb", "SYNCING")] })]);

      expect(switchOf("Booking.com")).toBeDisabled();
      expect(
        within(cardFor("Booking.com")).getByText("We couldn't identify this connection. Click Refresh to try again.")
      ).toBeInTheDocument();
      // The note belongs to the channel without an id. Airbnb has one and its switch is on, so a check that
      // lost the id condition would show the note here too, and the assertion above would not notice.
      expect(
        within(cardFor("Airbnb")).queryByText("We couldn't identify this connection. Click Refresh to try again.")
      ).not.toBeInTheDocument();
      await user.click(switchOf("Booking.com"));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(disconnectChannel).not.toHaveBeenCalled();
    });

    test("turning a switch that is on off opens the confirm for that platform, and requests nothing", async () => {
      const user = userEvent.setup();

      await openConfirm(user);

      expect(screen.getByRole("dialog", { name: "Turn off Booking.com?" })).toBeInTheDocument();
      expect(screen.getByText("You have 2 upcoming bookings from Booking.com.")).toBeInTheDocument();
      expect(disconnectChannel).not.toHaveBeenCalled();
      expect(refreshChannels).not.toHaveBeenCalled();
    });

    test("one upcoming booking reads in the singular", async () => {
      const user = userEvent.setup();

      await openConfirm(user, "Airbnb");

      expect(screen.getByText("You have 1 upcoming booking from Airbnb.")).toBeInTheDocument();
    });

    test("no upcoming bookings, no such line", async () => {
      const user = userEvent.setup();
      await openConfirm(user, "Booking.com", [
        listing("p1", "Canal House", { channels: [channel("BookingCom", "LIVE", { upcomingBookingCount: 0 })] }),
      ]);

      expect(screen.queryByText(/upcoming/)).not.toBeInTheDocument();
    });

    test.each(DISMISS_ACTIONS)(
      "%s leaves the connection alone: no request, no refresh, the switch still on",
      async (_name, dismiss) => {
        const user = userEvent.setup();
        await openConfirm(user);

        await dismiss(user);

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(disconnectChannel).not.toHaveBeenCalled();
        expect(refreshChannels).not.toHaveBeenCalled();
        expect(switchOf("Booking.com")).toBeChecked();
      }
    );

    test("Airbnb asks for the snooze checkbox: no request until it is ticked, then one request", async () => {
      const user = userEvent.setup();
      disconnectChannel.mockResolvedValue({
        channel: { channexChannelId: "c-Airbnb", otaCode: "Airbnb", label: "DISCONNECTING" },
      });
      await openConfirm(user, "Airbnb");
      expect(screen.getByText(/Snooze or unlist it on Airbnb first/)).toBeInTheDocument();

      expect(screen.getByRole("button", { name: "Turn off" })).toBeDisabled();
      expect(disconnectChannel).not.toHaveBeenCalled();

      await user.click(screen.getByRole("checkbox", { name: "I have snoozed or unlisted this listing on Airbnb." }));
      await confirmTurnOff(user);

      expect(disconnectChannel).toHaveBeenCalledTimes(1);
      expect(disconnectChannel).toHaveBeenCalledWith({ propertyId: "p1", channexChannelId: "c-Airbnb" });
    });

    test("the checkbox is empty again when the confirm is opened a second time", async () => {
      const user = userEvent.setup();
      await openConfirm(user, "Airbnb");
      await user.click(screen.getByRole("checkbox"));
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      await user.click(switchOf("Airbnb"));

      expect(screen.getByRole("checkbox")).not.toBeChecked();
      expect(screen.getByRole("button", { name: "Turn off" })).toBeDisabled();
    });

    test("Turn off asks for the channel by listing and channel id only, and while it runs the card says Turning off…", async () => {
      const user = userEvent.setup();
      disconnectChannel.mockReturnValue(deferred().promise);
      await openConfirm(user);

      await confirmTurnOff(user);

      expect(disconnectChannel).toHaveBeenCalledTimes(1);
      expect(disconnectChannel).toHaveBeenCalledWith({ propertyId: "p1", channexChannelId: "c-BookingCom" });
      expect(within(cardFor("Booking.com")).getByText("Turning off…")).toBeInTheDocument();
      expect(switchOf("Booking.com")).not.toBeChecked();
      expect(screen.getByText("Turning off Booking.com…").tagName).toBe("OUTPUT");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    test("while it runs all three switches, the picker and Refresh are locked", async () => {
      const user = userEvent.setup();
      disconnectChannel.mockReturnValue(deferred().promise);
      await openConfirm(user, "Booking.com", [TURN_OFF_LISTING, listing("p2", "Beach Apartment")]);

      await confirmTurnOff(user);

      screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
      expect(screen.getByRole("combobox", { name: "Property" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    });

    test("after the answer the listing is read again once: the card says Disconnecting… with the hint, and the rest unlocks", async () => {
      const user = userEvent.setup();
      disconnectChannel.mockResolvedValue(DISCONNECTING_ANSWER);
      refreshChannels.mockResolvedValue({ listing: DISCONNECTING_LISTING });
      await openConfirm(user);

      await confirmTurnOff(user);

      await waitFor(() => expect(within(cardFor("Booking.com")).getByText("Disconnecting…")).toBeInTheDocument());
      expect(
        within(cardFor("Booking.com")).getByText("Click Refresh in a few minutes to see the result.")
      ).toBeInTheDocument();
      expect(refreshChannels).toHaveBeenCalledTimes(1);
      expect(refreshChannels).toHaveBeenCalledWith({ propertyId: "p1" });
      expect(switchOf("Booking.com")).toBeDisabled();
      expect(switchOf("Airbnb")).toBeEnabled();
      expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    test("Refresh afterwards shows the channel Disconnected and its switch usable again", async () => {
      const user = userEvent.setup();
      disconnectChannel.mockResolvedValue(DISCONNECTING_ANSWER);
      refreshChannels.mockResolvedValueOnce({ listing: DISCONNECTING_LISTING }).mockResolvedValueOnce({
        listing: {
          ...TURN_OFF_LISTING,
          channels: [channel("BookingCom", "DISCONNECTED"), TURN_OFF_LISTING.channels[1]],
        },
      });
      await openConfirm(user);
      await confirmTurnOff(user);
      await screen.findByText("Disconnecting…");

      await user.click(screen.getByRole("button", { name: "Refresh" }));

      await waitFor(() => expect(within(cardFor("Booking.com")).getByText("Disconnected")).toBeInTheDocument());
      expect(within(cardFor("Booking.com")).queryByText(/close your dates/i)).not.toBeInTheDocument();
      expect(switchOf("Booking.com")).toBeEnabled();
    });

    test("a listing that is already disconnecting shows the hint when the tab opens", async () => {
      await renderListings([DISCONNECTING_LISTING]);

      expect(screen.getByText("Click Refresh in a few minutes to see the result.")).toBeInTheDocument();
      expect(switchOf("Booking.com")).toBeDisabled();
    });

    describe("when it fails", () => {
      test("a listing that is not turned on reads the listing again and says there is nothing to turn off", async () => {
        const user = userEvent.setup();
        disconnectChannel.mockRejectedValue(requestError(409, "DISTRIBUTION_NOT_TURNED_ON"));
        refreshChannels.mockResolvedValue({ listing: { ...TURN_OFF_LISTING, channels: [] } });
        await openConfirm(user);

        await confirmTurnOff(user);

        expect(await screen.findByRole("alert")).toHaveTextContent(
          "This listing isn't turned on, so there's nothing to turn off."
        );
        expect(refreshChannels).toHaveBeenCalledTimes(1);
        expect(refreshChannels).toHaveBeenCalledWith({ propertyId: "p1" });
      });

      test.each([
        ["a try again", "DISTRIBUTION_TRY_AGAIN", "nothing changed. Try again."],
        ["a backend that is not configured", "DISTRIBUTION_NOT_CONFIGURED", "contact support."],
      ])("%s alerts and leaves the card as it was, with no refresh", async (_name, errorCode, text) => {
        const user = userEvent.setup();
        disconnectChannel.mockRejectedValue(requestError(503, errorCode));
        await openConfirm(user);

        await confirmTurnOff(user);

        expect(await screen.findByRole("alert")).toHaveTextContent(text);
        expect(refreshChannels).not.toHaveBeenCalled();
        expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
      });

      test("a channel that is gone reads the listing again, and the card reads Not connected, with one alert", async () => {
        const user = userEvent.setup();
        disconnectChannel.mockRejectedValue(requestError(404, "DISTRIBUTION_CHANNEL_NOT_FOUND"));
        refreshChannels.mockResolvedValue({ listing: { ...TURN_OFF_LISTING, channels: [] } });
        await openConfirm(user);

        await confirmTurnOff(user);

        await waitFor(() => expect(within(cardFor("Booking.com")).getByText("Not connected")).toBeInTheDocument());
        expect(screen.getByRole("alert")).toHaveTextContent("This connection is no longer there.");
      });

      test("a 500 says so with a single alert, reads the listing again, and the card shows what is left", async () => {
        const user = userEvent.setup();
        disconnectChannel.mockRejectedValue(requestError(500, "SOMETHING_ELSE"));
        refreshChannels.mockResolvedValue({
          listing: { ...TURN_OFF_LISTING, channels: [channel("BookingCom", "NEEDS_ATTENTION")] },
        });
        await openConfirm(user);

        await confirmTurnOff(user);

        await waitFor(() => expect(within(cardFor("Booking.com")).getByText("Needs attention")).toBeInTheDocument());
        expect(screen.getAllByRole("alert")).toHaveLength(1);
        expect(screen.getByRole("alert")).toHaveTextContent("We couldn't turn this off. Try again.");
        expect(refreshChannels).toHaveBeenCalledTimes(1);
        expect(switchOf("Booking.com")).toBeEnabled();
      });

      test("a network error alerts, leaves the card as it was, and requests no refresh", async () => {
        const user = userEvent.setup();
        disconnectChannel.mockRejectedValue(new Error("Failed to fetch"));
        await openConfirm(user);

        await confirmTurnOff(user);

        expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't turn this off. Try again.");
        expect(refreshChannels).not.toHaveBeenCalled();
        expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
        await waitFor(() => expect(switchOf("Booking.com")).toBeEnabled());
        expect(switchOf("Booking.com")).toBeChecked();
      });
    });

    describe("a connect and a disconnect never run at the same time", () => {
      test("while the confirm is open, the other switches cannot start a connect", async () => {
        const user = userEvent.setup();
        await openConfirm(user);

        screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
      });

      test("while the connect checklist is open, no switch can start a turn off, and Refresh is locked", async () => {
        const user = userEvent.setup();
        await renderListings();
        await user.click(switchOf("Vrbo"));

        screen.getAllByRole("switch").forEach((control) => expect(control).toBeDisabled());
        expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
      });

      test("a connect message does not stay on screen next to a turn off, and the other way round", async () => {
        const user = userEvent.setup();
        createConnectSession.mockRejectedValue(new Error("boom"));
        disconnectChannel.mockRejectedValue(new Error("Failed to fetch"));
        await renderListings();

        await user.click(switchOf("Vrbo"));
        for (const box of screen.getAllByRole("checkbox")) await user.click(box);
        await user.click(screen.getByRole("button", { name: "Continue" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't start the connection. Try again.");

        await user.click(switchOf("Booking.com"));
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        await confirmTurnOff(user);
        expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't turn this off. Try again.");
        expect(screen.getAllByRole("alert")).toHaveLength(1);

        await user.click(switchOf("Vrbo"));
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });
    });
  });

  test("offers a picker only for several listings, and shows the picked listing's cards", async () => {
    const user = userEvent.setup();
    getHostListings.mockResolvedValue({
      listings: [LIVE_LISTING, listing("p2", "Beach Apartment", { channels: [channel("Vrbo", "NEEDS_ATTENTION")] })],
    });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    expect(within(cardFor("Vrbo")).getByText("Not connected")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p2");

    expect(within(cardFor("Vrbo")).getByText("Needs attention")).toBeInTheDocument();
    expect(within(cardFor("Booking.com")).getByText("Not connected")).toBeInTheDocument();
  });

  test("a channel Channex did not answer for shows a grey status, a locked switch and how to retry", async () => {
    getHostListings.mockResolvedValue({
      listings: [listing("p1", "Canal House", { channels: [channel("BookingCom", "UNKNOWN")] })],
    });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    const card = within(cardFor("Booking.com"));
    expect(card.getByText("Status unknown")).toHaveClass("chdist-badge--neutral");
    expect(card.queryByText("Live")).not.toBeInTheDocument();
    expect(card.getByRole("switch")).toBeChecked();
    expect(card.getByRole("switch")).toBeDisabled();
    expect(card.getByText("We couldn't check this connection. Click Refresh to try again.")).toBeInTheDocument();
  });

  test("lists a listing without a real title as Untitled listing, never as a dot or an id", async () => {
    getHostListings.mockResolvedValue({
      listings: [listing("p1", "."), listing("p2", "   "), listing("p3", undefined), listing("p4", "Canal House")],
    });

    render(<PlatformCardsSection />);
    const picker = await screen.findByRole("combobox", { name: "Property" });

    const labels = within(picker)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(labels).toEqual(["Untitled listing", "Untitled listing", "Untitled listing", "Canal House"]);
  });

  test("has no picker for a single listing", async () => {
    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  test("Refresh asks for the picked listing's channels and updates its cards", async () => {
    const user = userEvent.setup();
    refreshChannels.mockResolvedValue({
      listing: { ...LIVE_LISTING, channels: [channel("BookingCom", "LIVE"), channel("Airbnb", "LIVE")] },
    });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(within(cardFor("Airbnb")).getByText("Live")).toBeInTheDocument());
    expect(refreshChannels).toHaveBeenCalledWith({ propertyId: "p1" });
  });

  test("a refresh replaces the whole listing: its distribution status comes from the answer, not from the first read", async () => {
    const user = userEvent.setup();
    refreshChannels.mockResolvedValue({
      listing: listing("p1", "Canal House", { distribution: { status: "PROVISIONING", missing: [] } }),
    });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByText("Setting up your listing…")).toBeInTheDocument();
    expect(screen.queryByText("Booking.com")).not.toBeInTheDocument();
  });

  test("a refresh answer for another listing counts as failed and leaves every card as it was", async () => {
    const user = userEvent.setup();
    getHostListings.mockResolvedValue({ listings: [LIVE_LISTING, listing("p2", "Beach Apartment")] });
    refreshChannels.mockResolvedValue({
      listing: listing("p2", "Beach Apartment", { channels: [channel("Vrbo", "LIVE")] }),
    });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't refresh your connections.");
    expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p2");
    expect(within(cardFor("Vrbo")).getByText("Not connected")).toBeInTheDocument();
  });

  describe("Retry on a listing that is still setting up", () => {
    const SETTING_UP = listing("p3", "Windmill Cottage", { distribution: { status: "PROVISIONING", missing: [] } });
    const requestError = (status, errorCode) =>
      Object.assign(new Error("failed"), { status, responseBody: { errorCode } });

    const renderSettingUp = async (settingUp = SETTING_UP) => {
      getHostListings.mockResolvedValue({ listings: [settingUp] });
      render(<PlatformCardsSection />);
      await screen.findByRole("button", { name: "Retry" });
    };

    test("turns it on again with the listing id, with no checklist and no Channex screen, and then the cards show", async () => {
      const user = userEvent.setup();
      enableDistribution.mockResolvedValue({ status: "PROVISIONED" });
      await renderSettingUp();
      getHostListings.mockResolvedValue({ listings: [listing("p3", "Windmill Cottage")] });

      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(await screen.findByText("Booking.com")).toBeInTheDocument();
      expect(enableDistribution).toHaveBeenCalledTimes(1);
      expect(enableDistribution).toHaveBeenCalledWith({ propertyId: "p3" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(createConnectSession).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    });

    test("is disabled while the request runs, and the sentence shows once", async () => {
      const user = userEvent.setup();
      enableDistribution.mockReturnValue(deferred().promise);
      await renderSettingUp();

      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
      expect(screen.getAllByText("Setting up your listing…")).toHaveLength(1);
    });

    test("asks for the timezone first where the listing requires one, and turns on with the picked zone", async () => {
      const user = userEvent.setup();
      enableDistribution.mockResolvedValue({ status: "PROVISIONED" });
      await renderSettingUp(
        listing("p3", "Windmill Cottage", {
          distribution: {
            status: "PROVISIONING",
            missing: [],
            timezone: { required: true, options: ["Asia/Jakarta", "Asia/Makassar"] },
          },
        })
      );

      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(screen.getByRole("dialog", { name: "Choose a timezone" })).toBeInTheDocument();
      expect(enableDistribution).not.toHaveBeenCalled();

      getHostListings.mockResolvedValue({ listings: [listing("p3", "Windmill Cottage")] });
      await user.selectOptions(screen.getByRole("combobox", { name: "Timezone" }), "Asia/Jakarta");
      await user.click(screen.getByRole("button", { name: "Continue" }));

      expect(await screen.findByText("Booking.com")).toBeInTheDocument();
      expect(enableDistribution).toHaveBeenCalledWith({ propertyId: "p3", chosenTimezone: "Asia/Jakarta" });
    });

    test("a try again keeps the notice with a single alert, and Retry works again", async () => {
      const user = userEvent.setup();
      enableDistribution.mockRejectedValueOnce(requestError(503, "DISTRIBUTION_TRY_AGAIN"));
      enableDistribution.mockResolvedValue({ status: "PROVISIONED" });
      await renderSettingUp();

      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("Setting up didn't finish. Try again.");
      await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
      expect(screen.getAllByRole("alert")).toHaveLength(1);

      getHostListings.mockResolvedValue({ listings: [listing("p3", "Windmill Cottage")] });
      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    });

    test("a network error keeps the notice, with no re-read, and Retry is enabled again", async () => {
      const user = userEvent.setup();
      enableDistribution.mockRejectedValue(new Error("Failed to fetch"));
      await renderSettingUp();

      await user.click(screen.getByRole("button", { name: "Retry" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't set up this listing. Try again.");
      await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
      expect(getHostListings).toHaveBeenCalledTimes(1);
    });
  });

  test("while refreshing, the button itself says Refreshing…, is disabled and its icon turns", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    refreshChannels.mockReturnValue(pending.promise);

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    const busyButton = screen.getByRole("button", { name: "Refreshing…" });
    expect(busyButton).toBeDisabled();
    // An <output> inside the button, so a screen reader also hears that it started.
    expect(within(busyButton).getByText("Refreshing…").tagName).toBe("OUTPUT");
    expect(busyButton.querySelector(".host-chdist__refresh-icon--turning")).not.toBeNull();

    pending.resolve({ listing: LIVE_LISTING });
    const idleButton = await screen.findByRole("button", { name: "Refresh" });
    expect(idleButton).toBeEnabled();
    expect(idleButton.querySelector(".host-chdist__refresh-icon--turning")).toBeNull();
    expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();
  });

  describe("a late answer for a listing the host has moved away from", () => {
    const LISTING_B = listing("p2", "Beach Apartment");

    // Refresh A (pending), switch to B, refresh B (pending). Returns what the test settles by hand.
    const refreshAThenB = async (user) => {
      const answerA = deferred();
      const answerB = deferred();
      refreshChannels.mockImplementation(({ propertyId }) => (propertyId === "p1" ? answerA.promise : answerB.promise));
      getHostListings.mockResolvedValue({ listings: [LIVE_LISTING, LISTING_B] });

      render(<PlatformCardsSection />);
      await screen.findByText("Booking.com");
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p2");
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      expect(refreshChannels).toHaveBeenCalledTimes(2);
      return { answerA, answerB };
    };

    test("A's answer does not clear B's Refreshing…, so B cannot be refreshed twice", async () => {
      const user = userEvent.setup();
      const { answerA, answerB } = await refreshAThenB(user);

      const syncedA = { ...LIVE_LISTING, channels: [channel("BookingCom", "LIVE"), channel("Airbnb", "LIVE")] };
      await act(async () => answerA.resolve({ listing: syncedA }));

      expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Refreshing…" }));
      expect(refreshChannels).toHaveBeenCalledTimes(2);

      answerB.resolve({ listing: LISTING_B });
      await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
      expect(screen.queryByText("Refreshing…")).not.toBeInTheDocument();

      // A's late answer was not thrown away: its own card shows it.
      await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p1");
      expect(within(cardFor("Airbnb")).getByText("Live")).toBeInTheDocument();
    });

    test("A's late failure does not take away the error B's own refresh already showed", async () => {
      const user = userEvent.setup();
      const { answerA, answerB } = await refreshAThenB(user);
      await act(async () => answerB.reject(new Error("B failed")));
      expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't refresh your connections.");

      await act(async () => answerA.reject(new Error("A failed late")));

      expect(screen.getByRole("alert")).toHaveTextContent("We couldn't refresh your connections.");
    });

    test("A's late failure neither clears B's Refreshing… nor puts an error under B", async () => {
      const user = userEvent.setup();
      const { answerA } = await refreshAThenB(user);

      await act(async () => answerA.reject(new Error("boom")));
      expect(console.error).toHaveBeenCalled();

      expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  test("a refresh answer without a listing counts as a failed refresh and keeps the cards", async () => {
    const user = userEvent.setup();
    refreshChannels.mockResolvedValue({});

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't refresh your connections.");
    expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
  });

  test("the refresh error belongs to the listing it failed for, not to the next one picked", async () => {
    const user = userEvent.setup();
    getHostListings.mockResolvedValue({ listings: [LIVE_LISTING, listing("p2", "Beach Apartment")] });
    refreshChannels.mockRejectedValue(new Error("boom"));

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Property" }), "p2");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("a failed refresh keeps the cards, says so, and the next successful refresh clears the message", async () => {
    const user = userEvent.setup();
    refreshChannels.mockRejectedValueOnce(new Error("boom"));
    refreshChannels.mockResolvedValue({ listing: LIVE_LISTING });

    render(<PlatformCardsSection />);
    await screen.findByText("Booking.com");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't refresh your connections.");
    expect(within(cardFor("Booking.com")).getByText("Live")).toBeInTheDocument();
    expect(console.error).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
