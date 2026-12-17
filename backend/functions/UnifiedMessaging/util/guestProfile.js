const GUEST_WITHOUT_PROFILE = /^(?:dbw-|[A-Z]+_GUEST:)/;

export const hasProfile = (guestId) => Boolean(guestId) && !GUEST_WITHOUT_PROFILE.test(guestId);
