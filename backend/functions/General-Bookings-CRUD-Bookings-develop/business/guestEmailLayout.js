const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";
const INK = "#1c1b19";
const BODY = "#4a463f";
const MUTED = "#8b8477";
const ACCENT = "#8a6d4b";
const LINE = "#e2ddd2";
const PAPER = "#f4f1ea";
const PAGE = "#e9e6df";
const DAY_MS = 86_400_000;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';

export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

export const singleLine = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

export const httpsUrl = (value) => {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
};

const toDate = (value) => {
  const day = ISO_DAY.exec(String(value ?? ""));
  const date = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : new Date(Number(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const dateParts = (date, options) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );

export const stayDate = (value) => {
  const date = toDate(value);
  if (!date) {
    return "";
  }
  const part = dateParts(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${part.weekday} ${part.day} ${part.month} ${part.year}`;
};

export const nightsBetween = (checkIn, checkOut) => {
  const from = toDate(checkIn);
  const to = toDate(checkOut);
  return from && to ? Math.round((to - from) / DAY_MS) : 0;
};

export const clockTime = (value) =>
  /^(\d{2}):(\d{2})/
    .exec(String(value ?? ""))
    ?.slice(1, 3)
    .join(":") || "";

export const money = (cents, currency = "EUR") => {
  const amount = Number(cents) / 100;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: currency || "EUR" }).format(amount);
  } catch {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(amount);
  }
};

export const guestCount = (guests) => (Number(guests) === 1 ? "1 guest" : `${Number(guests) || 0} guests`);

export const firstName = (name) => singleLine(name).split(" ")[0] || "there";

export const placeOf = ({ city, country }) => [city, country].map(singleLine).filter(Boolean).join(", ");

export const textRows = (rows) => rows.map(({ label, value }) => `${label}: ${value}`).join("\n");

const valueStyle = (row) =>
  `padding:${row.strong ? "10px 0 0" : "4px 0"};color:${INK};${row.strong ? "font-weight:bold;font-size:16px;" : ""}${
    row.mono ? `font-family:${MONO};` : ""
  }`;

const divider = `<tr><td colspan="2" style="padding:12px 0 8px;"><div style="border-top:1px solid #ece7dd;"></div></td></tr>`;

export const htmlRows = (groups) =>
  `<table ${TABLE} style="font-size:14px;color:${BODY};">${groups
    .filter((rows) => rows.length > 0)
    .map((rows) =>
      rows
        .map(
          (row) =>
            `<tr><td style="padding:${row.strong ? "10px 0 0" : "4px 0"};${
              row.strong ? `font-weight:bold;color:${INK};` : ""
            }">${escapeHtml(row.label)}</td><td align="right" style="${valueStyle(row)}">${escapeHtml(row.value)}</td></tr>`
        )
        .join("")
    )
    .join(divider)}</table>`;

export const card = (content) =>
  `<tr><td style="padding:24px 36px 0;"><table ${TABLE} style="background:#ffffff;border:1px solid ${LINE};border-radius:12px;"><tr><td style="padding:20px 22px;">${content}</td></tr></table></td></tr>`;

export const section = (content) => `<tr><td style="padding:24px 36px 0;">${content}</td></tr>`;

export const heading = (text) =>
  `<div style="font-family:${SERIF};font-size:20px;color:${INK};">${escapeHtml(text)}</div>`;

export const steps = (items) =>
  `<table ${TABLE} style="margin-top:12px;font-size:14px;line-height:1.5;color:${BODY};">${items
    .map(
      (item, index) =>
        `<tr><td width="34" valign="top" style="padding:6px 0;"><div style="width:24px;height:24px;border-radius:12px;${
          index === 0 ? `background:${INK};color:#ffffff;` : `border:1px solid #c9c2b4;color:#6b6458;`
        }font-size:12px;line-height:24px;text-align:center;">${index + 1}</div></td><td style="padding:6px 0;">${escapeHtml(
          item
        )}</td></tr>`
    )
    .join("")}</table>`;

export const button = (href, label, { block = false } = {}) =>
  `<a href="${escapeHtml(href)}" style="display:${block ? "block;text-align:center" : "inline-block"};background:${INK};color:#ffffff;text-decoration:none;font-size:15px;padding:14px 26px;border-radius:999px;">${escapeHtml(
    label
  )}</a>`;

export const smallPrint = (text, align = "left") =>
  `<div style="text-align:${align};font-size:12px;color:${MUTED};padding-top:10px;">${escapeHtml(text)}</div>`;

const photoRow = (photoUrl, alt) =>
  photoUrl
    ? `<tr><td style="padding:24px 36px 0;"><img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(
        alt
      )}" width="528" style="display:block;width:100%;max-width:528px;height:auto;border:0;border-radius:12px;"></td></tr>`
    : "";

export const renderEmail = ({
  siteName,
  label,
  labelColor = ACCENT,
  photoUrl,
  photoAlt,
  eyebrow,
  title,
  intro,
  blocks,
  footer,
}) =>
  `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(
    title
  )}</title></head>
<body style="margin:0;padding:0;background:${PAGE};">
<table ${TABLE} style="background:${PAGE};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${PAPER};border-radius:14px;font-family:${SANS};">
<tr><td style="padding:28px 36px 20px;border-bottom:1px solid ${LINE};"><table ${TABLE}><tr><td style="font-family:${SERIF};font-size:22px;color:${INK};">${escapeHtml(
    siteName
  )}</td><td align="right" style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${labelColor};">${escapeHtml(
    label
  )}</td></tr></table></td></tr>
${photoRow(httpsUrl(photoUrl), photoAlt)}
<tr><td style="padding:22px 36px 0;">${
    eyebrow
      ? `<div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${ACCENT};">${escapeHtml(eyebrow)}</div>`
      : ""
  }<h1 style="margin:10px 0 0;font-family:${SERIF};font-weight:normal;font-size:32px;line-height:1.15;color:${INK};">${escapeHtml(
    title
  )}</h1><p style="margin:14px 0 0;font-size:15px;line-height:1.6;color:${BODY};">${intro
    .map((part) =>
      typeof part === "string" ? escapeHtml(part) : `<strong style="color:${INK};">${escapeHtml(part.strong)}</strong>`
    )
    .join("")}</p></td></tr>
${blocks.join("\n")}
<tr><td style="padding:32px 36px 28px;"><div style="border-top:1px solid ${LINE};padding-top:18px;font-size:12px;line-height:1.6;color:${MUTED};">${footer
    .map(escapeHtml)
    .join("<br>")}</div></td></tr>
</table></td></tr></table>
</body></html>`;

export const GREEN = "#3f6b4f";
