import { toValidCoordinates } from "./coordinateRange.js";

const NO_COORDINATES = Object.freeze({ latitude: null, longitude: null });

// The stored point, every digit. Only the route of the owner and co-host may use this. Everything else
// goes through toApproximateCoordinates, which rounds. A value that is not on the globe gives null,
// so the editor shows its note instead of a pin in the wrong place.
export const toExactCoordinates = (latitude, longitude) => {
  const exact = toValidCoordinates(latitude, longitude);
  // Adding 0 turns -0 into 0.
  return exact ? { latitude: exact.latitude + 0, longitude: exact.longitude + 0 } : { ...NO_COORDINATES };
};
