// #3582 and D5: bookings made on an OTA before its channel was connected are not in the Channex booking feed.
// Channex loads them with the channel action load_future_reservations; they then reach Domits through the booking
// webhook like new bookings. Importing twice is harmless: a booking's id is calculated from the Channex
// reservation id, so a second import finds the existing booking.
//
//   channel unreadable or Channex busy ─▶ { done: false }: the caller tries again on the next load of the tab
//   no import action (Vrbo)            ─▶ { done: true } without a call
//   Airbnb                              ─▶ one call per Airbnb listing mapped to this listing's rate plans
//   refused                             ─▶ { done: true, refused: true }, logged for the team: asking again would
//                                          not change the answer, so the caller flags the channel instead

const IMPORT_ACTION = "load_future_reservations";
// The Channels API code for Airbnb (checked on Channex staging, 7 Dec); "ABB" is only the iframe filter code.
const AIRBNB = "AirBNB";

// Only this Domits listing's mappings: one Airbnb channel carries all of a host's listings, and each Domits listing
// imports its own, so N listings make N calls instead of N×N.
const airbnbListingIdsOf = (channel, ratePlanIds) => [
  ...new Set(
    channel.ratePlanMappings
      .filter((mapping) => ratePlanIds.has(mapping.ratePlanId))
      .map((mapping) => mapping?.settings?.listing_id)
      .filter(Boolean)
      .map(String)
  ),
];

export const importExistingBookings = async ({
  channex,
  secret,
  channexChannelId,
  ratePlanIds = [],
  log = console,
}) => {
  const logFailure = (failure, event = "CHANNEX_EXISTING_BOOKINGS_IMPORT_FAILED") =>
    log.error(
      JSON.stringify({
        event,
        channexChannelId,
        errorCode: failure?.errorCode,
      })
    );

  const read = await channex.getChannel(secret, channexChannelId);
  if (!read.success) {
    logFailure(read);
    return { done: false };
  }
  if (!read.channel.actions.includes(IMPORT_ACTION)) return { done: true };

  const calls =
    read.channel.channelCode === AIRBNB
      ? airbnbListingIdsOf(read.channel, new Set(ratePlanIds)).map(
          (listingId) => () => channex.loadFutureReservations(secret, channexChannelId, { listingId })
        )
      : [() => channex.loadFutureReservations(secret, channexChannelId)];

  let done = true;
  let refused = false;
  for (const call of calls) {
    const loaded = await call();
    if (loaded.success) continue;
    if (loaded.retryable) {
      logFailure(loaded);
      done = false;
    } else {
      logFailure(loaded, "CHANNEX_EXISTING_BOOKINGS_IMPORT_REFUSED");
      refused = true;
    }
  }
  return refused ? { done, refused } : { done };
};
