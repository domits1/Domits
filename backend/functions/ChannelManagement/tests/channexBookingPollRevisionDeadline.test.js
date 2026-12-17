import {
  START_MS,
  buildFeed,
  buildImportService,
  freezeNowAtStart,
  pullForProperty,
  revisions,
  spyOnRevisionProcessing,
} from "./fixtures/channexBookingPullFixtures.js";

// A poll that starts a listing just before its budget must not keep importing bookings
// (fetch + acknowledge, up to 8 s each) past the Lambda's 60 seconds.
describe("Channex booking poll: deadline between revisions", () => {
  freezeNowAtStart();

  test("stops before the next revision once the poll's revision deadline has passed, and stays on one feed page", async () => {
    const feed = buildFeed({ waiting: revisions(3) });
    const service = buildImportService({ listBookingRevisionFeed: feed.listBookingRevisionFeed });
    const processed = spyOnRevisionProcessing(service, feed, { msPerRevision: 10_000 });

    const result = await pullForProperty(service, { revisionDeadlineMs: START_MS + 15_000 });

    expect(processed).toEqual(["r-1", "r-2"]);
    expect(feed.requestedPages).toEqual([null]);
    // Not a clean run: r-3 waits unacknowledged in the feed for the next poll.
    expect(result.response.overallSuccess).toBe(false);
    expect(result.response.stoppedAtDeadline).toBe(true);
  });

  test("without a revision deadline the poll imports every revision on the page", async () => {
    const feed = buildFeed({ waiting: revisions(3) });
    const service = buildImportService({ listBookingRevisionFeed: feed.listBookingRevisionFeed });
    const processed = spyOnRevisionProcessing(service, feed, { msPerRevision: 10_000 });

    const result = await pullForProperty(service);

    expect(processed).toEqual(["r-1", "r-2", "r-3"]);
    expect(result.response.overallSuccess).toBe(true);
  });
});
