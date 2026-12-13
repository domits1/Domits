import { useEffect, useMemo, useRef, useState } from "react";

export const PROPERTY_REQUEST_STATE = {
  IDLE: "idle",
  LOADING: "loading",
  LOADED: "loaded",
  UNAVAILABLE: "unavailable",
  ERROR: "error",
};

const HTTP_NOT_FOUND = 404;
const CHANNEX_NOT_FOUND_CODE = "CHANNEX_NOT_FOUND";

const isIntegrationNotFound = (err) =>
  err?.status === HTTP_NOT_FOUND && err?.responseBody?.errorCode === CHANNEX_NOT_FOUND_CODE;

export function usePropertyScopedRequest({ propertyId, request, select, errorMessage }) {
  const [result, setResult] = useState({ propertyId: null, data: null, loadState: PROPERTY_REQUEST_STATE.LOADING });
  const callbacks = useRef({ request, select });

  useEffect(() => {
    callbacks.current = { request, select };
  });

  useEffect(() => {
    if (!propertyId) return undefined;

    let cancelled = false;
    const settle = (data, loadState) => {
      if (!cancelled) setResult({ propertyId, data, loadState });
    };

    settle(null, PROPERTY_REQUEST_STATE.LOADING);
    callbacks.current
      .request(propertyId)
      .then((response) => settle(callbacks.current.select(response), PROPERTY_REQUEST_STATE.LOADED))
      .catch((err) => {
        if (cancelled) return;
        if (isIntegrationNotFound(err)) {
          settle(null, PROPERTY_REQUEST_STATE.UNAVAILABLE);
          return;
        }
        console.error(errorMessage, err);
        settle(null, PROPERTY_REQUEST_STATE.ERROR);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId, errorMessage]);

  return useMemo(() => {
    if (!propertyId) return { data: null, loadState: PROPERTY_REQUEST_STATE.IDLE };
    if (result.propertyId !== propertyId) return { data: null, loadState: PROPERTY_REQUEST_STATE.LOADING };
    return { data: result.data, loadState: result.loadState };
  }, [propertyId, result]);
}
