import { useEffect, useState } from "react";

import { getAccessToken } from "../../../../services/getAccessToken";
import getReservationsFromToken from "../../services/getReservationsFromToken";
import { buildBookedDateMap } from "./hostCalendarHelpers";

export const useCalendarBookings = () => {
  const [bookedDateKeysByPropertyId, setBookedDateKeysByPropertyId] = useState({});
  const [bookingsStatus, setBookingsStatus] = useState("loading");

  useEffect(() => {
    let mounted = true;

    const loadBookings = async () => {
      const token = getAccessToken();
      if (!token) {
        setBookingsStatus("failed");
        return;
      }

      try {
        const bookingsPayload = await getReservationsFromToken(token);
        if (!mounted) {
          return;
        }
        if (bookingsPayload !== "Data not found") {
          setBookedDateKeysByPropertyId(buildBookedDateMap(bookingsPayload));
        }
        setBookingsStatus("ready");
      } catch {
        if (mounted) {
          setBookedDateKeysByPropertyId({});
          setBookingsStatus("failed");
        }
      }
    };

    loadBookings();

    return () => {
      mounted = false;
    };
  }, []);

  return {
    bookedDateKeysByPropertyId,
    bookingsStatus,
  };
};
