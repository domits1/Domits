const EVERY_ACCOUNT = "*";

export const listsAccount = (variableName, accountId) => {
  if (typeof accountId !== "string" || accountId === "") return false;
  const listed = String(process.env[variableName] || "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  return listed.includes(EVERY_ACCOUNT) || listed.includes(accountId);
};
