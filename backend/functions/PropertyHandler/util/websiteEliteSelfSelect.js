import { listsAccount } from "./websiteAccountList.js";

export const ELITE_SELF_SELECT_ACCOUNT_IDS_VARIABLE = "DIRECT_BOOKING_WEBSITE_ELITE_SELF_SELECT_ACCOUNT_IDS";

export const isEliteSelfSelectOnFor = (accountId) => listsAccount(ELITE_SELF_SELECT_ACCOUNT_IDS_VARIABLE, accountId);
