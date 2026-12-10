import { formatClockTime } from "./formatClockTime";

const cleanTime = (value) =>
  String(value || "")
    .replaceAll(/\s+/g, " ")
    .trim();

export const readSiteStayTimes = (checkInDetails) => ({
  checkInTime: formatClockTime(cleanTime(checkInDetails?.checkIn?.from)),
  checkOutTime: formatClockTime(cleanTime(checkInDetails?.checkOut?.from) || cleanTime(checkInDetails?.checkOut?.till)),
});
