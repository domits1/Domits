// The listing's live Channex mapping, shared by the routes that need a Channex property with channels
// (the connect screen and disconnect, design note D1 and D5, #506). Only an ACTIVE mapping with a Channex
// property counts: a claim still being provisioned has nothing to open or disconnect.
// Returns the mapping with the host's account, or null.

const CHANNEL = "CHANNEX";
const ACTIVE = "ACTIVE";

export const findLiveChannexMapping = async ({ accounts, props }, userId, domitsPropertyId) => {
  const account = await accounts.findByUserIdAndChannel(userId, CHANNEL);
  if (!account) return null;
  const mapping = await props.findInUseByAccountAndListing(account.id, domitsPropertyId);
  if (mapping?.status !== ACTIVE || !mapping.externalPropertyId) return null;
  return { ...mapping, account };
};
