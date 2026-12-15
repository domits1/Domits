import PostalMime from "postal-mime";

const MAX_HTML_LENGTH = 100_000;
const AUTOMATIC_PRECEDENCE = new Set(["bulk", "junk", "list", "auto_reply"]);
const ENTITIES = { "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };

const htmlToText = (html) =>
  String(html ?? "")
    .slice(0, MAX_HTML_LENGTH)
    .replaceAll(/<(style|script|head)\b[^<>]*>[\s\S]*?<\/\1>/gi, "")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/<br\b[^<>]*>|<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replaceAll(/<[^<>]+>/g, "")
    .replaceAll(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity])
    .trim();

const readHeader = (headers, key) => headers.filter((header) => header.key === key).map(({ value }) => value);

const isAutomatic = (headers, returnPath) => {
  const [autoSubmitted = "no"] = readHeader(headers, "auto-submitted");
  const [precedence = ""] = readHeader(headers, "precedence");
  return (
    !/^no\b/i.test(autoSubmitted.trim()) ||
    AUTOMATIC_PRECEDENCE.has(precedence.trim().toLowerCase()) ||
    ["", "<>"].includes(String(returnPath ?? "").trim())
  );
};

export const parseReceivedEmail = async ({ mail, receipt }, raw) => {
  const { headers, from, text, html, attachments } = await PostalMime.parse(raw);
  const hasOneSender = readHeader(headers, "from").length === 1;

  return {
    id: mail.messageId,
    from: (hasOneSender && from?.address) || null,
    to: receipt.recipients ?? [],
    text: text?.trim() ? text : htmlToText(html),
    attachmentNames: attachments
      .filter(({ disposition }) => disposition !== "inline")
      .map(({ filename }) => filename || "file"),
    isAutomatic: isAutomatic(headers, mail.source),
    returnPath: mail.source,
    verdicts: {
      spam: receipt.spamVerdict?.status,
      virus: receipt.virusVerdict?.status,
      dmarc: receipt.dmarcVerdict?.status,
      spf: receipt.spfVerdict?.status,
      dkim: receipt.dkimVerdict?.status,
    },
    receivedAt: Date.parse(receipt.timestamp),
  };
};
