import { useCallback, useEffect, useRef, useState } from "react";
import { disconnectChannel } from "../services/hostDistributionApi";
import { classifyDisconnectError } from "../utils/disconnectErrors";

export const DISCONNECT_STEP = {
  IDLE: "idle",
  CONFIRM: "confirm",
  DISCONNECTING: "disconnecting",
};

const IDLE_FLOW = { step: DISCONNECT_STEP.IDLE, platform: null, channel: null, propertyId: null };

export function useDisconnectFlow({ refresh, applyListing }) {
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
      if (!channel?.channelId) return;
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
    let answer;
    try {
      answer = await disconnectChannel({ channelId: channel.channelId });
    } catch (err) {
      console.error("Failed to turn off a channel:", err);
      if (!isCurrent()) return;
      const { refresh: shouldRefresh, message } = classifyDisconnectError(err);
      setErrorMessage(message);
      moveTo(IDLE_FLOW);
      if (shouldRefresh) refresh(propertyId);
      return;
    }
    if (!isCurrent()) return;

    moveTo(IDLE_FLOW);
    if (answer?.listing?.propertyId === propertyId) {
      applyListing(propertyId, answer.listing);
    } else {
      refresh(propertyId);
    }
  }, [applyListing, flow, moveTo, refresh]);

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
