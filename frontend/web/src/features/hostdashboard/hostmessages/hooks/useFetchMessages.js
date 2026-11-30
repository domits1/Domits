import { useState, useCallback, useRef, useEffect, useContext } from "react";
import { WebSocketContext } from "../context/webSocketContext";
import { getIdToken } from "../../../../services/getAccessToken";

const EMPTY_MESSAGES = [];

const UNIFIED_API = "https://54s3llwby8.execute-api.eu-north-1.amazonaws.com/default";
const REFRESH_RETRY_DELAYS_MS = [1000, 3000, 6000];

const toIso = (v) => {
  if (!v) return new Date().toISOString();
  if (typeof v === "number") return new Date(v).toISOString();
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
};

const safeJsonParse = (v) => {
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const requireToken = (token) => {
  const normalized = String(token || "").trim();
  if (!normalized) throw new Error("Authentication token is required.");
  return normalized;
};

const buildAuthHeaders = (token = null) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${requireToken(token)}`,
});

const normalizeMetadata = (metadata) => {
  if (!metadata) return {};
  if (typeof metadata === "string") return safeJsonParse(metadata) || {};
  return metadata;
};

const extractFileUrlsFromAttachments = (attachments) => {
  if (!attachments) return [];
  if (Array.isArray(attachments)) return attachments.map((x) => x?.url).filter(Boolean);

  if (typeof attachments === "string") {
    const parsed = safeJsonParse(attachments);
    if (Array.isArray(parsed)) return parsed.map((x) => x?.url).filter(Boolean);
    return [];
  }

  return [];
};

const normalizeWs = (raw) => {
  if (!raw || typeof raw !== "object") return null;

  const msg = raw?.message && typeof raw.message === "object" ? raw.message : raw;

  const type = msg?.type || raw?.type;
  if (type && type !== "message") {
    const hasIds = !!(msg?.senderId || msg?.userId) && !!msg?.recipientId;
    if (!hasIds) return null;
  }

  const senderId = msg?.senderId || msg?.userId || null;
  const recipientId = msg?.recipientId || null;
  if (!senderId || !recipientId) return null;

  const text = msg?.text ?? msg?.content ?? "";
  const content = msg?.content ?? msg?.text ?? "";

  const fileUrls = Array.isArray(msg?.fileUrls) ? msg.fileUrls : extractFileUrlsFromAttachments(msg?.attachments);
  const createdAt = toIso(msg?.createdAt);

  const id = msg?.id || `${senderId}:${recipientId}:${createdAt}:${String(text).slice(0, 40)}:${fileUrls.length}`;

  const metadata = normalizeMetadata(msg?.metadata);
  const platform = msg?.platform || metadata?.channel || "DOMITS";

  return {
    ...msg,
    id,
    threadId: msg?.threadId || null,
    senderId: msg?.senderId || senderId,
    recipientId,
    userId: senderId,
    text,
    content,
    createdAt,
    fileUrls,
    metadata,
    platform,
  };
};

const resolveThreadIdForPartner = async (userId, partnerId, token = null, options = {}) => {
  if (!userId || !partnerId) return null;
  if (!token) return null;

  try {
    const res = await fetch(`${UNIFIED_API}/threads`, {
      method: "GET",
      headers: buildAuthHeaders(token),
    });

    if (!res.ok) return null;

    const data = await res.json().catch(() => null);
    const threads = Array.isArray(data) ? data : [];

    const u = String(userId);
    const p = String(partnerId);

    const candidates = threads.filter((t) => {
      const a = String(t?.hostId || "");
      const b = String(t?.guestId || "");
      const participantsMatch = (a === u && b === p) || (a === p && b === u);
      if (!participantsMatch) return false;

      if (options.bookingId) {
        return String(t?.bookingId || t?.bookingid || "") === String(options.bookingId);
      }

      if (options.propertyId) {
        return String(t?.propertyId || "") === String(options.propertyId);
      }

      return true;
    });

    if (!candidates.length) return null;

    const score = (t) => Number(t?.lastMessageAt || 0) || Number(t?.updatedAt || 0) || Number(t?.createdAt || 0) || 0;

    candidates.sort((x, y) => score(y) - score(x));
    return candidates[0]?.id || null;
  } catch {
    return null;
  }
};

const transformApiMessage = (msg, selfUserId, threadIdFallback) => {
  const metadata = normalizeMetadata(msg?.metadata);
  const platform = msg?.platform || metadata?.channel || "DOMITS";

  return {
    ...msg,
    threadId: msg?.threadId || threadIdFallback || null,
    userId: msg?.senderId,
    senderId: msg?.senderId,
    recipientId: msg?.recipientId,
    text: msg?.content || msg?.text || "",
    content: msg?.content || msg?.text || "",
    isAutomated: metadata?.isAutomated || false,
    messageType: metadata?.messageType || null,
    isSent: metadata?.isAutomated ? false : msg?.senderId === selfUserId,
    createdAt: toIso(msg?.createdAt),
    fileUrls: extractFileUrlsFromAttachments(msg?.attachments),
    metadata,
    platform,
  };
};

const byCreatedAt = (a, b) => new Date(a.createdAt) - new Date(b.createdAt);

const mergeHistoryWithStore = (history, storeMessages, recordedIds) => {
  const merged = new Map();
  for (const message of history) merged.set(message.id, message);
  for (const message of storeMessages || []) {
    if (recordedIds.has(message.id) || merged.has(message.id)) continue;
    merged.set(message.id, message);
  }
  return [...merged.values()].sort(byCreatedAt);
};

export const useFetchMessages = (userId) => {
  const wsCtx = useContext(WebSocketContext);
  const wsMessages = wsCtx?.messages || EMPTY_MESSAGES;

  const [messagesByRecipient, setMessagesByRecipient] = useState({});
  const [messagesByThread, setMessagesByThread] = useState({});
  const storedIdsRef = useRef({});
  const historyLoadedRef = useRef(new Set());
  const wsSeenRef = useRef(new Set());
  const wsRefreshedRef = useRef(new Set());
  const wsPendingRef = useRef(new Set());
  const expiredRefreshedRef = useRef(new Set());
  const expiredThreadsRef = useRef(new Set());
  const retryTimersRef = useRef(new Set());
  const refreshControllersRef = useRef(new Set());
  const unmountedRef = useRef(false);

  const [activeRecipientId, setActiveRecipientId] = useState(null);
  const [activeThreadId, setActiveThreadId] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const rememberId = useCallback((key, id) => {
    if (!storedIdsRef.current[key]) storedIdsRef.current[key] = new Set();
    storedIdsRef.current[key].add(id);
  }, []);

  const upsertIntoStores = useCallback(
    (newMessage) => {
      if (!newMessage?.id) return;

      const partnerId = newMessage.userId === userId ? newMessage.recipientId : newMessage.userId;
      if (!partnerId) return;

      const threadKey = newMessage.threadId || null;

      rememberId(partnerId, newMessage.id);
      if (threadKey) rememberId(threadKey, newMessage.id);

      setMessagesByRecipient((prev) => {
        const current = prev[partnerId] || [];
        if (current.some((m) => m.id === newMessage.id)) return prev;

        return { ...prev, [partnerId]: [...current, newMessage].sort(byCreatedAt) };
      });

      if (threadKey) {
        setMessagesByThread((prev) => {
          const current = prev[threadKey] || [];
          if (current.some((m) => m.id === newMessage.id)) return prev;

          return { ...prev, [threadKey]: [...current, newMessage].sort(byCreatedAt) };
        });
      }
    },
    [rememberId, userId]
  );

  useEffect(() => {
    if (!Array.isArray(wsMessages) || wsMessages.length === 0) return;

    for (const raw of wsMessages) {
      const normalized = normalizeWs(raw);
      if (!normalized) continue;

      const key = normalized.id;
      if (wsSeenRef.current.has(key)) continue;
      wsSeenRef.current.add(key);

      upsertIntoStores(normalized);
    }
  }, [wsMessages, upsertIntoStores]);

  const storeHistory = useCallback(
    (recipientId, threadId, rows, recordedIds) => {
      const history = rows.map((m) => transformApiMessage(m, userId, threadId));

      setMessagesByRecipient((prev) => ({
        ...prev,
        [recipientId]: mergeHistoryWithStore(history, prev[recipientId], recordedIds),
      }));
      setMessagesByThread((prev) => ({
        ...prev,
        [threadId]: mergeHistoryWithStore(history, prev[threadId], recordedIds),
      }));

      for (const message of history) {
        rememberId(recipientId, message.id);
        rememberId(threadId, message.id);
      }
      historyLoadedRef.current.add(threadId);
    },
    [rememberId, userId]
  );

  const fetchMessages = useCallback(
    async (recipientId, threadId = null, options = {}) => {
      if (!recipientId) {
        console.error("Recipient ID is undefined");
        return;
      }

      setActiveRecipientId(recipientId);
      setActiveThreadId(threadId || null);
      setError(null);

      let token = null;
      try {
        token = requireToken(options.accessToken || (await getIdToken()));
      } catch (authError) {
        setError(authError);
        setMessagesByRecipient((prev) => ({ ...prev, [recipientId]: prev[recipientId] || [] }));
        if (threadId) {
          setMessagesByThread((prev) => ({ ...prev, [threadId]: prev[threadId] || [] }));
        }
        setLoading(false);
        return;
      }

      if (threadId && historyLoadedRef.current.has(threadId)) {
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        let useThreadId = threadId || null;
        if (!useThreadId) {
          useThreadId = await resolveThreadIdForPartner(userId, recipientId, token, {
            bookingId: options.bookingId || null,
            propertyId: options.propertyId || null,
          });
          setActiveThreadId(useThreadId || null);
        }

        if (!useThreadId) {
          clearTimeout(timeoutId);
          setMessagesByRecipient((prev) => ({
            ...prev,
            [recipientId]: (prev[recipientId] || []).filter((message) => !message.threadId),
          }));
          setLoading(false);
          return;
        }

        const recordedIds = new Set([
          ...(storedIdsRef.current[recipientId] || []),
          ...(storedIdsRef.current[useThreadId] || []),
        ]);

        const response = await fetch(`${UNIFIED_API}/messages?threadId=${encodeURIComponent(useThreadId)}`, {
          method: "GET",
          headers: buildAuthHeaders(token),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Failed to fetch messages: ${response.status} - ${errorText}`);
        }

        const result = await response.json();

        if (Array.isArray(result)) {
          storeHistory(recipientId, useThreadId, result, recordedIds);
        } else {
          setError("Unexpected response format");
        }
      } catch (err) {
        console.error("Error fetching messages:", err);
        setError(err);
        setMessagesByRecipient((prev) => ({ ...prev, [recipientId]: prev[recipientId] || [] }));
        if (threadId) {
          setMessagesByThread((prev) => ({ ...prev, [threadId]: prev[threadId] || [] }));
        }
      } finally {
        setLoading(false);
      }
    },
    [storeHistory, userId]
  );

  useEffect(() => {
    unmountedRef.current = false;
    const timers = retryTimersRef.current;
    const controllers = refreshControllersRef.current;
    const pending = wsPendingRef.current;
    return () => {
      unmountedRef.current = true;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
      pending.clear();
    };
  }, []);

  const refreshThread = useCallback(
    async (partnerId, threadId, expectedIds) => {
      const controller = new AbortController();
      refreshControllersRef.current.add(controller);
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      try {
        const token = requireToken(await getIdToken());
        const response = await fetch(`${UNIFIED_API}/messages?threadId=${encodeURIComponent(threadId)}`, {
          method: "GET",
          headers: buildAuthHeaders(token),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Failed to refresh messages: ${response.status}`);

        const rows = await response.json();
        if (!Array.isArray(rows) || unmountedRef.current) return { ok: false, complete: false };

        storeHistory(partnerId, threadId, rows, new Set());
        const returnedIds = new Set(rows.map((row) => row?.id));
        return { ok: true, complete: expectedIds.every((id) => returnedIds.has(id)) };
      } catch (err) {
        if (!unmountedRef.current) console.error("Error refreshing messages:", err);
        return { ok: false, complete: false };
      } finally {
        clearTimeout(timeoutId);
        refreshControllersRef.current.delete(controller);
      }
    },
    [storeHistory]
  );

  const refreshAttachments = useCallback(
    async (partnerId, threadId, messageId) => {
      if (!partnerId || !threadId || !messageId) return;
      if (expiredRefreshedRef.current.has(messageId)) return;
      expiredRefreshedRef.current.add(messageId);

      if (expiredThreadsRef.current.has(threadId)) return;
      expiredThreadsRef.current.add(threadId);
      try {
        await refreshThread(partnerId, threadId, []);
      } finally {
        expiredThreadsRef.current.delete(threadId);
      }
    },
    [refreshThread]
  );

  const refreshWithRetry = useCallback(
    (partnerId, threadId, messageIds) => {
      const settle = () => {
        for (const id of messageIds) {
          wsPendingRef.current.delete(id);
          wsRefreshedRef.current.add(id);
        }
      };

      const abandon = (err) => {
        console.error("Error refreshing messages:", err);
        settle();
      };

      const attempt = async (retryIndex) => {
        const { ok, complete } = await refreshThread(partnerId, threadId, messageIds);
        if (unmountedRef.current) return;
        if ((ok && complete) || retryIndex >= REFRESH_RETRY_DELAYS_MS.length) {
          settle();
          return;
        }

        const timer = setTimeout(() => {
          retryTimersRef.current.delete(timer);
          attempt(retryIndex + 1).catch(abandon);
        }, REFRESH_RETRY_DELAYS_MS[retryIndex]);
        retryTimersRef.current.add(timer);
      };

      attempt(0).catch(abandon);
    },
    [refreshThread]
  );

  useEffect(() => {
    if (!Array.isArray(wsMessages)) return;

    const threadsToRefresh = new Map();
    for (const raw of wsMessages) {
      const normalized = normalizeWs(raw);
      if (!normalized || normalized.fileUrls.length === 0 || !normalized.threadId) continue;

      if (wsRefreshedRef.current.has(normalized.id) || wsPendingRef.current.has(normalized.id)) continue;
      wsPendingRef.current.add(normalized.id);

      const partnerId = normalized.userId === userId ? normalized.recipientId : normalized.userId;
      const entry = threadsToRefresh.get(normalized.threadId) || { partnerId, messageIds: [] };
      entry.messageIds.push(normalized.id);
      threadsToRefresh.set(normalized.threadId, entry);
    }

    threadsToRefresh.forEach(({ partnerId, messageIds }, threadId) => refreshWithRetry(partnerId, threadId, messageIds));
  }, [wsMessages, userId, refreshWithRetry]);

  const addNewMessage = useCallback(
    (newMessage) => {
      const normalized = normalizeWs(newMessage) || newMessage;
      if (!normalized?.id) return;
      upsertIntoStores(normalized);
    },
    [upsertIntoStores]
  );

  const messages = (() => {
    if (activeThreadId && messagesByThread[activeThreadId]) {
      return messagesByThread[activeThreadId] || [];
    }
    return messagesByRecipient[activeRecipientId] || [];
  })();

  return {
    messages,
    loading,
    error,
    fetchMessages,
    refreshAttachments,
    addNewMessage,
    messagesByRecipient,
    messagesByThread,
  };
};

export default useFetchMessages;
