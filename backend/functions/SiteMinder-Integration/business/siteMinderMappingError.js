export class SiteMinderMappingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SiteMinderMappingError";
    this.code = code;
  }
}

export const requireText = (value, label) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new SiteMinderMappingError("SITEMINDER_MAPPING_INVALID", `${label} is required`);
  }
  return value.trim();
};
