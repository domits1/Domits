const CLOCK_TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

const cleanText = (value) => {
  const isText = typeof value === "string" || typeof value === "number";
  return isText ? String(value).replaceAll(/\s+/g, " ").trim() : "";
};

export const formatClockTime = (value) => {
  const text = cleanText(value);
  const match = CLOCK_TIME_PATTERN.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    return text;
  }

  return `${match[1].padStart(2, "0")}:${match[2]}`;
};
