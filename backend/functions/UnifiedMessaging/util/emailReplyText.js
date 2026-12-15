export const ANSWER_ABOVE_LINE = "--- Write your answer above this line ---";

const isQuoted = (line) => line.startsWith(">");
const isEmpty = (line) => line.trim() === "";
const hasAddress = (lines) => lines.some((line) => /\S@\S/.test(line));

const dropTrailing = (lines, shouldDrop) => {
  let end = lines.length;
  while (end > 0 && shouldDrop(lines[end - 1])) end -= 1;
  return lines.slice(0, end);
};

const isSenderBlock = (lines) =>
  hasAddress(lines) && (lines.at(-1).trimEnd().endsWith(":") || /^(?:_{5,}|\S+: )/.test(lines[0]));

const dropSenderBlock = (lines) => {
  const lastEmpty = lines.findLastIndex(isEmpty);
  return isSenderBlock(lines.slice(lastEmpty + 1)) ? lines.slice(0, lastEmpty + 1) : lines;
};

const dropQuote = (lines) => dropTrailing(lines, (line) => isEmpty(line) || isQuoted(line));

export const readNewText = (text) => {
  const lines = String(text ?? "").split(/\r?\n/);
  const marker = lines.findIndex((line) => line.includes(ANSWER_ABOVE_LINE));
  if (marker === -1) return dropQuote(lines).join("\n").trim();

  const above = dropQuote(lines.slice(0, marker));
  const answer = above.length > 0 ? dropSenderBlock(above).join("\n").trim() : "";
  if (answer || !isQuoted(lines[marker])) return answer;

  return lines
    .slice(marker)
    .filter((line) => !isQuoted(line))
    .join("\n")
    .trim();
};
