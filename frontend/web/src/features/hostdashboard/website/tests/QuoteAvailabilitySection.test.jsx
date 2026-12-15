import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import QuoteAvailabilitySection from "../rendering/booking/QuoteAvailabilitySection";
import { WebsitePublicQuoteError, requestPublicWebsiteQuote } from "../services/websitePublicQuoteService";
import { WebsitePublicBookingError, requestPublicSiteBooking } from "../services/websitePublicBookingService";
import { formatStayDate } from "../rendering/booking/quoteSelection";
import "../rendering/AvailabilityCalendarPreview";

jest.mock("../services/websitePublicQuoteService", () => {
  const actual = jest.requireActual("../services/websitePublicQuoteService");
  return { ...actual, requestPublicWebsiteQuote: jest.fn() };
});

jest.mock("../services/websiteVisitorId", () => ({
  getOrCreateVisitorId: () => "visitor-test",
}));

jest.mock("../services/websitePublicBookingService", () => {
  const actual = jest.requireActual("../services/websitePublicBookingService");
  return { ...actual, requestPublicSiteBooking: jest.fn() };
});

const padDatePart = (value) => String(value).padStart(2, "0");
const toKey = (date) => `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;

const today = new Date();
const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
const checkInDate = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1);
const checkOutDate = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 4);
const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(nextMonth);

const MODEL = {
  site: { title: "Cliff House" },
  stay: { guests: 4, minimumStay: 2 },
  host: { name: "Host", whatsapp: { isAvailable: false } },
  calendarSection: { title: "Availability", description: "Pick your dates.", showPanel: true },
  availability: {
    externalBlockedDates: [],
    unavailableDateKeys: [],
    blockedDateCount: 0,
    syncSummary: "",
    blockedDateSummary: "",
    callout: "",
  },
};

const QUOTE = {
  quoteId: "quote_1",
  checkIn: toKey(checkInDate),
  checkOut: toKey(checkOutDate),
  nights: 3,
  guestCount: 2,
  priceBreakdown: {
    currency: "EUR",
    nightlyBaseTotal: 57000,
    cleaningFee: 5000,
    discounts: [],
    taxes: [],
    fees: [],
    total: 62000,
  },
  expiresAt: "2099-01-01T10:30:00.000Z",
  quoteToken: "qtok",
};

const renderSection = (model = MODEL) =>
  render(
    <QuoteAvailabilitySection
      model={model}
      siteId="site-1"
      variant="panorama"
      templateKey="panorama-landing"
    />
  );

// The calendar is loaded with React.lazy; the first render waits for that module, which
// under a full parallel test run can take longer than the default one second.
const waitForCalendar = () => screen.findByRole("button", { name: "Show next months" }, { timeout: 5000 });

const selectStay = async () => {
  await waitForCalendar();
  fireEvent.click(screen.getByRole("button", { name: `${monthLabel} 1, Available` }));
  fireEvent.click(screen.getByRole("button", { name: `${monthLabel} 4, Available` }));
};

describe("QuoteAvailabilitySection", () => {
  beforeEach(() => {
    requestPublicWebsiteQuote.mockReset();
  });

  it("lets a guest pick a stay on the calendar and fetch the server price", async () => {
    requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
    renderSection();

    await selectStay();
    expect(screen.getByText(/3 nights/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));

    expect(await screen.findByText("€620")).toBeInTheDocument();
    expect(requestPublicWebsiteQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        siteId: "site-1",
        checkIn: toKey(checkInDate),
        checkOut: toKey(checkOutDate),
        guests: 2,
        sessionId: "visitor-test",
      })
    );
  });

  it("marks the price stale when the selection changes afterwards", async () => {
    requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
    renderSection();

    await selectStay();
    fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));
    await screen.findByText("€620");

    fireEvent.click(screen.getByRole("button", { name: /add a guest/i }));

    expect(screen.getByText("Selection changed — check again")).toBeInTheDocument();
  });

  it.each([
    ["four months out on that month", 4, 4],
    ["past its navigation on the last months it shows", 20, 10],
  ])("opens the calendar of a carried stay %s", async (_, monthsOut, shownOffset) => {
    requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
    const checkIn = toKey(new Date(today.getFullYear(), today.getMonth() + monthsOut, 10));
    const checkOut = toKey(new Date(today.getFullYear(), today.getMonth() + monthsOut, 14));
    const shownMonth = new Date(today.getFullYear(), today.getMonth() + shownOffset, 1);
    const shownLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(shownMonth);
    render(
      <QuoteAvailabilitySection
        model={MODEL}
        siteId="site-1"
        variant="panorama"
        templateKey="panorama-landing"
        initialStay={{ checkIn, checkOut, guests: 2 }}
      />
    );

    const firstDay = await screen.findByRole("button", { name: new RegExp(`^${shownLabel} 1,`) }, { timeout: 5000 });
    expect(firstDay).toBeVisible();
  });

  it("does not offer the request form when the returned quote is for another stay", async () => {
    requestPublicWebsiteQuote.mockResolvedValue({ ...QUOTE, checkIn: "2030-01-01", checkOut: "2030-01-04" });
    renderSection();

    await selectStay();
    fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));

    expect(await screen.findByText("Selection changed — check again")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request to book" })).not.toBeInTheDocument();
  });

  it("links the quoted stay to the request page in place of the short form when the site has that page", async () => {
    requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
    const buildRequestHref = ({ checkIn, checkOut, guests }) => `/request/${checkIn}/${checkOut}/${guests}`;
    render(
      <QuoteAvailabilitySection
        model={MODEL}
        siteId="site-1"
        variant="panorama"
        templateKey="panorama-landing"
        buildRequestHref={buildRequestHref}
      />
    );

    await selectStay();
    fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));

    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute(
      "href",
      `/request/${QUOTE.checkIn}/${QUOTE.checkOut}/2`
    );
    expect(screen.queryByLabelText("Your name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Request to book" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /add a guest/i }));

    expect(screen.queryByRole("link", { name: "Request to book" })).toBeNull();
  });

  it("clears the selection when the server reports the dates as unavailable", async () => {
    requestPublicWebsiteQuote.mockRejectedValue(
      new WebsitePublicQuoteError({ code: "unavailable_dates", message: "Taken.", status: 409, requestId: "req-1" })
    );
    renderSection();

    await selectStay();
    fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));

    expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();
    expect(screen.getByText("Pick a check-in date")).toBeInTheDocument();
  });

  describe("the contact link when the property cannot be booked online", () => {
    const WHATSAPP_HOST = {
      name: "Host",
      whatsapp: { isAvailable: true, phoneNumber: "+31 6 1234 5678", phoneNumberDigits: "31612345678" },
    };
    const showUnavailableQuote = async (model) => {
      requestPublicWebsiteQuote.mockRejectedValue(
        new WebsitePublicQuoteError({ code: "quote_unavailable", message: "Unavailable.", status: 409, requestId: "req-1" })
      );
      renderSection(model);
      await selectStay();
      fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));
      await screen.findByText("This property can't be booked online right now.");
    };

    it.each([
      ["is on", { chatWidget: true }],
      ["was never changed, which means on", undefined],
    ])("links to the host's WhatsApp while the WhatsApp widget %s", async (_label, visibility) => {
      await showUnavailableQuote({ ...MODEL, host: WHATSAPP_HOST, visibility });

      expect(screen.getByRole("link", { name: "Contact the host" })).toHaveAttribute("href", "https://wa.me/31612345678");
    });

    it("shows no WhatsApp link when the host turned the widget off", async () => {
      await showUnavailableQuote({ ...MODEL, host: WHATSAPP_HOST, visibility: { chatWidget: false } });

      expect(screen.queryByRole("link", { name: "Contact the host" })).not.toBeInTheDocument();
    });
  });

  it("renders a reserved date as a disabled, marked cell that cannot start a stay", async () => {
    const reservedKey = toKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 2));
    renderSection({ ...MODEL, availability: { ...MODEL.availability, unavailableDateKeys: [reservedKey] } });

    await waitForCalendar();
    const reservedCell = screen.getByRole("button", { name: `${monthLabel} 2, Reserved` });
    expect(reservedCell).toBeDisabled();
    expect(reservedCell).toHaveClass("panoramaCalendarCellReserved");

    fireEvent.click(reservedCell);
    expect(screen.getByText("Pick a check-in date")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `${monthLabel} 1, Available` })).toBeEnabled();
  });

  it("lets a reserved date serve as check-out once a check-in is chosen, but not past a blocked night", async () => {
    const dayKey = (day) => toKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day));
    renderSection({
      ...MODEL,
      availability: { ...MODEL.availability, unavailableDateKeys: [dayKey(2), dayKey(3)] },
    });

    await waitForCalendar();
    expect(screen.getByRole("button", { name: `${monthLabel} 2, Reserved` })).toBeDisabled();
    expect(screen.getByRole("button", { name: `${monthLabel} 3, Reserved` })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: `${monthLabel} 1, Available` }));

    const checkOutCandidate = screen.getByRole("button", { name: `${monthLabel} 2, Reserved` });
    expect(checkOutCandidate).toBeEnabled();
    expect(checkOutCandidate).toHaveClass("panoramaCalendarCellReserved");
    expect(screen.getByRole("button", { name: `${monthLabel} 3, Reserved` })).toBeDisabled();

    fireEvent.click(checkOutCandidate);
    expect(screen.getByText(`${formatStayDate(dayKey(1))} → ${formatStayDate(dayKey(2))}`)).toBeInTheDocument();
    expect(screen.getByText("1 night")).toBeInTheDocument();
  });

  describe("booking request", () => {
    const FRESH_QUOTE = {
      ...QUOTE,
      quoteId: "quote_2",
      quoteToken: "qtok2",
      priceBreakdown: { ...QUOTE.priceBreakdown, nightlyBaseTotal: 60000, total: 65000 },
    };
    const RESULT = {
      publicBookingRef: "DBW-ABCDEFGHJK",
      status: "REQUESTED",
      siteId: "site-1",
      checkIn: toKey(checkInDate),
      checkOut: toKey(checkOutDate),
      guests: 2,
      total: 62000,
      currency: "EUR",
    };
    const bookingError = (code, status) =>
      new WebsitePublicBookingError({ code, message: "", status, requestId: "req-1" });

    const getQuote = async () => {
      await selectStay();
      fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));
      await screen.findByText("€620");
    };

    const fillContact = () => {
      fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Guest Name" } });
      fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "guest@example.com" } });
    };

    const submitRequest = () => fireEvent.click(screen.getByRole("button", { name: "Request to book" }));

    beforeEach(() => {
      requestPublicSiteBooking.mockReset();
      globalThis.localStorage.clear();
    });

    it("sends the quoted stay with the guest's details and shows the booking reference", async () => {
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      requestPublicSiteBooking.mockResolvedValue(RESULT);
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByText("Request sent")).toBeInTheDocument();
      expect(screen.getByText("DBW-ABCDEFGHJK")).toBeInTheDocument();
      expect(screen.getByText(/still has to confirm/i)).toBeInTheDocument();
      expect(requestPublicSiteBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          siteId: "site-1",
          quoteToken: "qtok",
          guest: { name: "Guest Name", email: "guest@example.com" },
          sessionId: "visitor-test",
          idempotencyKey: expect.any(String),
        })
      );
    });

    it("validates the contact details before calling the endpoint", async () => {
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      renderSection();

      await getQuote();
      fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "not-an-email" } });
      submitRequest();

      expect(screen.getByText("Please enter your name.")).toBeInTheDocument();
      expect(screen.getByText("Please enter a valid email address.")).toBeInTheDocument();
      expect(requestPublicSiteBooking).not.toHaveBeenCalled();
    });

    it("re-quotes automatically when the price changed and keeps the guest's details", async () => {
      requestPublicWebsiteQuote.mockResolvedValueOnce(QUOTE).mockResolvedValueOnce(FRESH_QUOTE);
      requestPublicSiteBooking.mockRejectedValue(bookingError("quote_expired", 409));
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByText("€650")).toBeInTheDocument();
      expect(screen.getByText(/price changed/i)).toBeInTheDocument();
      expect(requestPublicWebsiteQuote).toHaveBeenCalledTimes(2);
      expect(screen.getByLabelText("Your name")).toHaveValue("Guest Name");
      expect(screen.getByRole("button", { name: "Request to book" })).toBeInTheDocument();
    });

    it("clears the selection and blocks the dates when they were taken meanwhile", async () => {
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      requestPublicSiteBooking.mockRejectedValue(bookingError("unavailable_dates", 409));
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();
      expect(screen.getByText("Pick a check-in date")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${monthLabel} 1,`) }));
      expect(screen.getByText("Pick a check-in date")).toBeInTheDocument();
    });

    it("retries with the same key after a transient failure", async () => {
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      requestPublicSiteBooking.mockRejectedValueOnce(bookingError("network_error", 0)).mockResolvedValueOnce(RESULT);
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't send your request/i);
      fireEvent.click(screen.getByRole("button", { name: /try again/i }));

      expect(await screen.findByText("Request sent")).toBeInTheDocument();
      const [firstCall, secondCall] = requestPublicSiteBooking.mock.calls;
      expect(secondCall[0].idempotencyKey).toBe(firstCall[0].idempotencyKey);
    });

    describe("the house rules", () => {
      const RULES_MODEL = {
        ...MODEL,
        stay: { ...MODEL.stay, checkInLabel: "15:00", checkInTime: "15:00" },
        policies: {
          rules: [
            { rule: "PetsAllowed", value: false },
            { rule: "CookingAllowed", value: "false" },
            { rule: "SmokeDetector", value: true },
          ],
        },
      };
      const houseRulesBox = () =>
        screen.getByRole("checkbox", { name: "I have read the house rules and accept them." });

      it("shows no box and sends no acceptance for a listing without house rules", async () => {
        requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
        requestPublicSiteBooking.mockResolvedValue(RESULT);
        renderSection();

        await getQuote();
        fillContact();
        submitRequest();

        expect(await screen.findByText("Request sent")).toBeInTheDocument();
        expect(screen.queryByRole("group", { name: "House rules" })).not.toBeInTheDocument();
        expect(requestPublicSiteBooking).toHaveBeenCalledWith(expect.objectContaining({ acceptsHouseRules: false }));
      });

      it("lists the house rules as the request form does and sends the request only once they are accepted", async () => {
        requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
        requestPublicSiteBooking.mockResolvedValue(RESULT);
        renderSection(RULES_MODEL);

        await getQuote();
        fillContact();
        submitRequest();

        const rules = screen.getByRole("group", { name: "House rules" });
        expect(Array.from(rules.querySelectorAll("li")).map((rule) => rule.textContent)).toEqual([
          "No pets",
          "No cooking",
          "Check-in from 15:00",
        ]);
        expect(screen.getByText("Please accept the house rules to send your request.")).toBeInTheDocument();
        expect(houseRulesBox()).toHaveAttribute("aria-invalid", "true");
        expect(requestPublicSiteBooking).not.toHaveBeenCalled();

        fireEvent.click(houseRulesBox());
        expect(screen.queryByText("Please accept the house rules to send your request.")).not.toBeInTheDocument();
        submitRequest();

        expect(await screen.findByText("Request sent")).toBeInTheDocument();
        expect(requestPublicSiteBooking).toHaveBeenCalledWith(
          expect.objectContaining({ acceptsHouseRules: true, houseRulesFingerprint: "56e4197d" })
        );
      });

      it.each([
        ["the house rules change", RULES_MODEL.policies.rules, [{ rule: "SmokingAllowed", value: false }]],
        [
          "the rules behind the same shown text change",
          [{ rule: "EventsAllowed", value: false }],
          [{ rule: "PartiesAllowed", value: false }],
        ],
      ])("unticks the box when %s", async (_, rules, changedRules) => {
        requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
        const { rerender } = renderSection({ ...RULES_MODEL, policies: { rules } });
        await getQuote();
        fireEvent.click(houseRulesBox());
        expect(houseRulesBox()).toBeChecked();

        const changed = { ...RULES_MODEL, policies: { rules: changedRules } };
        rerender(
          <QuoteAvailabilitySection
            model={changed}
            siteId="site-1"
            variant="panorama"
            templateKey="panorama-landing"
          />
        );

        expect(houseRulesBox()).not.toBeChecked();
      });

      it("tells the guest to reload the page when the server asks for house rules the page does not show", async () => {
        requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
        requestPublicSiteBooking.mockRejectedValue(bookingError("house_rules_not_accepted", 422));
        renderSection();

        await getQuote();
        fillContact();
        submitRequest();

        expect(await screen.findByText(/Reload the page to read them, accept them/)).toBeInTheDocument();
      });

      it("tells the guest the house rules have changed when the server signed another list", async () => {
        requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
        requestPublicSiteBooking.mockRejectedValue(bookingError("house_rules_changed", 422));
        renderSection(RULES_MODEL);

        await getQuote();
        fillContact();
        fireEvent.click(houseRulesBox());
        submitRequest();

        expect(await screen.findByText("The house rules have changed, please reload the page.")).toBeInTheDocument();
      });
    });

    it("asks for a fresh availability check when the token is rejected", async () => {
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      requestPublicSiteBooking.mockRejectedValue(bookingError("quote_token_invalid", 401));
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByText(/check availability again/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Request to book" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^check availability$/i })).toBeEnabled();
    });

    describe("past and reserved days while a request is sent", () => {
      const PAST_DAY = "November 2026 3, Available";
      const RESERVED_DAY = "December 2026 10, Reserved";

      beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(2026, 10, 15, 10));
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      const expectPastDayGreyAndReservedDayMarked = () => {
        expect(screen.getByRole("button", { name: PAST_DAY })).toBeDisabled();
        expect(screen.getByRole("button", { name: PAST_DAY })).toHaveClass("panoramaCalendarCellPast");
        expect(screen.getByRole("button", { name: RESERVED_DAY })).toBeDisabled();
        expect(screen.getByRole("button", { name: RESERVED_DAY })).toHaveClass("panoramaCalendarCellReserved");
      };

      it("keeps past days disabled and grey before, during and after sending", async () => {
        let resolveBooking;
        requestPublicWebsiteQuote.mockResolvedValue({ ...QUOTE, checkIn: "2026-12-01", checkOut: "2026-12-04" });
        requestPublicSiteBooking.mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveBooking = resolve;
            })
        );
        renderSection({ ...MODEL, availability: { ...MODEL.availability, unavailableDateKeys: ["2026-12-10"] } });

        await waitForCalendar();
        expectPastDayGreyAndReservedDayMarked();

        fireEvent.click(screen.getByRole("button", { name: "December 2026 1, Available" }));
        fireEvent.click(screen.getByRole("button", { name: "December 2026 4, Available" }));
        fireEvent.click(screen.getByRole("button", { name: /^check availability$/i }));
        await screen.findByText(/^€620/);
        fillContact();
        submitRequest();

        expect(await screen.findByRole("button", { name: "Sending…" })).toBeDisabled();
        expectPastDayGreyAndReservedDayMarked();

        await act(async () => {
          resolveBooking({ ...RESULT, checkIn: "2026-12-01", checkOut: "2026-12-04" });
        });

        expect(await screen.findByText("Request sent")).toBeInTheDocument();
        expectPastDayGreyAndReservedDayMarked();
      });
    });

    it("freezes the calendar while the request is in flight and reports the booked dates", async () => {
      let resolveBooking;
      requestPublicWebsiteQuote.mockResolvedValue(QUOTE);
      requestPublicSiteBooking.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveBooking = resolve;
          })
      );
      renderSection();

      await getQuote();
      fillContact();
      submitRequest();

      expect(await screen.findByRole("button", { name: "Sending…" })).toBeDisabled();
      expect(screen.getByRole("button", { name: new RegExp(`^${monthLabel} 8,`) })).toBeDisabled();
      expect(screen.getByText("3 nights")).toBeInTheDocument();

      await act(async () => {
        resolveBooking(RESULT);
      });

      expect(await screen.findByText("Request sent")).toBeInTheDocument();
      expect(
        screen.getByText(`${formatStayDate(RESULT.checkIn)} → ${formatStayDate(RESULT.checkOut)}`)
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(`^${monthLabel} 8,`) })).toBeDisabled();
    });
  });
});
