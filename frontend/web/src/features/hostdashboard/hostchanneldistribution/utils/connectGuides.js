import bookingExtranetProvider from "../images/guide/booking-com/01-extranet-connectivity-provider.webp";
import bookingExtranetSearch from "../images/guide/booking-com/02-extranet-search-channex.webp";
import bookingExtranetChoose from "../images/guide/booking-com/03-extranet-choose-channex.png";
import bookingDomitsCreate from "../images/guide/booking-com/04-domits-create-bookingcom.png";
import airbnbDomitsCreate from "../images/guide/airbnb/00-domits-create-airbnb.png";
import vrboDomitsCreate from "../images/guide/vrbo/00-domits-create-vrbo.png";
import bookingDomitsHotelId from "../images/guide/booking-com/05-domits-hotel-id.png";
import bookingDomitsMapping from "../images/guide/booking-com/06-domits-mapping.png";
import bookingDomitsActivate from "../images/guide/booking-com/07-domits-activate.webp";
import airbnbDomitsConnect from "../images/guide/airbnb/01-domits-connect-with-airbnb.png";
import airbnbDomitsMapping from "../images/guide/airbnb/02-domits-mapping.png";
import airbnbDomitsPublished from "../images/guide/airbnb/03-domits-listing-published.png";
import vrboLinkedToSoftware from "../images/guide/vrbo/01-vrbo-linked-to-software.png";
import vrboDomitsMapping from "../images/guide/vrbo/02-domits-mapping.png";
import expediaExtranetConnectivity from "../images/guide/expedia/01-extranet-connectivity-settings.png";
import expediaExtranetEdit from "../images/guide/expedia/02-extranet-connectivity-edit.png";
import expediaDomitsCreate from "../images/guide/expedia/03-domits-create-channel.png";
import expediaDomitsMapping from "../images/guide/expedia/04-domits-mapping.png";
import agodaDomitsCreate from "../images/guide/agoda/01-domits-create-channel.png";
import agodaDomitsMapping from "../images/guide/agoda/02-domits-mapping.png";
import tripComDomitsCreate from "../images/guide/trip-com/01-domits-create-channel.png";
import tripComDomitsMapping from "../images/guide/trip-com/02-domits-mapping.png";
import { ENGLISH_TEXTS, fillIn } from "./distributionTexts";

// The connect guides, one per platform: what the host does on the platform's own site, then what
// they do in the Channex screen inside Domits. Short on purpose: say what to do and where.
// Pictures from Channex's help articles are used with Channex's permission (10 Dec 2026).
// The step texts and the pictures' alt texts live in the language file (#4312), in the same order as the pictures
// below; null is a step without a picture. The Activate picture looks the same for every platform.
const GUIDE_PICTURES = {
  "booking-com": {
    platformName: "Booking.com",
    onPlatform: [bookingExtranetProvider, bookingExtranetSearch, bookingExtranetChoose],
    inDomits: [bookingDomitsCreate, bookingDomitsHotelId, bookingDomitsMapping, bookingDomitsActivate],
  },
  airbnb: {
    platformName: "Airbnb",
    onPlatform: [null, null],
    inDomits: [airbnbDomitsCreate, airbnbDomitsConnect, airbnbDomitsMapping, airbnbDomitsPublished],
  },
  vrbo: {
    platformName: "Vrbo",
    onPlatform: [vrboLinkedToSoftware, null, null],
    inDomits: [vrboDomitsCreate, null, vrboDomitsMapping, bookingDomitsActivate],
  },
  expedia: {
    platformName: "Expedia",
    onPlatform: [expediaExtranetConnectivity, expediaExtranetEdit],
    inDomits: [null, expediaDomitsCreate, expediaDomitsMapping, bookingDomitsActivate],
  },
  agoda: {
    platformName: "Agoda",
    onPlatform: [null, null, null],
    inDomits: [null, agodaDomitsCreate, agodaDomitsMapping, bookingDomitsActivate],
  },
  "trip-com": {
    platformName: "Trip.com",
    onPlatform: [null, null],
    inDomits: [null, tripComDomitsCreate, tripComDomitsMapping, bookingDomitsActivate],
  },
  "hopper-homes": {
    platformName: "Hopper Homes",
    onPlatform: [null, null, null],
    inDomits: [null, null, null, null, bookingDomitsActivate, null],
  },
};

const GUIDE_SLUGS = {
  BookingCom: "booking-com",
  Airbnb: "airbnb",
  Vrbo: "vrbo",
  Expedia: "expedia",
  Agoda: "agoda",
  TripCom: "trip-com",
  HopperHomes: "hopper-homes",
};

const stepsOf = (stepTexts, pictures) =>
  stepTexts.map(({ text, alt }, index) => (pictures[index] ? { text, image: pictures[index], alt } : { text }));

// hasOwn: a slug such as "constructor" must not find something on the prototype.
export function describeConnectGuide(slug, texts = ENGLISH_TEXTS) {
  if (typeof slug !== "string" || !Object.hasOwn(GUIDE_PICTURES, slug)) return null;
  const { platformName, onPlatform, inDomits } = GUIDE_PICTURES[slug];
  const stepTexts = texts.guide.steps[slug];
  return {
    platformName,
    sections: [
      {
        id: "on-platform",
        title: fillIn(texts.guide.onPlatform, { platform: platformName }),
        steps: stepsOf(stepTexts.onPlatform, onPlatform),
      },
      { id: "in-domits", title: texts.guide.inDomits, steps: stepsOf(stepTexts.inDomits, inDomits) },
    ],
  };
}

export function connectGuidePath(otaCode, { section } = {}) {
  const slug = Object.hasOwn(GUIDE_SLUGS, otaCode) ? GUIDE_SLUGS[otaCode] : null;
  if (!slug) return null;
  const path = `/hostdashboard/distribution/guide/${slug}`;
  return section ? `${path}#${section}` : path;
}
