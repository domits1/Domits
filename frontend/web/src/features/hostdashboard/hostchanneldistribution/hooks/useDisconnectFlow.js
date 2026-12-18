import { useCallback, useEffect, useRef, useState } from "react";
import { disconnectChannel } from "../services/hostDistributionApi";
import { classifyDisconnectError } from "../utils/disconnectErrors";
import { useDistributionTexts } from "./useDistributionTexts";

export const DISCONNECT_STEP = {
  IDLE: "idle",
  CONFIRM: "confirm",
  DISCONNECTING: "disconnecting",
};

const IDLE_FLOW = { step: DISCONNECT_STEP.IDLE, platform: null, channel: null, propertyId: null };

export function useDisconnectFlow({ refresh }) {
  const texts = useDistributionTexts();
  // Read inside the async callback, so a language switch does not rebuild it.
  const textsRef = useRef(texts);
  textsRef.current = texts;
  const [flow, setFlow] = useState(IDLE_FLOW);
  const [errorMessage, setErrorMessage] = useState("");
  const stepRef = useRef(DISCONNECT_STEP.IDLE);
  const mountedRef = useRef(true);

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

  const start = useCallback(
    ({ platform, propertyId, channel }) => {
      if (stepRef.current !== DISCONNECT_STEP.IDLE) return;
      if (!channel?.channexChannelId) return;
      setErrorMessage("");
      moveTo({ step: DISCONNECT_STEP.CONFIRM, platform, channel, propertyId });
    },
    [moveTo]
  );

  const cancel = useCallback(() => {
    if (stepRef.current !== DISCONNECT_STEP.CONFIRM) return;
    moveTo(IDLE_FLOW);
  }, [moveTo]);

  const confirm = useCallback(async () => {
    if (stepRef.current !== DISCONNECT_STEP.CONFIRM) return;
    const { platform, channel, propertyId } = flow;
    moveTo({ step: DISCONNECT_STEP.DISCONNECTING, platform, channel, propertyId });

    const isCurrent = () => mountedRef.current && stepRef.current === DISCONNECT_STEP.DISCONNECTING;
    try {
      await disconnectChannel({ propertyId, channexChannelId: channel.channexChannelId });
    } catch (err) {
      console.error("Failed to turn off a channel:", err);
      if (!isCurrent()) return;
      const { refresh: shouldRefresh, message } = classifyDisconnectError(err, textsRef.current);
      setErrorMessage(message);
      moveTo(IDLE_FLOW);
      if (shouldRefresh) refresh(propertyId);
      return;
    }
    if (!isCurrent()) return;

    moveTo(IDLE_FLOW);
    // The answer (202 or 200) is one channel, not a listing, so the card is read again.
    refresh(propertyId);
  }, [flow, moveTo, refresh]);

  const reset = useCallback(() => {
    if (stepRef.current === DISCONNECT_STEP.IDLE) return;
    moveTo(IDLE_FLOW);
  }, [moveTo]);

  const clearError = useCallback(() => setErrorMessage(""), []);

  return {
    step: flow.step,
    platform: flow.platform,
    channel: flow.channel,
    propertyId: flow.propertyId,
    errorMessage,
    isActive: flow.step !== DISCONNECT_STEP.IDLE,
    start,
    cancel,
    reset,
    confirm,
    clearError,
  };
}
