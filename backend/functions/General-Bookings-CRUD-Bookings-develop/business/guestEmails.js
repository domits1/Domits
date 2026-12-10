import * as layout from "./guestEmailLayout.js";

const REQUEST_STEPS = [
  "The host checks your request and accepts or declines it.",
  "If accepted, you get an email with a secure link to pay.",
  "After payment your stay is confirmed.",
];
const REPLY_LINE = "Questions? Just reply to this email and the host will answer.";
const UNPAID_LINE = "If you do not pay in time, the dates become free again and nothing is charged.";

export const guestEmailPayload = (toEmail, { subject, text, html }, { siteName, hostEmail } = {}) => ({
  toEmail,
  subject,
  body: text,
  htmlBody: html,
  ...(siteName ? { senderName: siteName } : {}),
  ...(hostEmail ? { replyTo: hostEmail } : {}),
});

const poweredBy = (siteName) => `${siteName} · booked through the host's own website, powered by Domits`;

const withTime = (date, word, time) => (time ? `${date}, ${word} ${time}` : date);

const nightsLabel = (nights) => (nights === 1 ? "1 night" : `${nights} nights`);

const namesOf = ({ propertyName, siteName, city, country, guestName }) => {
  const property = layout.singleLine(propertyName) || "the property";
  const place = layout.placeOf({ city, country });
  return {
    property,
    site: layout.singleLine(siteName) || property,
    place,
    eyebrow: [property, place].filter(Boolean).join(" · "),
    guest: layout.firstName(guestName),
  };
};

const stayRows = ({ checkIn, checkOut, checkInFrom, checkOutFrom, guests, publicBookingRef }) => [
  { label: "Arrival", value: withTime(layout.stayDate(checkIn), "from", layout.clockTime(checkInFrom)) },
  { label: "Departure", value: withTime(layout.stayDate(checkOut), "by", layout.clockTime(checkOutFrom)) },
  { label: "Guests", value: layout.guestCount(guests) },
  { label: "Booking reference", value: layout.singleLine(publicBookingRef), mono: true },
];

const priceRows = ({ priceBreakdown, total, checkIn, checkOut }) => {
  const currency = priceBreakdown?.currency;
  const nights = layout.nightsBetween(checkIn, checkOut);
  const nightly = priceBreakdown?.nightlyBaseTotal;
  const rows = [];
  if (typeof nightly === "number" && nights > 0) {
    const perNight = nightly % nights === 0 ? `${layout.money(nightly / nights, currency)} × ` : "";
    rows.push({ label: `${perNight}${nightsLabel(nights)}`, value: layout.money(nightly, currency) });
  }
  if (typeof priceBreakdown?.cleaningFee === "number") {
    rows.push({ label: "Cleaning fee", value: layout.money(priceBreakdown.cleaningFee, currency) });
  }
  return [...rows, { label: "Total", value: layout.money(total, currency), strong: true }];
};

export const requestReceivedEmail = (request) => {
  const { property, site, place, eyebrow, guest } = namesOf(request);
  const propertyUrl = layout.httpsUrl(request.propertyUrl);
  const intro = `Thank you for your request for ${property}${place ? ` in ${place}` : ""}. The host will check it and get back to you.`;
  const [stay, reference] = [stayRows(request).slice(0, 3), stayRows(request).slice(3)];
  const prices = priceRows(request);
  const footer = [REPLY_LINE, poweredBy(site)];
  const text = [
    `Hello ${guest},`,
    `${intro} You have not paid anything yet.`,
    layout.textRows([...stay, ...prices, ...reference]),
    ["What happens next", ...REQUEST_STEPS.map((step, index) => `${index + 1}. ${step}`)].join("\n"),
    ...(propertyUrl ? [`View the property: ${propertyUrl}`] : []),
    footer.join("\n"),
  ].join("\n\n");
  const html = layout.renderEmail({
    siteName: site,
    label: "Request received",
    photoUrl: request.photoUrl,
    photoAlt: property,
    eyebrow,
    title: "Your request has been sent",
    intro: [`Hello ${guest}, ${intro} `, { strong: "You have not paid anything yet." }],
    blocks: [
      layout.card(layout.htmlRows([stay, prices, reference])),
      layout.steps("What happens next", REQUEST_STEPS),
      ...(propertyUrl ? [layout.section(layout.button(propertyUrl, "View the property"))] : []),
    ],
    footer,
  });
  return { subject: `Your request for ${property} has been sent`, text, html };
};

export const paymentLinkGuestEmail = (accepted) => {
  const payUrl = layout.httpsUrl(accepted.url);
  if (!payUrl) {
    throw new Error("The payment link is not a valid https address.");
  }
  const { property, site, eyebrow, guest } = namesOf(accepted);
  const amount = layout.money(accepted.total, accepted.currency);
  const deadline = `Link valid until ${layout.validUntil(accepted.expiresAt)}`;
  const range = layout.stayRange(accepted.checkIn, accepted.checkOut);
  const intro = `The host of ${property} accepted your request for ${range}. Pay before the link expires to confirm your stay. Until then the dates are held for you.`;
  const rows = stayRows(accepted);
  const footer = [UNPAID_LINE, poweredBy(site)];
  const text = [
    `Hello ${guest},`,
    intro,
    [`Amount to pay: ${amount}`, `Pay securely: ${payUrl}`, deadline].join("\n"),
    layout.textRows(rows),
    footer.join("\n"),
  ].join("\n\n");
  const box = { label: "Amount to pay", note: deadline, amount, href: payUrl, action: "Pay securely" };
  const html = layout.renderEmail({
    siteName: site,
    label: "Request accepted",
    labelColor: layout.GREEN,
    eyebrow,
    title: `Good news, ${guest}. Your stay is almost booked.`,
    intro: [intro],
    blocks: [
      layout.amountBox({ ...box, smallPrint: "Secure payment by Stripe" }),
      layout.section(layout.htmlRows([rows])),
    ],
    footer,
  });
  return { subject: `Your request for ${property} was accepted: please pay to book`, text, html };
};
