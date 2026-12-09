export const trackEvent = (eventName, params) => {
  try {
    globalThis.dataLayer = globalThis.dataLayer || [];
    globalThis.dataLayer.push({ event: eventName, ...params });
    return true;
  } catch {
    return false;
  }
};
