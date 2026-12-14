import { resolveGuestScreening } from "../utils/guestScreeningContent";

const STATUSES = ["PASSED", "FLAGGED", "FAILED", "PENDING", "UNAVAILABLE", "NOT_SCREENED"];
const LANGUAGES = ["en", "nl", "de", "es"];
const COMBINATIONS = LANGUAGES.flatMap((language) => STATUSES.map((status) => [status, language]));

describe("the text of a guest screening", () => {
  test.each(COMBINATIONS)("%s has a label and an explanation in %s", (status, language) => {
    const { t, label, text } = resolveGuestScreening({ status, reason: null }, language);

    expect(t.title).toBeTruthy();
    expect(t.reasonLabel).toBeTruthy();
    expect(label).toBeTruthy();
    expect(text).toBeTruthy();
  });

  test.each(LANGUAGES)("every status has its own label in %s", (language) => {
    const labels = STATUSES.map((status) => resolveGuestScreening({ status }, language).label);

    expect(new Set(labels).size).toBe(STATUSES.length);
  });

  test.each(LANGUAGES)("only a flagged or failed guest asks the host to do something in %s", (language) => {
    const withNextStep = STATUSES.filter((status) => resolveGuestScreening({ status }, language).nextStep);

    expect(withNextStep).toEqual(["FLAGGED", "FAILED"]);
  });

  test.each(LANGUAGES)("a guest that was not screened is told Truvi could not check the booking in %s", (language) => {
    expect(resolveGuestScreening({ status: "NOT_SCREENED" }, language).text).toMatch(/^Truvi /);
  });

  test("a guest that was not screened gets no cause, because the backend skips for more than one reason", () => {
    expect(resolveGuestScreening({ status: "NOT_SCREENED" }, "en").text).toBe(
      "Truvi could not check this booking. This says nothing about the guest."
    );
  });

  test.each([undefined, "fr"])("falls back to English for language %p", (language) => {
    expect(resolveGuestScreening({ status: "PASSED" }, language).label).toBe("Screening passed");
  });

  test.each([[null], [undefined], [{}], [{ status: "SOMETHING_NEW" }], [{ status: "toString" }]])("shows nothing for %p", (screening) => {
    expect(resolveGuestScreening(screening, "en")).toBeNull();
  });
});
