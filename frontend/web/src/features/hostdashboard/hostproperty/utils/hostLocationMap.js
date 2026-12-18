const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;
const STORED_POINT_ZOOM = 16;
const CITY_MAP_ZOOM = 14;
// The database column has seven decimals. toFixed also stops a very small number from printing as 1e-7.
const COORDINATE_DECIMALS = 7;

export const STORED_POINT_NOTE =
  "The pin is the location stored for your property. Only you and your co-hosts see this exact point. Guests see an approximate area until their booking is confirmed.";
export const ADDRESS_CHANGED_HINT =
  "You changed the address. The pin still shows the saved address. Save your changes to update it.";
export const MISSING_POINT_NOTE = "We couldn't place this address on the map yet. Save the address to try again.";
export const LOAD_FAILED_NOTE = "We couldn't load the stored location. Reload the page to see it.";

const isCoordinate = (value, limit) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

// Numbers only, as the backend sends them. A string or a half point is not trusted, and the editor falls back to the city.
export const getStoredPoint = (location) =>
  isCoordinate(location?.latitude, MAX_LATITUDE) && isCoordinate(location?.longitude, MAX_LONGITUDE)
    ? { latitude: location.latitude, longitude: location.longitude }
    : null;

// q=<point> makes the embed show a pin. That is what the host wants to check. Only the host's editor builds this url,
// but the map provider (Google) receives the exact point too, because it is in the iframe url.
export const buildStoredPointMapUrl = ({ latitude, longitude }) =>
  `https://maps.google.com/maps?q=${latitude.toFixed(COORDINATE_DECIMALS)},${longitude.toFixed(COORDINATE_DECIMALS)}&z=${STORED_POINT_ZOOM}&output=embed`;

// Only city and country, never the street, the house number or the postal code.
export const buildCityMapUrl = ({ city, country }) => {
  const query = [city, country].filter(Boolean).join(", ");
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=${CITY_MAP_ZOOM}&output=embed`;
};

const ADDRESS_FIELDS = ["street", "houseNumber", "postalCode", "city", "country"];
const normalizeAddressPart = (value) => String(value ?? "").trim();

// The stored point belongs to the saved address. This tells whether the form still shows that address.
export const isSameAddress = (savedAddress, currentAddress) =>
  !savedAddress ||
  !currentAddress ||
  ADDRESS_FIELDS.every(
    (field) => normalizeAddressPart(savedAddress[field]) === normalizeAddressPart(currentAddress[field])
  );

export const getHostMap = (locationPoint, address, { addressChanged = false, loadFailed = false } = {}) => {
  const point = getStoredPoint(locationPoint);
  if (point) {
    return {
      kind: "stored",
      url: buildStoredPointMapUrl(point),
      title: "Stored location of this property",
      label: "Map preview — stored location",
      note: STORED_POINT_NOTE,
      hint: addressChanged ? ADDRESS_CHANGED_HINT : null,
    };
  }
  const hasCity = Boolean(address?.city || address?.country);
  return {
    kind: "city",
    url: hasCity ? buildCityMapUrl(address) : null,
    title: "City map preview",
    label: "Map preview — city only",
    // A failed read says nothing about the address, so it must not claim the address could not be placed.
    note: loadFailed ? LOAD_FAILED_NOTE : MISSING_POINT_NOTE,
    hint: null,
  };
};
