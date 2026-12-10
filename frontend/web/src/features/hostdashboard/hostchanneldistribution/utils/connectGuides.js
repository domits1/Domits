import bookingExtranetProvider from "../images/guide/booking-com/01-extranet-connectivity-provider.webp";
import bookingExtranetSearch from "../images/guide/booking-com/02-extranet-search-channex.webp";
import bookingExtranetChoose from "../images/guide/booking-com/03-extranet-choose-channex.png";
import bookingDomitsCreate from "../images/guide/booking-com/04-domits-create.png";
import bookingDomitsHotelId from "../images/guide/booking-com/05-domits-hotel-id.png";
import bookingDomitsMapping from "../images/guide/booking-com/06-domits-mapping.png";
import bookingDomitsActivate from "../images/guide/booking-com/07-domits-activate.webp";

// The connect guides, one per platform: what the host does on the platform's own site, then what
// they do in the Channex screen inside Domits. Short on purpose: say what to do and where.
// Extranet pictures are from Channex's help article, used with Channex's permission (10 Dec 2026).
// Steps without a picture show text only, until a picture exists.

const IN_DOMITS = { id: "in-domits", title: "In Domits" };
const onPlatform = (platformName) => ({ id: "on-platform", title: `On ${platformName}` });

const GUIDES = {
  "booking-com": {
    platformName: "Booking.com",
    sections: [
      {
        ...onPlatform("Booking.com"),
        steps: [
          {
            text: "In the Booking.com Extranet, open Account → Connectivity provider. Note the property ID next to your property name at the top: you need it in Domits.",
            image: bookingExtranetProvider,
            alt: "Booking.com Extranet with the Account menu open and Connectivity provider highlighted",
          },
          {
            text: "Click Search and type Channex.",
            image: bookingExtranetSearch,
            alt: "Connectivity provider page in the Booking.com Extranet with the Search button",
          },
          {
            text: "Choose Channex.io, click Next and accept the agreement.",
            image: bookingExtranetChoose,
            alt: "Channex.io in the Booking.com provider search, with the Next button",
          },
        ],
      },
      {
        ...IN_DOMITS,
        steps: [
          {
            text: "Turn on Booking.com on the Distribution page, tick the line and click Continue. In the Channex screen, click Create.",
            image: bookingDomitsCreate,
            alt: "The Channex screen in Domits with an empty channel list and the Create button",
          },
          {
            text: "Choose Booking.com, enter your property ID as Hotel ID and click Next.",
            image: bookingDomitsHotelId,
            alt: "Create Channel form with Booking.com chosen and the Hotel ID field",
          },
          {
            text: "On Mapping, link your room and rate, then click Save.",
            image: bookingDomitsMapping,
            alt: "Mapping tab listing Booking.com rooms and rates next to Not mapped links",
          },
          {
            text: "In the channel list, open Actions and click Activate. Then click Done.",
            image: bookingDomitsActivate,
            alt: "Channel list with the Actions menu open and Activate highlighted",
          },
        ],
      },
    ],
  },
  airbnb: {
    platformName: "Airbnb",
    sections: [
      {
        ...onPlatform("Airbnb"),
        steps: [
          { text: "Make sure you can log in to Airbnb as the owner of the account, not as a co-host." },
          { text: "If another channel manager is connected to your Airbnb account, disconnect it first." },
        ],
      },
      {
        ...IN_DOMITS,
        steps: [
          { text: "Turn on Airbnb on the Distribution page, tick both lines and click Continue. In the Channex screen, click Create." },
          { text: "Choose Airbnb and click Connect to Airbnb. Log in to Airbnb in the window that opens and accept." },
          { text: "Back in the Channex screen, on Mapping, link your listing to your room and rate, then click Save. Then click Done." },
        ],
      },
    ],
  },
  vrbo: {
    platformName: "Vrbo",
    sections: [
      {
        ...onPlatform("Vrbo"),
        steps: [
          { text: "Make sure your Vrbo account is not linked to other software. If it is, ask Vrbo support to unlink it." },
          { text: "Remove all iCal links from your Vrbo listing." },
          { text: "Have the owner's phone ready: Vrbo sends a sign-in code to it while you connect." },
        ],
      },
      {
        ...IN_DOMITS,
        steps: [
          { text: "Turn on Vrbo on the Distribution page, tick both lines and click Continue. In the Channex screen, click Create." },
          { text: "Choose Vrbo, enter your Vrbo username and password, click Authenticate and enter the code from the owner's phone." },
          { text: "On Mapping, link your listing to your room and rate, then click Save." },
          { text: "In the channel list, open Actions and click Activate. Then click Done." },
        ],
      },
    ],
  },
};

const GUIDE_SLUGS = { BookingCom: "booking-com", Airbnb: "airbnb", Vrbo: "vrbo" };

// hasOwn: a slug such as "constructor" must not find something on the prototype.
export function describeConnectGuide(slug) {
  return typeof slug === "string" && Object.hasOwn(GUIDES, slug) ? GUIDES[slug] : null;
}

export function connectGuidePath(otaCode, { section } = {}) {
  const slug = Object.hasOwn(GUIDE_SLUGS, otaCode) ? GUIDE_SLUGS[otaCode] : null;
  if (!slug) return null;
  const path = `/hostdashboard/distribution/guide/${slug}`;
  return section ? `${path}#${section}` : path;
}
