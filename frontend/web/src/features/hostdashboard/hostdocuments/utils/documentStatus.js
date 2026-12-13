import { DAY_MS, todayUtc } from "../../hostowners/utils/utcDate";
import { DOCUMENT_DISPLAY_STATUSES, EXPIRING_SOON_DAYS } from "./documentConstants";

const hasExpirationDate = (expirationDate) => Number.isSafeInteger(expirationDate) && expirationDate >= 0;

export const displayStatusOf = (expirationDate, now) => {
  if (!hasExpirationDate(expirationDate)) {
    return DOCUMENT_DISPLAY_STATUSES.ACTIVE;
  }
  const today = todayUtc(now);
  const expirationDay = todayUtc(expirationDate);
  if (expirationDay < today) {
    return DOCUMENT_DISPLAY_STATUSES.EXPIRED;
  }
  if (expirationDay <= today + EXPIRING_SOON_DAYS * DAY_MS) {
    return DOCUMENT_DISPLAY_STATUSES.EXPIRING_SOON;
  }
  return DOCUMENT_DISPLAY_STATUSES.ACTIVE;
};
