import { DISCONNECT_ERROR_MESSAGE, classifyDisconnectError } from "./disconnectErrors";

const requestError = (status, errorCode) => Object.assign(new Error("failed"), { status, responseBody: { errorCode } });

describe("classifyDisconnectError", () => {
  test.each([
    [
      "a channel that is gone",
      requestError(404, "DISTRIBUTION_CHANNEL_NOT_FOUND"),
      true,
      "This connection is no longer there. We refreshed your listing.",
    ],
    [
      "a listing that is not turned on",
      requestError(409, "DISTRIBUTION_NOT_TURNED_ON"),
      true,
      "This listing isn't turned on, so there's nothing to turn off.",
    ],
    [
      "a try again, where nothing changed",
      requestError(503, "DISTRIBUTION_TRY_AGAIN"),
      false,
      "Turning off didn't go through and nothing changed. Try again.",
    ],
    [
      "a backend that is not configured",
      requestError(503, "DISTRIBUTION_NOT_CONFIGURED"),
      false,
      "Turning off isn't available right now. Try again later or contact support.",
    ],
    [
      "a listing that is not found",
      requestError(404, "DISTRIBUTION_LISTING_NOT_FOUND"),
      true,
      "We couldn't find this listing.",
    ],
    [
      "a listing that is not the host's",
      requestError(403, "DISTRIBUTION_LISTING_NOT_OWNED"),
      false,
      "You don't have access to this listing.",
    ],
  ])("%s", (_name, error, refresh, message) => {
    expect(classifyDisconnectError(error)).toEqual({ refresh, message });
  });

  test.each([
    ["the same status with another code", requestError(409, "SOMETHING_ELSE"), false],
    ["a 404 with no code", requestError(404, undefined), false],
    ["a 500 with an unknown code", requestError(500, "DISCONNECT_FAILED"), true],
    ["a 503 with no code", requestError(503, undefined), true],
    ["a 400", requestError(400, undefined), false],
    ["a network error without a status", new Error("Failed to fetch"), false],
    ["nothing at all", undefined, false],
  ])("%s gets the generic message, and a refresh only for a server error", (_name, error, refresh) => {
    expect(classifyDisconnectError(error)).toEqual({ refresh, message: DISCONNECT_ERROR_MESSAGE });
  });
});
