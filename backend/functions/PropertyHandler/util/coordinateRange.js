const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

const toFiniteNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

// Callers must pass the raw stored values. A value that is rounded first can slip into range
// (90.001 becomes 90). That would hide a corrupt stored value behind a valid-looking point,
// so the range is checked here and rounding happens after.
export const toValidCoordinates = (latitude, longitude) => {
  const validLatitude = toFiniteNumber(latitude);
  const validLongitude = toFiniteNumber(longitude);
  const isOnTheGlobe =
    validLatitude !== null &&
    validLongitude !== null &&
    Math.abs(validLatitude) <= MAX_LATITUDE &&
    Math.abs(validLongitude) <= MAX_LONGITUDE;
  return isOnTheGlobe ? { latitude: validLatitude, longitude: validLongitude } : null;
};
