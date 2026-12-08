import { getReservationStatus } from "./useHostDashboardData";

const TODAY = new Date(2026, 11, 8);
const upcoming = (statusRaw) => ({
  statusRaw,
  arrivalDate: new Date(2026, 11, 20),
  departureDate: new Date(2026, 11, 22),
});

describe("host dashboard reservation status", () => {
  test("shows Reserved for an upcoming booking that waits for payment", () => {
    expect(getReservationStatus(upcoming("Awaiting Payment"), TODAY)).toBe("Reserved");
  });

  test("keeps the stored status for other upcoming bookings", () => {
    expect(getReservationStatus(upcoming("Paid"), TODAY)).toBe("Paid");
  });

  test("shows the arrival day before the payment status", () => {
    const arrivingToday = { ...upcoming("Awaiting Payment"), arrivalDate: TODAY };

    expect(getReservationStatus(arrivingToday, TODAY)).toBe("Arriving today");
  });
});
