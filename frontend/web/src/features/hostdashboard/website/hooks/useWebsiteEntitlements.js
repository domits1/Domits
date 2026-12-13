import { useCallback, useEffect, useRef, useState } from "react";
import { WEBSITE_ENTITLEMENT_MULTI_PROPERTY, getWebsiteEntitlements } from "../services/websitePlanService";

export const WEBSITE_ENTITLEMENTS_STATUS = Object.freeze({
  LOADING: "loading",
  READY: "ready",
  UNAVAILABLE: "unavailable",
});

export const WEBSITE_PLANS = Object.freeze({ ELITE: "elite", ESSENTIALS: "essentials" });

export const WEBSITE_PLAN_REFRESH_INTERVAL_MS = 10000;

const NO_ENTITLEMENTS = new Set();

const isSameEntitlementSet = (current, next) =>
  current.size === next.size && [...next].every((entitlement) => current.has(entitlement));

export const useWebsiteEntitlements = () => {
  const [state, setState] = useState({
    status: WEBSITE_ENTITLEMENTS_STATUS.LOADING,
    entitlements: NO_ENTITLEMENTS,
  });
  const [readCount, setReadCount] = useState(0);
  const isReadingRef = useRef(false);
  const lastReadAtRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const finishRead = () => {
      isReadingRef.current = false;
      lastReadAtRef.current = Date.now();
    };

    isReadingRef.current = true;
    getWebsiteEntitlements().then(
      (entitlements) => {
        finishRead();
        if (!cancelled) {
          setState({ status: WEBSITE_ENTITLEMENTS_STATUS.READY, entitlements: new Set(entitlements) });
        }
      },
      () => {
        finishRead();
        if (!cancelled) {
          setState({ status: WEBSITE_ENTITLEMENTS_STATUS.UNAVAILABLE, entitlements: NO_ENTITLEMENTS });
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [readCount]);

  useEffect(() => {
    let isMounted = true;
    const readQuietly = () => {
      const wasReadLately = Date.now() - lastReadAtRef.current < WEBSITE_PLAN_REFRESH_INTERVAL_MS;
      if (document.visibilityState !== "visible" || isReadingRef.current || wasReadLately) {
        return;
      }
      isReadingRef.current = true;
      getWebsiteEntitlements()
        .then(
          (entitlements) => {
            const nextEntitlements = new Set(entitlements);
            if (isMounted) {
              setState((current) =>
                current.status === WEBSITE_ENTITLEMENTS_STATUS.READY &&
                isSameEntitlementSet(current.entitlements, nextEntitlements)
                  ? current
                  : { status: WEBSITE_ENTITLEMENTS_STATUS.READY, entitlements: nextEntitlements }
              );
            }
          },
          () => undefined
        )
        .finally(() => {
          isReadingRef.current = false;
          lastReadAtRef.current = Date.now();
        });
    };

    document.addEventListener("visibilitychange", readQuietly);
    globalThis.addEventListener("focus", readQuietly);
    return () => {
      isMounted = false;
      document.removeEventListener("visibilitychange", readQuietly);
      globalThis.removeEventListener("focus", readQuietly);
    };
  }, []);

  const { status, entitlements } = state;
  const has = useCallback((entitlement) => entitlements.has(entitlement), [entitlements]);
  const retry = useCallback(() => {
    setState({ status: WEBSITE_ENTITLEMENTS_STATUS.LOADING, entitlements: NO_ENTITLEMENTS });
    setReadCount((count) => count + 1);
  }, []);
  const isElitePlan = entitlements.has(WEBSITE_ENTITLEMENT_MULTI_PROPERTY);
  let knownPlan = null;
  if (status === WEBSITE_ENTITLEMENTS_STATUS.READY) {
    knownPlan = isElitePlan ? WEBSITE_PLANS.ELITE : WEBSITE_PLANS.ESSENTIALS;
  }

  return { status, has, isElitePlan, knownPlan, retry };
};
