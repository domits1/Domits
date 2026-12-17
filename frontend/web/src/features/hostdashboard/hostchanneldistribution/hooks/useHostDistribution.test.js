import { act, renderHook } from "@testing-library/react";
import { HOST_DISTRIBUTION_STATE, READ_TIMEOUT_MS, useHostDistribution } from "./useHostDistribution";
import { getHostListings, refreshChannels } from "../services/hostDistributionApi";

jest.mock("../services/hostDistributionApi");

const OLD_LISTING = { propertyId: "p1", name: "old" };
const NEW_LISTING = { propertyId: "p1", name: "new" };

const deferred = () => {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const flush = () => act(async () => {});
const pass = (ms) => act(async () => jest.advanceTimersByTime(ms));

const renderLoaded = async () => {
  getHostListings.mockResolvedValueOnce({ listings: [OLD_LISTING] });
  const view = renderHook(() => useHostDistribution());
  await flush();
  return view;
};

describe("useHostDistribution read timeouts", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.resetAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("first load", () => {
    it("ends in the load error when no answer arrives", async () => {
      getHostListings.mockReturnValue(new Promise(() => {}));
      const { result } = renderHook(() => useHostDistribution());
      expect(result.current.loadState).toBe(HOST_DISTRIBUTION_STATE.LOADING);

      await pass(READ_TIMEOUT_MS);

      expect(result.current.loadState).toBe(HOST_DISTRIBUTION_STATE.ERROR);
      expect(console.error).toHaveBeenCalled();
    });

    it("ignores an answer that arrives after the timeout", async () => {
      const late = deferred();
      getHostListings.mockReturnValue(late.promise);
      const { result } = renderHook(() => useHostDistribution());
      await pass(READ_TIMEOUT_MS);

      await act(async () => late.resolve({ listings: [NEW_LISTING] }));

      expect(result.current.loadState).toBe(HOST_DISTRIBUTION_STATE.ERROR);
      expect(result.current.listings).toEqual([]);
    });
  });

  describe("rereadListings", () => {
    it("returns null and keeps the listings when no answer arrives", async () => {
      const { result } = await renderLoaded();
      getHostListings.mockReturnValue(new Promise(() => {}));

      let outcome = "pending";
      act(() => {
        result.current.rereadListings().then((value) => {
          outcome = value;
        });
      });
      await pass(READ_TIMEOUT_MS);

      expect(outcome).toBeNull();
      expect(result.current.listings).toEqual([OLD_LISTING]);
      expect(console.error).toHaveBeenCalled();
    });

    it("ignores an answer that arrives after the timeout", async () => {
      const { result } = await renderLoaded();
      const late = deferred();
      getHostListings.mockReturnValue(late.promise);
      act(() => {
        result.current.rereadListings();
      });
      await pass(READ_TIMEOUT_MS);

      await act(async () => late.resolve({ listings: [NEW_LISTING] }));

      expect(result.current.listings).toEqual([OLD_LISTING]);
    });
  });

  describe("refresh", () => {
    it("ends Refreshing, flags the failure and allows a new refresh when no answer arrives", async () => {
      const { result } = await renderLoaded();
      refreshChannels.mockReturnValueOnce(new Promise(() => {}));

      act(() => {
        result.current.refresh("p1");
      });
      expect(result.current.refreshingPropertyId).toBe("p1");
      await pass(READ_TIMEOUT_MS);

      expect(result.current.refreshingPropertyId).toBeNull();
      expect(result.current.refreshFailedPropertyId).toBe("p1");
      expect(result.current.listings).toEqual([OLD_LISTING]);

      refreshChannels.mockResolvedValueOnce({ listing: NEW_LISTING });
      await act(async () => {
        await result.current.refresh("p1");
      });
      expect(result.current.refreshFailedPropertyId).toBeNull();
      expect(result.current.listings).toEqual([NEW_LISTING]);
    });

    it("ignores an answer that arrives after the timeout", async () => {
      const { result } = await renderLoaded();
      const late = deferred();
      refreshChannels.mockReturnValueOnce(late.promise);
      act(() => {
        result.current.refresh("p1");
      });
      await pass(READ_TIMEOUT_MS);

      await act(async () => late.resolve({ listing: NEW_LISTING }));

      expect(result.current.listings).toEqual([OLD_LISTING]);
      expect(result.current.refreshFailedPropertyId).toBe("p1");
    });
  });
});
