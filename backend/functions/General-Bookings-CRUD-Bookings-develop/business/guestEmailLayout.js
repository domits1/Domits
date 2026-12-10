const SERIF = "font-family:Georgia,'Times New Roman',serif;";
const SANS = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const MONO = "font-family:'SFMono-Regular',Menlo,Consolas,monospace;";
const INK = "color:#1c1b19;";
const SMALL_CAPS = "font-size:11px;letter-spacing:.14em;text-transform:uppercase;";
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const DIVIDER =
  '<tr><td colspan="2" style="padding:12px 0 8px;"><div style="border-top:1px solid #ece7dd;"></div></td></tr>';
const DAY_MS = 86_400_000;
const LONG_DATE = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const GREEN = "#3f6b4f";

export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

export const singleLine = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim();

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

const dateParts = (value, options) => {
  const date = toDate(value);
  const format = new Intl.DateTimeFormat("en-GB", { ...LONG_DATE, ...options });
  return date ? Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value])) : null;
};

export const stayDate = (value) => {
  const part = dateParts(value, { weekday: "long" });
  return part ? `${part.weekday} ${part.day} ${part.month} ${part.year}` : "";
};

export const stayRange = (checkIn, checkOut) => {
  const start = dateParts(checkIn);
  const end = dateParts(checkOut);
  if (!start || !end) {
    return "";
  }
  const sameYear = start.year === end.year;
  const startText = [start.day, sameYear && start.month === end.month ? "" : start.month, sameYear ? "" : start.year];
  return `${startText.filter(Boolean).join(" ")} to ${end.day} ${end.month} ${end.year}`;
};

export const validUntil = (value) => {
  const part = dateParts(Date.parse(value), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return part ? `${part.day} ${part.month} ${part.year}, ${part.hour}:${part.minute} UTC` : "";
};

export const nightsBetween = (checkIn, checkOut) => {
  const from = toDate(checkIn);
  const to = toDate(checkOut);
  return from && to ? Math.round((to - from) / DAY_MS) : 0;
};

export const clockTime = (value) => `${value ?? ""}`.match(/^\d{2}:\d{2}/)?.[0] ?? "";

export const money = (cents, currency) => {
  const format = (code) => new Intl.NumberFormat("en-GB", { style: "currency", currency: code }).format(cents / 100);
  try {
    return format(currency || "EUR");
  } catch {
    return format("EUR");
  }
};

export const guestCount = (guests) => (Number(guests) === 1 ? "1 guest" : `${Number(guests) || 0} guests`);

export const firstName = (name) => singleLine(name).split(" ")[0] || "there";

export const placeOf = ({ city, country }) => [city, country].map(singleLine).filter(Boolean).join(", ");

export const textRows = (rows) => rows.map(({ label, value }) => `${label}: ${value}`).join("\n");

const htmlRow = ({ label, value, strong, mono }) => {
  const padding = strong ? "padding:10px 0 0;" : "padding:4px 0;";
  const labelStyle = `${padding}${strong ? `font-weight:bold;${INK}` : ""}`;
  const valueStyle = `${padding}${INK}${strong ? "font-weight:bold;font-size:16px;" : ""}${mono ? MONO : ""}`;
  const [labelHtml, valueHtml] = [escapeHtml(label), escapeHtml(value)];
  return `<tr><td style="${labelStyle}">${labelHtml}</td><td align="right" style="${valueStyle}">${valueHtml}</td></tr>`;
};

export const htmlRows = (groups) => {
  const rows = groups.filter((group) => group.length > 0).map((group) => group.map(htmlRow).join(""));
  return `<table ${TABLE} style="font-size:14px;color:#4a463f;">${rows.join(DIVIDER)}</table>`;
};

export const section = (content) => `<tr><td style="padding:24px 36px 0;">${content}</td></tr>`;

export const card = (content) =>
  section(`<table ${TABLE} style="background:#ffffff;border:1px solid #e2ddd2;border-radius:12px;">
<tr><td style="padding:20px 22px;">${content}</td></tr></table>`);

export const steps = (title, items) => {
  const circle = (index) =>
    index === 0 ? "background:#1c1b19;color:#ffffff;" : "border:1px solid #c9c2b4;color:#6b6458;";
  const rows = items.map((item, index) => {
    const number = `<div style="width:24px;height:24px;line-height:24px;border-radius:12px;${circle(index)}text-align:center;">${index + 1}</div>`;
    const itemHtml = escapeHtml(item);
    return `<tr><td width="34" valign="top" style="padding:6px 0;">${number}</td><td style="padding:6px 0;">${itemHtml}</td></tr>`;
  });
  const titleHtml = escapeHtml(title);
  return section(`<div style="${SERIF}font-size:20px;${INK}">${titleHtml}</div>
<table ${TABLE} style="margin-top:12px;font-size:14px;color:#4a463f;">${rows.join("")}</table>`);
};

export const button = (href, label, { block = false } = {}) => {
  const display = block ? "display:block;text-align:center;" : "display:inline-block;";
  const style = `${display}background:#1c1b19;color:#ffffff;text-decoration:none;font-size:15px;padding:14px 26px;border-radius:999px;`;
  const [hrefHtml, labelHtml] = [escapeHtml(href), escapeHtml(label)];
  return `<a href="${hrefHtml}" style="${style}">${labelHtml}</a>`;
};

export const amountBox = ({ label, note, amount, href, action, smallPrint }) => {
  const [labelHtml, noteHtml, amountHtml, printHtml] = [label, note, amount, smallPrint].map(escapeHtml);
  const payButton = button(href, action, { block: true });
  return card(`<table ${TABLE}><tr><td style="${SMALL_CAPS}color:#8a6d4b;">${labelHtml}</td>
<td align="right" style="font-size:12px;color:#8b8477;">${noteHtml}</td></tr></table>
<div style="${SERIF}font-size:36px;${INK}padding:6px 0 16px;">${amountHtml}</div>${payButton}
<div style="text-align:center;font-size:12px;color:#8b8477;padding-top:10px;">${printHtml}</div>`);
};

const introHtml = (intro) =>
  intro
    .map((part) =>
      typeof part === "string" ? escapeHtml(part) : `<strong style="${INK}">${escapeHtml(part.strong)}</strong>`
    )
    .join("");

const photoHtml = (photoUrl, alt) => {
  const photo = httpsUrl(photoUrl);
  const [srcHtml, altHtml] = [escapeHtml(photo), escapeHtml(alt)];
  const style = "display:block;width:100%;max-width:528px;height:auto;border:0;border-radius:12px;";
  return photo ? section(`<img src="${srcHtml}" alt="${altHtml}" width="528" style="${style}">`) : "";
};

export const renderEmail = (email) => {
  const { siteName, label, labelColor = "#8a6d4b", photoUrl, photoAlt, eyebrow, title, intro, blocks, footer } = email;
  const [siteHtml, labelHtml, titleHtml, eyebrowHtml] = [siteName, label, title, eyebrow].map(escapeHtml);
  const eyebrowRow = eyebrow ? `<div style="${SMALL_CAPS}color:#8a6d4b;">${eyebrowHtml}</div>` : "";
  const footerHtml = footer.map(escapeHtml).join("<br>");
  const footerStyle = "border-top:1px solid #e2ddd2;padding-top:18px;font-size:12px;line-height:1.6;color:#8b8477;";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titleHtml}</title></head>
<body style="margin:0;padding:0;background:#e9e6df;">
<table ${TABLE} style="background:#e9e6df;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
 style="width:100%;max-width:600px;background:#f4f1ea;border-radius:14px;${SANS}">
<tr><td style="padding:28px 36px 20px;border-bottom:1px solid #e2ddd2;"><table ${TABLE}><tr>
<td style="${SERIF}font-size:22px;${INK}">${siteHtml}</td>
<td align="right" style="${SMALL_CAPS}color:${labelColor};">${labelHtml}</td></tr></table></td></tr>
${photoHtml(photoUrl, photoAlt)}
<tr><td style="padding:22px 36px 0;">${eyebrowRow}
<h1 style="margin:10px 0 0;${SERIF}font-weight:normal;font-size:32px;line-height:1.15;${INK}">${titleHtml}</h1>
<p style="margin:14px 0 0;font-size:15px;line-height:1.6;color:#4a463f;">${introHtml(intro)}</p></td></tr>
${blocks.join("\n")}
<tr><td style="padding:32px 36px 28px;"><div style="${footerStyle}">${footerHtml}</div></td></tr>
</table></td></tr></table>
</body></html>`;
};
