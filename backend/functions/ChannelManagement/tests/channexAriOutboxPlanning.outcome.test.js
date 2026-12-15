import {
  OUTCOME,
  classifySyncResponse,
  worstOutcome,
} from "../../.shared/channelManagement/utils/channexAriOutboxPlanning.js";

const answer = (statusCode, body) => ({ statusCode, response: body });
const withResults = (statusCode, results, extra = {}) =>
  answer(statusCode, { ready: true, overallSuccess: false, steps: [{ results }], ...extra });

describe("classifySyncResponse", () => {
  test("a sent change is PROCESSED and keeps the Channex task ids", () => {
    const result = answer(200, { ready: true, overallSuccess: true, taskIds: ["task-1"], steps: [] });

    expect(classifySyncResponse(result)).toEqual({ outcome: OUTCOME.PROCESSED, reason: null, taskIds: ["task-1"] });
  });

  test("a 2xx push with warnings (success: false, httpStatus 200) still counts as sent", () => {
    const result = withResults(500, [{ success: false, httpStatus: 200 }], { taskIds: ["task-2"] });

    expect(classifySyncResponse(result)).toEqual({ outcome: OUTCOME.PROCESSED, reason: null, taskIds: ["task-2"] });
  });

  test("a property that is no longer mapped is SKIPPED", () => {
    expect(classifySyncResponse(answer(200, { ready: false })).outcome).toBe(OUTCOME.SKIPPED);
  });

  test.each([401, 403])("a rejected API key (%i) is FAILED: retrying cannot help", (httpStatus) => {
    const result = withResults(500, [{ success: false, httpStatus, errorCode: "CHANNEX_UNAUTHORIZED" }]);

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.FAILED, reason: "CHANNEX_UNAUTHORIZED" });
  });

  test.each([429, 500, 503])("a temporary problem (%i) is tried again", (httpStatus) => {
    const result = withResults(500, [{ success: false, httpStatus, errorCode: "CHANNEX_TEMPORARY" }]);

    expect(classifySyncResponse(result).outcome).toBe(OUTCOME.RETRY);
  });

  test("a timeout, which has no HTTP status, is tried again", () => {
    const result = withResults(500, [{ success: false, httpStatus: null, errorCode: "CHANNEX_PUSH_REQUEST_TIMEOUT" }]);

    expect(classifySyncResponse(result).outcome).toBe(OUTCOME.RETRY);
  });

  test("any other 4xx is FAILED, because the request itself is wrong", () => {
    const result = withResults(500, [{ success: false, httpStatus: 422, errorCode: "CHANNEX_INVALID" }]);

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.FAILED, reason: "CHANNEX_INVALID" });
  });

  test("an error before any call (missing credentials) is FAILED", () => {
    const result = answer(409, { ready: true, errorCode: "CHANNEX_RECONNECT_REQUIRED" });

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.FAILED, reason: "CHANNEX_RECONNECT_REQUIRED" });
  });

  test("a local throw with no provider results (500, CHANNEX_CALENDAR_CHANGE_SYNC_FAILED) is tried again", () => {
    const result = answer(500, { ready: true, errorCode: "CHANNEX_CALENDAR_CHANGE_SYNC_FAILED", steps: [] });

    expect(classifySyncResponse(result)).toMatchObject({
      outcome: OUTCOME.RETRY,
      reason: "CHANNEX_CALENDAR_CHANGE_SYNC_FAILED",
    });
  });

  test("a secret that could not be read (409, CHANNEX_SECRET_READ_FAILED) is tried again", () => {
    const result = answer(409, { ready: true, errorCode: "CHANNEX_SECRET_READ_FAILED" });

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.RETRY, reason: "CHANNEX_SECRET_READ_FAILED" });
  });
});

describe("classifySyncResponse, review fixes", () => {
  test("any 5xx before a provider call is retried, e.g. a failed mapping read", () => {
    const result = answer(500, { ready: true, errorCode: "CHANNEX_ARI_TARGETS_FAILED" });

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.RETRY, reason: "CHANNEX_ARI_TARGETS_FAILED" });
  });

  test("a 200 where nothing was sent to Channex is FAILED, not recorded as sent", () => {
    const result = answer(200, { ready: true, calledProvider: false, overallSuccess: false });

    expect(classifySyncResponse(result)).toMatchObject({ outcome: OUTCOME.FAILED, reason: "CHANNEX_NOTHING_SENT" });
  });
});

// Monitoring test of 30 Nov: Channex answered 200 "Success" with a warning and no task for a
// property it does not know, so the change reached no one while the row said PROCESSED.
describe("classifySyncResponse, a 2xx with warnings", () => {
  const notFound = { warning: { property_id: ["Not found property for this change"] }, date_from: "2027-01-12" };
  const pushWithWarning = (taskId) => ({
    success: false,
    httpStatus: 200,
    providerStatus: "ACCEPTED_WITH_WARNINGS",
    taskId,
    warnings: [notFound],
  });

  test("a push of which Channex accepted nothing (a warning and no task) is FAILED with the warning as reason", () => {
    const result = withResults(500, [pushWithWarning(null)], { taskIds: [] });

    expect(classifySyncResponse(result)).toMatchObject({
      outcome: OUTCOME.FAILED,
      reason: "CHANNEX_WARNING property_id: Not found property for this change",
    });
  });

  test("a warning sent as plain text is kept readable in the reason", () => {
    const textWarning = { ...pushWithWarning(null), warnings: [{ warning: "Not found property for this change" }] };
    const result = withResults(500, [textWarning], { taskIds: [] });

    expect(classifySyncResponse(result).reason).toBe("CHANNEX_WARNING Not found property for this change");
  });

  test("a push Channex accepted with a remark (a warning and a task) stays PROCESSED", () => {
    const result = withResults(500, [pushWithWarning("task-3")], { taskIds: ["task-3"] });

    expect(classifySyncResponse(result)).toEqual({ outcome: OUTCOME.PROCESSED, reason: null, taskIds: ["task-3"] });
  });

  test("a rate limit in the same answer is still tried again, so its unsent part is not dropped", () => {
    const limited = { success: false, httpStatus: 429, errorCode: "CHANNEX_RATE_LIMITED" };
    const result = withResults(500, [pushWithWarning(null), limited], { taskIds: [] });

    expect(classifySyncResponse(result).outcome).toBe(OUTCOME.RETRY);
  });
});

describe("worstOutcome", () => {
  test("one retry among successes sends everything again, which is harmless", () => {
    expect(worstOutcome([OUTCOME.PROCESSED, OUTCOME.RETRY])).toBe(OUTCOME.RETRY);
  });

  // A row can go out in several calls; while one of them still has to be retried, the
  // row must stay alive, or the unsent part is lost. Exhaustion still ends it (#3280).
  test.each([
    [OUTCOME.FAILED, [OUTCOME.RETRY, OUTCOME.FAILED]],
    [OUTCOME.SKIPPED, [OUTCOME.SKIPPED, OUTCOME.RETRY]],
  ])("a retry outweighs %s, so the unsent part is not dropped", (_, outcomes) => {
    expect(worstOutcome(outcomes)).toBe(OUTCOME.RETRY);
  });

  test("an unmapped property outweighs a hard failure", () => {
    expect(worstOutcome([OUTCOME.FAILED, OUTCOME.SKIPPED])).toBe(OUTCOME.SKIPPED);
  });

  test("all successes stay PROCESSED", () => {
    expect(worstOutcome([OUTCOME.PROCESSED, OUTCOME.PROCESSED])).toBe(OUTCOME.PROCESSED);
  });
});
