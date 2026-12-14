import { formatClockTime } from "./formatClockTime";

const cleanTime = (value) =>
  String(value || "")
    .replaceAll(/\s+/g, " ")
    .trim();

export const readSiteCheckOutText = (checkInDetails) =>
  cleanTime(checkInDetails?.checkOut?.till || checkInDetails?.checkOut?.from);

export const readSiteStayTimes = (checkInDetails) => ({
  checkInTime: formatClockTime(cleanTime(checkInDetails?.checkIn?.from)),
  checkOutTime: formatClockTime(readSiteCheckOutText(checkInDetails)),
});
