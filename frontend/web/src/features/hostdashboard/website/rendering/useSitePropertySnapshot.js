import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchPublicWebsiteSitePropertySnapshot,
  isSitePropertyUnavailableError,
} from "../services/websitePublicSiteService";

export const SITE_PROPERTY_SNAPSHOT_STATES = Object.freeze({
  ready: "ready",
  loading: "loading",
  failed: "failed",
  unavailable: "unavailable",
});

const needsFullSnapshot = (property) =>
  Boolean(property) && property.isMainProperty !== true && property.isCard === true;

const resolveSnapshotState = (key, answer) => {
  if (!key) {
    return SITE_PROPERTY_SNAPSHOT_STATES.ready;
  }
  return answer.key === key ? answer.state : SITE_PROPERTY_SNAPSHOT_STATES.loading;
};

export const useSitePropertySnapshot = ({ property, siteId = "", domain = "", revision = null }) => {
  const loadedSnapshots = useRef(new Map());
  const [answer, setAnswer] = useState({ key: "", state: SITE_PROPERTY_SNAPSHOT_STATES.loading });
  const [attempt, setAttempt] = useState(0);
  const slug = property?.slug || "";
  const key = needsFullSnapshot(property) ? JSON.stringify([siteId, domain, revision, slug]) : "";

  useEffect(() => {
    if (!key) {
      return undefined;
    }
    const loadedSnapshot = loadedSnapshots.current.get(key);
    if (loadedSnapshot) {
      setAnswer({ key, state: SITE_PROPERTY_SNAPSHOT_STATES.ready, snapshot: loadedSnapshot });
      return undefined;
    }

    let isRequested = true;
    setAnswer({ key, state: SITE_PROPERTY_SNAPSHOT_STATES.loading });
    fetchPublicWebsiteSitePropertySnapshot({ siteId, domain, slug }).then(
      (snapshot) => {
        loadedSnapshots.current.set(key, snapshot);
        if (isRequested) {
          setAnswer({ key, state: SITE_PROPERTY_SNAPSHOT_STATES.ready, snapshot });
        }
      },
      (error) => {
        if (isRequested) {
          const state = isSitePropertyUnavailableError(error)
            ? SITE_PROPERTY_SNAPSHOT_STATES.unavailable
            : SITE_PROPERTY_SNAPSHOT_STATES.failed;
          setAnswer({ key, state });
        }
      }
    );
    return () => {
      isRequested = false;
    };
  }, [key, siteId, domain, slug, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const state = resolveSnapshotState(key, answer);
  const loadedProperty = useMemo(() => {
    if (!key) {
      return property || null;
    }
    return answer.key === key && answer.state === SITE_PROPERTY_SNAPSHOT_STATES.ready
      ? { ...property, isCard: false, propertySnapshot: answer.snapshot }
      : null;
  }, [answer, key, property]);

  return { state, property: loadedProperty, retry };
};
