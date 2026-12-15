import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_LENGTH = 24;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REPLY_ADDRESS = /^([0-9a-f]{32})-([0-9a-f]{24})@([^@]+)$/;

export const isEmailChannelOn = () => process.env.EMAIL_CHANNEL_ENABLED === "true";

export const readReplyConfig = () => ({
  secret: process.env.EMAIL_REPLY_SECRET,
  domain: process.env.EMAIL_REPLY_DOMAIN,
});

const failure = (text) => Object.assign(new Error(`EMAIL_REPLY_ADDRESS: ${text}`), { code: "EMAIL_REPLY_ADDRESS" });

const sign = (compactId, secret) =>
  createHmac("sha256", secret).update(`email-reply:${compactId}`).digest("hex").slice(0, SIGNATURE_LENGTH);

const toUuid = (compactId) => compactId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

const normalizeDomain = (domain) =>
  String(domain ?? "")
    .trim()
    .toLowerCase();

export const createReplyAddress = (threadId, { secret, domain }) => {
  const id = String(threadId ?? "").toLowerCase();
  const replyDomain = normalizeDomain(domain);
  if (!secret || !replyDomain) throw failure("the secret or the domain is missing.");
  if (!UUID.test(id)) throw failure("the thread id is not a UUID.");

  const compactId = id.replaceAll("-", "");
  return `${compactId}-${sign(compactId, secret)}@${replyDomain}`;
};

export const readReplyThreadId = (address, { secret, domain }) => {
  const replyDomain = normalizeDomain(domain);
  if (!secret || !replyDomain) return null;

  const [, compactId, signature, addressDomain] =
    REPLY_ADDRESS.exec(
      String(address ?? "")
        .trim()
        .toLowerCase()
    ) ?? [];
  if (!compactId || addressDomain !== replyDomain) return null;

  const isSigned = timingSafeEqual(Buffer.from(signature), Buffer.from(sign(compactId, secret)));
  return isSigned ? toUuid(compactId) : null;
};
