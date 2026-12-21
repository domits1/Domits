import { renderHook, waitFor } from "@testing-library/react";
import { getAccessToken } from "../../../../services/getAccessToken";
import getReservationsFromToken from "../../services/getReservationsFromToken";
import { useCalendarBookings } from "./useCalendarBookings";

jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: jest.fn() }));
jest.mock("../../services/getReservationsFromToken", () => jest.fn());

const payload = [
  {
    id: "property-1",
    res: { response: [{ status: "Accepted", arrivaldate: Date.UTC(2026, 11, 20), departuredate: Date.UTC(2026, 11, 22) }] },
  },
];

describe("useCalendarBookings", () => {
  beforeEach(() => {
    getAccessToken.mockReturnValue("token");
  });

  test("is loading until the bookings have arrived, then ready with the booked days", async () => {
    getReservationsFromToken.mockResolvedValue(payload);

    const { result } = renderHook(() => useCalendarBookings());

    expect(result.current.bookingsStatus).toBe("loading");
    await waitFor(() => expect(result.current.bookingsStatus).toBe("ready"));
    expect(result.current.bookedDateKeysByPropertyId["property-1"]).toEqual(["2026-12-20", "2026-12-21"]);
  });

  test("is ready without booked days when the host has no bookings", async () => {
    getReservationsFromToken.mockResolvedValue("Data not found");

    const { result } = renderHook(() => useCalendarBookings());

    await waitFor(() => expect(result.current.bookingsStatus).toBe("ready"));
    expect(result.current.bookedDateKeysByPropertyId).toEqual({});
  });

  test("failed when the request fails", async () => {
    getReservationsFromToken.mockRejectedValue(new Error("offline"));

    const { result } = renderHook(() => useCalendarBookings());

    await waitFor(() => expect(result.current.bookingsStatus).toBe("failed"));
  });

  test("failed when there is no session", async () => {
    getAccessToken.mockReturnValue(null);

    const { result } = renderHook(() => useCalendarBookings());

    await waitFor(() => expect(result.current.bookingsStatus).toBe("failed"));
    expect(getReservationsFromToken).not.toHaveBeenCalled();
  });
});
