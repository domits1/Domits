const SEPARATORS = /[\s().-]/g;
const INTERNATIONAL = /^(?:\+|00)([1-9]\d{6,14})$/;

export const toInternationalDigits = (value) => {
  if (typeof value !== "string") return null;
  return value.replace(SEPARATORS, "").match(INTERNATIONAL)?.[1] ?? null;
};
