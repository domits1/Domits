import { trackEvent } from "./trackEvent";

afterEach(() => {
  delete globalThis.dataLayer;
});

describe("trackEvent", () => {
  test("pushes { event, ...params } onto the dataLayer", () => {
    globalThis.dataLayer = [];

    trackEvent("some_event", { a: 1, b: "two" });

    expect(globalThis.dataLayer).toEqual([{ event: "some_event", a: 1, b: "two" }]);
  });

  test("creates the dataLayer when it is missing", () => {
    delete globalThis.dataLayer;

    trackEvent("some_event", { a: 1 });

    expect(globalThis.dataLayer).toEqual([{ event: "some_event", a: 1 }]);
  });

  test("returns true when the push succeeds", () => {
    expect(trackEvent("some_event", {})).toBe(true);
  });

  test("returns false and does not throw when push throws", () => {
    globalThis.dataLayer = {
      push: () => {
        throw new Error("blocked");
      },
    };

    expect(trackEvent("some_event", {})).toBe(false);
  });
});
