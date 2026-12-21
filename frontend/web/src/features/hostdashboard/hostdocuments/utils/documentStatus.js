import { todayUtc } from "../../hostowners/utils/utcDate";
import { DOCUMENT_DISPLAY_STATUSES } from "./documentConstants";

const hasExpirationDate = (expirationDate) => Number.isSafeInteger(expirationDate) && expirationDate >= 0;

export const displayStatusOf = (expirationDate, now) => {
  if (!hasExpirationDate(expirationDate)) {
    return DOCUMENT_DISPLAY_STATUSES.ACTIVE;
  }
  const isPastExpirationDay = todayUtc(expirationDate) < todayUtc(now);
  return isPastExpirationDay ? DOCUMENT_DISPLAY_STATUSES.EXPIRED : DOCUMENT_DISPLAY_STATUSES.ACTIVE;
};
