// Inputs: arrival/departure can be timestamps (ms) or ISO date strings
export function calculateNights(arrival, departure) {
  try {
    const msPerDay = 1000 * 60 * 60 * 24;
    const arrivalMs = new Date(arrival).getTime();
    const departureMs = new Date(departure).getTime();

    if (Number.isNaN(arrivalMs) || Number.isNaN(departureMs)) {
      return 1;
    }

    const difference = departureMs - arrivalMs;
    const nights = Math.max(1, Math.ceil(difference / msPerDay));

    return nights;
  } catch (e) {
    return 1;
  }
}

export const isChannexBooking = (booking) => String(booking?.bookingtype || "").toLowerCase() === "channex";

// A Channex booking stores what the guest paid on the OTA (#3483). Null when the booking
// is not from Channex or has no usable amount, so the caller uses its own calculation.
export const resolveChannexBookingTotal = (booking) => {
  const stored = booking?.total_price;
  if (!isChannexBooking(booking) || stored === null || stored === undefined || stored === "") return null;
  const total = Number(stored);
  return Number.isFinite(total) ? total : null;
};

const WEBSITE_BOOKING_SOURCE = "STANDALONE_SITE";

export const isWebsiteBooking = (booking) => booking?.booking_source === WEBSITE_BOOKING_SOURCE;

const readStoredNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export const resolveWebsiteBookingTotal = (booking) =>
  isWebsiteBooking(booking) ? readStoredNumber(booking.total_price) : null;

export const resolveWebsiteBookingCommission = (booking) => {
  const cents = readStoredNumber(booking?.commission_amount_cents);
  return cents === null ? null : cents / 100;
};

export function calculateTotalPayment(rate, arrival, departure) {
  const nights = calculateNights(arrival, departure);
  const numericRate = Number(rate) || 0;
  return numericRate * nights;
}
