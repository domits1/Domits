import { useCallback, useEffect, useRef, useState } from "react";
import { createConnectSession, enableDistribution } from "../services/hostDistributionApi";
import { classifyConnectSessionError } from "../utils/connectErrors";
import { DISTRIBUTION_STATUS } from "../utils/distributionStates";
import { classifyEnableError } from "../utils/enableErrors";
import { isTimeoutError, withTimeout } from "../utils/withTimeout";
import { useDistributionTexts } from "./useDistributionTexts";

export const CONNECT_STEP = {
  IDLE: "idle",
  CHECKLIST: "checklist",
  TIMEZONE: "timezone",
  ENABLING: "enabling",
  CONNECTING: "connecting",
  IFRAME: "iframe",
};

const SESSION_TIMEOUT_MS = 30000;
const ENABLE_TIMEOUT_MS = 60000;

const NO_ERROR = { message: "", propertyId: null };

const IDLE_FLOW = { step: CONNECT_STEP.IDLE, platform: null, listing: null, url: null };

export function useConnectFlow({ refresh, rereadListings }) {
  const texts = useDistributionTexts();
  // Read inside the async callbacks, so a language switch does not rebuild them.
  const textsRef = useRef(texts);
  textsRef.current = texts;
  const [flow, setFlow] = useState(IDLE_FLOW);
  const [error, setError] = useState(NO_ERROR);
  const [unconfirmedSetupPropertyId, setUnconfirmedSetupPropertyId] = useState(null);
  const stepRef = useRef(CONNECT_STEP.IDLE);
  const mountedRef = useRef(true);
  const attemptRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const moveTo = useCallback((next) => {
    stepRef.current = next.step;
    setFlow(next);
  }, []);

  const clearError = useCallback(() => setError(NO_ERROR), []);

  const start = useCallback(
    ({ platform, listing }) => {
      if (stepRef.current !== CONNECT_STEP.IDLE) return;
      setError(NO_ERROR);
      setUnconfirmedSetupPropertyId(null);
      moveTo({ step: CONNECT_STEP.CHECKLIST, platform, listing, url: null });
    },
    [moveTo]
  );

  const cancel = useCallback(() => {
    if (stepRef.current !== CONNECT_STEP.CHECKLIST && stepRef.current !== CONNECT_STEP.TIMEZONE) return;
    moveTo(IDLE_FLOW);
  }, [moveTo]);

  const openSession = useCallback(
    async ({ platform, propertyId }) => {
      const attempt = ++attemptRef.current;
      const isCurrent = () =>
        mountedRef.current && attemptRef.current === attempt && stepRef.current === CONNECT_STEP.CONNECTING;
      moveTo({ step: CONNECT_STEP.CONNECTING, platform, listing: null, url: null, propertyId });
      try {
        const { iframeUrl } = await withTimeout(createConnectSession({ propertyId }), SESSION_TIMEOUT_MS);
        if (!isCurrent()) return;
        moveTo({ step: CONNECT_STEP.IFRAME, platform, listing: null, url: iframeUrl, propertyId });
      } catch (err) {
        console.error("Failed to create a Channex connect session:", err);
        if (!isCurrent()) return;
        const { reread, message } = isTimeoutError(err)
          ? { reread: false, message: textsRef.current.errors.timeout }
          : classifyConnectSessionError(err, textsRef.current);
        setError({ message, propertyId });
        moveTo(IDLE_FLOW);
        if (reread) rereadListings();
      }
    },
    [moveTo, rereadListings]
  );

  const failEnable = useCallback(
    (err, propertyId) => {
      console.error("Failed to turn on distribution for a listing:", err);
      if (!mountedRef.current) return;
      setUnconfirmedSetupPropertyId(null);
      const { reread, message } = isTimeoutError(err)
        ? { reread: true, message: textsRef.current.errors.timeout }
        : classifyEnableError(err, textsRef.current);
      setError({ message, propertyId });
      moveTo(IDLE_FLOW);
      if (reread) rereadListings();
    },
    [moveTo, rereadListings]
  );

  const enableThenConnect = useCallback(
    async ({ platform, propertyId, timezone }) => {
      const attempt = ++attemptRef.current;
      moveTo({ step: CONNECT_STEP.ENABLING, platform, listing: null, url: null, propertyId });
      const isCurrent = () =>
        mountedRef.current && attemptRef.current === attempt && stepRef.current === CONNECT_STEP.ENABLING;
      let enabled;
      try {
        await withTimeout(
          enableDistribution({ propertyId, ...(timezone ? { chosenTimezone: timezone } : {}) }),
          ENABLE_TIMEOUT_MS
        );
        if (!isCurrent()) return;
        const fresh = await rereadListings();
        if (fresh === null && isCurrent()) {
          setUnconfirmedSetupPropertyId(propertyId);
          moveTo(IDLE_FLOW);
          return;
        }
        if (fresh && isCurrent()) setUnconfirmedSetupPropertyId(null);
        enabled = fresh?.find((candidate) => candidate.propertyId === propertyId);
        if (!enabled) throw new Error("The listings read after turning on did not contain the listing.");
      } catch (err) {
        if (isCurrent()) failEnable(err, propertyId);
        return;
      }
      if (!isCurrent()) return;

      if (enabled.distribution?.status !== DISTRIBUTION_STATUS.READY) {
        moveTo(IDLE_FLOW);
        return;
      }
      if (!platform) {
        moveTo(IDLE_FLOW);
        return;
      }
      await openSession({ platform, propertyId });
    },
    [failEnable, moveTo, openSession, rereadListings]
  );

  const enableOrAskTimezone = useCallback(
    async ({ platform, listing }) => {
      const { propertyId } = listing;
      if (listing.distribution?.timezone?.required) {
        if (!listing.distribution.timezone.options?.length) {
          failEnable(new Error("The listing requires a timezone but offered no options."), propertyId);
          return;
        }
        moveTo({ step: CONNECT_STEP.TIMEZONE, platform, listing, url: null });
        return;
      }
      await enableThenConnect({ platform, propertyId });
    },
    [enableThenConnect, failEnable, moveTo]
  );

  const continueFromChecklist = useCallback(async () => {
    if (stepRef.current !== CONNECT_STEP.CHECKLIST) return;
    const { platform, listing } = flow;
    const { propertyId } = listing;

    if (listing.distribution?.status === DISTRIBUTION_STATUS.READY) {
      await openSession({ platform, propertyId });
      return;
    }

    await enableOrAskTimezone({ platform, listing });
  }, [enableOrAskTimezone, flow, openSession]);

  const retry = useCallback(
    async ({ listing }) => {
      if (stepRef.current !== CONNECT_STEP.IDLE) return;
      setError(NO_ERROR);
      await enableOrAskTimezone({ platform: null, listing });
    },
    [enableOrAskTimezone]
  );

  const continueFromTimezone = useCallback(
    async (timezone) => {
      if (stepRef.current !== CONNECT_STEP.TIMEZONE) return;
      const { platform, listing } = flow;
      await enableThenConnect({ platform, propertyId: listing.propertyId, timezone });
    },
    [enableThenConnect, flow]
  );

  const reset = useCallback(() => {
    setUnconfirmedSetupPropertyId(null);
    if (stepRef.current === CONNECT_STEP.IDLE) return;
    moveTo(IDLE_FLOW);
  }, [moveTo]);

  // Every way out of the iframe lands here, whether or not the host finished in Channex.
  const closeIframe = useCallback(() => {
    if (stepRef.current !== CONNECT_STEP.IFRAME) return;
    const { propertyId } = flow;
    moveTo(IDLE_FLOW);
    refresh(propertyId);
  }, [flow, moveTo, refresh]);

  return {
    step: flow.step,
    platform: flow.platform,
    listing: flow.listing,
    propertyId: flow.propertyId ?? flow.listing?.propertyId ?? null,
    url: flow.url,
    errorMessage: error.message,
    errorPropertyId: error.propertyId,
    clearError,
    unconfirmedSetupPropertyId,
    isActive: flow.step !== CONNECT_STEP.IDLE,
    start,
    cancel,
    reset,
    continueFromChecklist,
    continueFromTimezone,
    retry,
    closeIframe,
  };
}
