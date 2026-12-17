/**
 * @jest-environment jsdom
 */

import downloadReservationReceiptPdf from "./downloadReservationReceiptPdf";

// Records every text the receipt writes; any other jsPDF call is a no-op.
const writtenTexts = [];
jest.mock("jspdf", () => ({
  jsPDF: function FakeJsPdf() {
    return new Proxy(
      {
        text: (value) => writtenTexts.push(...[].concat(value)),
        splitTextToSize: (value) => [String(value)],
        getTextWidth: () => 10,
      },
      { get: (target, name) => (name in target ? target[name] : () => {}) }
    );
  },
}));

const receipt = {
  bookingId: "booking-1",
  reservationId: "booking-1",
  confirmationCode: "bookin",
  statusLabel: "Confirmed",
  channel: "Channex",
  title: "Test Apartment",
  arrivalDate: "2026-12-10",
  departureDate: "2026-12-12",
  pricePerNight: 15000,
  nights: 2,
  cleaningFee: 0,
  total: 300,
  paymentStatusLabel: "Collected by the channel",
  paymentMethod: "Paid via BookingCom",
  paymentDate: Date.UTC(2026, 9, 13, 12),
  houseRules: [],
};

describe("downloadReservationReceiptPdf payment section", () => {
  const OriginalImage = global.Image;

  beforeEach(() => {
    writtenTexts.length = 0;
    // jsdom never loads images, so the logo fails fast instead of waiting forever.
    global.Image = class {
      set src(_value) {
        setTimeout(() => this.onerror?.(new Error("no image in tests")));
      }
    };
  });

  afterEach(() => {
    global.Image = OriginalImage;
  });

  // The OTA sends only its total (#3483); a Domits nightly rate next to it would not add up.
  test("leaves out the rate, nights and cleaning fee when the receipt has no price breakdown", async () => {
    await downloadReservationReceiptPdf({ ...receipt, showPriceBreakdown: false });

    expect(writtenTexts).toContain("Total:");
    expect(writtenTexts).not.toContain("Rate per night:");
    expect(writtenTexts).not.toContain("Nights:");
    expect(writtenTexts).not.toContain("Cleaning fee:");
  });

  // A receipt without a currency is a Domits booking or one from before #3583, so it stays in euros.
  test.each([
    { currency: "GBP", expected: "GBP 300.00" },
    { currency: undefined, expected: "EUR 300.00" },
  ])("writes the total with its currency code: $expected", async ({ currency, expected }) => {
    await downloadReservationReceiptPdf({ ...receipt, currency, showPriceBreakdown: false });

    expect(writtenTexts).toContain(expected);
  });

  test("writes a dash, not EUR 0.00, for a total it does not know", async () => {
    await downloadReservationReceiptPdf({ ...receipt, total: null, showPriceBreakdown: false });
    expect(writtenTexts[writtenTexts.indexOf("Total:") + 1]).toBe("-");
  });

  test("keeps the price breakdown for a Domits booking", async () => {
    await downloadReservationReceiptPdf(receipt);

    expect(writtenTexts).toContain("Rate per night:");
    expect(writtenTexts).toContain("Cleaning fee:");
  });

  test("labels the date with the label the receipt carries", async () => {
    await downloadReservationReceiptPdf({ ...receipt, paymentDateLabel: "Cancelled on" });

    expect(writtenTexts).toContain("Cancelled on:");
    expect(writtenTexts).not.toContain("Payment date:");
  });

  test("includes refund status when the receipt has one", async () => {
    await downloadReservationReceiptPdf({
      ...receipt,
      refundStatusLabel: "Refund status",
      refundStatusText: "Partially refunded",
    });

    expect(writtenTexts).toContain("Refund status:");
    expect(writtenTexts).toContain("Partially refunded");
  });

  test("omits refund status when the receipt has none", async () => {
    await downloadReservationReceiptPdf(receipt);

    expect(writtenTexts).not.toContain("Refund status:");
  });

  test("leaves out the payment date and method rows of a receipt that has neither", async () => {
    await downloadReservationReceiptPdf({ ...receipt, paymentDate: null, paymentMethod: null });

    expect(writtenTexts).toContain("Payment status:");
    expect(writtenTexts).not.toContain("Payment date:");
    expect(writtenTexts).not.toContain("Payment method:");
  });

  test("falls back to the payment date label", async () => {
    await downloadReservationReceiptPdf(receipt);

    expect(writtenTexts).toContain("Payment date:");
  });
});
