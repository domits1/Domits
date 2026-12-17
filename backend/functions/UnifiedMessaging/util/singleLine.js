const MAX_TITLE_LENGTH = 80;

export const toSingleLine = (title) =>
  String(title ?? "")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
