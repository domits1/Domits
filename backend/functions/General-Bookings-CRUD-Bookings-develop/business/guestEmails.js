import {
  button,
  card,
  clockTime,
  firstName,
  guestCount,
  heading,
  htmlRows,
  httpsUrl,
  money,
  nightsBetween,
  placeOf,
  renderEmail,
  section,
  singleLine,
  stayDate,
  steps,
  textRows,
} from "./guestEmailLayout.js";

const FALLBACK_PROPERTY_NAME = "the property";
const REQUEST_STEPS = [
  "The host checks your request and accepts or declines it.",
  "If accepted, you get an email with a secure link to pay.",
  "After payment your stay is confirmed.",
];
const REPLY_LINE = "Questions? Just reply to this email and the host will answer.";

const poweredBy = (siteName) => `${siteName} · booked through the host's own website, powered by Domits`;

const withTime = (date, word, time) => (time ? `${date}, ${word} ${time}` : date);

const nightsLabel = (nights) => (nights === 1 ? "1 night" : `${nights} nights`);

const namesOf = ({ propertyName, siteName }) => {
  const property = singleLine(propertyName) || FALLBACK_PROPERTY_NAME;
  return { property, site: singleLine(siteName) || property };
};

const stayRows = ({ checkIn, checkOut, checkInFrom, checkOutFrom, guests }) => [
  { label: "Arrival", value: withTime(stayDate(checkIn), "from", clockTime(checkInFrom)) },
  { label: "Departure", value: withTime(stayDate(checkOut), "by", clockTime(checkOutFrom)) },
  { label: "Guests", value: guestCount(guests) },
];

const priceRows = ({ priceBreakdown, total, checkIn, checkOut }) => {
  const currency = priceBreakdown?.currency || "EUR";
  const nights = nightsBetween(checkIn, checkOut);
  const nightly = priceBreakdown?.nightlyBaseTotal;
  const rows = [];
  if (typeof nightly === "number" && nights > 0) {
    const label =
      nightly % nights === 0 ? `${money(nightly / nights, currency)} × ${nightsLabel(nights)}` : nightsLabel(nights);
    rows.push({ label, value: money(nightly, currency) });
  }
  if (typeof priceBreakdown?.cleaningFee === "number") {
    rows.push({ label: "Cleaning fee", value: money(priceBreakdown.cleaningFee, currency) });
  }
  rows.push({ label: "Total", value: money(total, currency), strong: true });
  return rows;
};

const referenceRow = (publicBookingRef) => ({
  label: "Booking reference",
  value: singleLine(publicBookingRef),
  mono: true,
});

export const requestReceivedEmail = (request) => {
  const { property, site } = namesOf(request);
  const place = placeOf(request);
  const propertyUrl = httpsUrl(request.propertyUrl);
  const greeting = `Hello ${firstName(request.guestName)},`;
  const intro = `Thank you for your request for ${property}${
    place ? ` in ${place}` : ""
  }. The host will check it and get back to you.`;
  const stay = stayRows(request);
  const prices = priceRows(request);
  const reference = referenceRow(request.publicBookingRef);
  const footer = [REPLY_LINE, poweredBy(site)];
  const text = [
    greeting,
    `${intro} You have not paid anything yet.`,
    textRows([...stay, ...prices, reference]),
    ["What happens next", ...REQUEST_STEPS.map((step, index) => `${index + 1}. ${step}`)].join("\n"),
    ...(propertyUrl ? [`View the property: ${propertyUrl}`] : []),
    footer.join("\n"),
  ].join("\n\n");
  const html = renderEmail({
    siteName: site,
    label: "Request received",
    photoUrl: request.photoUrl,
    photoAlt: property,
    eyebrow: [property, place].filter(Boolean).join(" · "),
    title: "Your request has been sent",
    intro: [`${greeting} ${intro} `, { strong: "You have not paid anything yet." }],
    blocks: [
      card(htmlRows([stay, prices, [reference]])),
      section(`${heading("What happens next")}${steps(REQUEST_STEPS)}`),
      ...(propertyUrl ? [section(button(propertyUrl, "View the property"))] : []),
    ],
    footer,
  });
  return { subject: `Your request for ${property} has been sent`, text, html };
};
