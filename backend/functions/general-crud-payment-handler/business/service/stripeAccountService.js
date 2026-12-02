import Stripe from "stripe";
import { createHash, randomUUID } from "node:crypto";

import StripeAccountRepository from "../../data/stripeAccountRepository.js";
import AuthManager from "../../auth/authManager.js";
import { NotFoundException } from "../../util/exception/NotFoundException.js";
import { BadRequestException } from "../../util/exception/badRequestException.js";
import { toCountryCode } from "database/util/countryCode";

const getAuth = (event) => event.headers.Authorization;
const unixNow = () => Math.floor(Date.now() / 1000);

// Stripe's current self-serve cross-border regions: US, UK, EEA, Canada and Switzerland.
 // The platform and connected account must both be in these regions.
 // https://docs.stripe.com/connect/connect-cross-border-payouts
const SELF_SERVE_CROSS_BORDER_PAYOUT_COUNTRY_CODES = new Set([
  "AT", "BE", "BG", "CA", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI",
  "FR", "GB", "GR", "HR", "HU", "IE", "IS", "IT", "LI", "LT", "LU", "LV",
  "MT", "NL", "NO", "PL", "PT", "RO", "SE", "SI", "SK", "US",
]);

const createCountryError = (code, message) => {
  const error = new BadRequestException(message);
  error.code = code;
  return error;
};

const isLegacyAccountUnavailable = (error) =>
  error?.type === "StripePermissionError" && error?.code === "account_invalid" && error?.statusCode === 403;

const getAllowlistedUserIds = (environmentVariable) =>
  (process.env[environmentVariable] || "")
    .split(",")
    .map((userId) => userId.trim())
    .filter(Boolean);

const isHostAllowlistedForLegacyRecovery = (cognitoUserId) =>
  getAllowlistedUserIds("STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS").includes(cognitoUserId);

const isHostAllowlistedForCountryMismatchRecovery = (cognitoUserId) =>
  getAllowlistedUserIds("STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS").includes(cognitoUserId);

const isLegacyAccountRecoveryEnabled = (cognitoUserId) =>
  process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED === "true"
  || isHostAllowlistedForLegacyRecovery(cognitoUserId);

const createLegacyAccountIdempotencyKey = (cognitoUserId, previousAccountId) => {
  const recoveryKey = createHash("sha256")
    .update(`${cognitoUserId}:${previousAccountId}`)
    .digest("hex");
  return `stripe-legacy-recovery-${recoveryKey}`;
};

const createCountryMismatchRecoveryIdempotencyKey = (cognitoUserId, previousAccountId, countryCode) => {
  const recoveryKey = createHash("sha256")
    .update(`${cognitoUserId}:${previousAccountId}:${countryCode}`)
    .digest("hex");
  return `stripe-country-recovery-${recoveryKey}`;
};

const createStripeRequestError = (error, operation) => {
  const accountMissing = error?.code === "resource_missing";
  let statusCode = 502;
  let code = "STRIPE_ONBOARDING_LINK_FAILED";
  let message = "We couldn't create a Stripe access link. Please try again. If the problem continues, contact Domits support.";

  if (accountMissing) {
    statusCode = 409;
    code = "STRIPE_ACCOUNT_NOT_FOUND";
    message = "The saved Stripe account could not be found in this Stripe platform. Please contact Domits support before reconnecting.";
  } else if (operation === "account_lookup") {
    code = "STRIPE_ACCOUNT_LOOKUP_FAILED";
    message = "We couldn't verify your saved Stripe connection. Please try again. If the problem continues, contact Domits support.";
  }

  if (!accountMissing && error?.statusCode >= 500) {
    statusCode = 503;
  }

  console.error("Stripe connected account request failed.", {
    operation,
    errorType: error?.type,
    errorCode: error?.code,
    statusCode: error?.statusCode,
    requestId: error?.requestId,
  });

  const requestError = new Error(message);
  requestError.name = "StripeAccountRequestError";
  requestError.operation = operation;
  requestError.statusCode = statusCode;
  requestError.code = code;
  requestError.cause = error;
  return requestError;
};

export default class StripeAccountService {
  constructor() {
    this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    this.refreshUrl = process.env.REFRESH_URL;
    this.returnUrl = process.env.RETURN_URL;
    this.authManager = new AuthManager();
    this.stripeAccountRepository = new StripeAccountRepository();
  }

  async createOnboardingLink(accountId) {
    const link = await this.stripe.accountLinks.create({
      account: accountId,
      refresh_url: this.refreshUrl,
      return_url: this.returnUrl,
      type: "account_onboarding",
    });
    return link.url;
  }

  async createStripeAccountLinks(accountId, onboardingComplete) {
    let loginLinkUrl = null;
    let onboardingUrl = null;

    try {
      if (!onboardingComplete) {
        onboardingUrl = await this.createOnboardingLink(accountId);
      } else {
        const links = await this.createLoginLinkOrOnboarding(accountId);
        loginLinkUrl = links.loginLinkUrl;
        onboardingUrl = links.onboardingUrl;
      }
    } catch (error) {
      throw createStripeRequestError(error, "onboarding_link");
    }

    return { loginLinkUrl, onboardingUrl };
  }

  async createStripeAccount(event) {
    const token = getAuth(event);
    const { 
      email: userEmail,
       sub: cognitoUserId 
      } = await this.authManager.authenticateUser(token);

    if (!cognitoUserId) {
      throw new BadRequestException("Missing required field: cognitoUserId");
    }

    const stripeAccount = await this.stripeAccountRepository.getExistingStripeAccount(cognitoUserId);
    let isLegacyAccountRecovery = false;
    let legacyAccountLookupError = null;

    if (stripeAccount?.account_id) {
      try {
        const statusDetails = await this.buildStatusForStripeAccount(stripeAccount.account_id, {
          includeLinks: false,
        });
        if (isHostAllowlistedForCountryMismatchRecovery(cognitoUserId)) {
          const companyCountry = await this.stripeAccountRepository.getCompanyCountry(cognitoUserId);
          if (typeof companyCountry !== "string" || !companyCountry.trim()) {
            throw createCountryError(
              "STRIPE_COMPANY_COUNTRY_REQUIRED",
              "Add your country in Company settings before connecting Stripe."
            );
          }

          const countryCode = toCountryCode(companyCountry);
          if (!countryCode) {
            throw createCountryError(
              "STRIPE_COMPANY_COUNTRY_INVALID",
              "Choose a recognized country from the list in Company settings before connecting Stripe."
            );
          }

          if (statusDetails.stripeCountryCode !== countryCode) {
            if (!SELF_SERVE_CROSS_BORDER_PAYOUT_COUNTRY_CODES.has(countryCode)) {
              throw createCountryError(
                "STRIPE_COUNTRY_NOT_SUPPORTED",
                "Stripe payouts are not currently available in your country. Please contact Domits support for assistance."
              );
            }

            return await this.replaceCountryMismatchedAccount({
              cognitoUserId,
              stripeAccount,
              stripeCountryCode: statusDetails.stripeCountryCode,
              countryCode,
            });
          }
        }

        const detailsWithoutCountry = { ...statusDetails };
        delete detailsWithoutCountry.stripeCountryCode;
        const links = await this.createStripeAccountLinks(
          stripeAccount.account_id,
          detailsWithoutCountry.onboardingComplete
        );
        const details = { ...detailsWithoutCountry, ...links };
        const message = details.onboardingComplete
          ? "Existing Stripe account found. Redirecting to Stripe Express Dashboard."
          : "Existing Stripe account found. Redirecting to Stripe onboarding.";

        return { statusCode: 200, message, details };
      } catch (error) {
        if (error?.operation !== "account_lookup" || !isLegacyAccountUnavailable(error?.cause)) {
          throw error;
        }

        if (!isLegacyAccountRecoveryEnabled(cognitoUserId)) {
          const recoveryDisabled = new Error(
            "Your saved Stripe connection needs manual review. Contact Domits support; recovery is not enabled for this host."
          );
          recoveryDisabled.statusCode = 409;
          recoveryDisabled.code = "STRIPE_ACCOUNT_RECOVERY_DISABLED";
          throw recoveryDisabled;
        }

        isLegacyAccountRecovery = true;
        legacyAccountLookupError = error.cause;
      }
    }

    if (!isLegacyAccountRecovery && !userEmail) {
      throw new BadRequestException("Missing required field: userEmail");
    }

    const companyCountry = await this.stripeAccountRepository.getCompanyCountry(cognitoUserId);
    if (typeof companyCountry !== "string" || !companyCountry.trim()) {
      throw createCountryError(
        "STRIPE_COMPANY_COUNTRY_REQUIRED",
        "Add your country in Company settings before connecting Stripe."
      );
    }

    const countryCode = toCountryCode(companyCountry);
    if (!countryCode) {
      throw createCountryError(
        "STRIPE_COMPANY_COUNTRY_INVALID",
        "Choose a recognized country from the list in Company settings before connecting Stripe."
      );
    }

    if (!SELF_SERVE_CROSS_BORDER_PAYOUT_COUNTRY_CODES.has(countryCode)) {
      throw createCountryError(
        "STRIPE_COUNTRY_NOT_SUPPORTED",
        "Stripe payouts are not currently available in your country. Please contact Domits support for assistance."
      );
    }

    const createAccountParams = {
      type: "express",
      country: countryCode,
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    };
    if (!isLegacyAccountRecovery) createAccountParams.email = userEmail;

    if (isLegacyAccountRecovery) {
      return this.replaceExistingStripeAccount({
        cognitoUserId,
        stripeAccount,
        createAccountParams,
        idempotencyKey: createLegacyAccountIdempotencyKey(cognitoUserId, stripeAccount.account_id),
        recoveryAudit: {
          stripeRequestId: legacyAccountLookupError?.requestId || null,
          reason: "account_invalid",
          previousCountry: null,
          newCountry: countryCode,
          createdAt: Date.now(),
        },
        warningMessage: "Created replacement Stripe account for legacy recovery before updating the saved mapping.",
        warningDetails: {
          errorType: legacyAccountLookupError?.type,
          errorCode: legacyAccountLookupError?.code,
          statusCode: legacyAccountLookupError?.statusCode,
          requestId: legacyAccountLookupError?.requestId,
        },
        successMessage: "Legacy Stripe account replaced. Redirecting to onboarding.",
      });
    }

    const account = await this.stripe.accounts.create(createAccountParams);
    await this.stripeAccountRepository.insertStripeAccount(
      randomUUID(),
      account.id,
      cognitoUserId,
      unixNow(),
      unixNow()
    );

    let onboardingUrl;
    try {
      onboardingUrl = await this.createOnboardingLink(account.id);
    } catch (error) {
      throw createStripeRequestError(error, "onboarding_link");
    }

    return {
      statusCode: 202,
      message: "New account created, redirecting to Stripe onboarding.",
      details: {
        accountId: account.id,
        onboardingUrl,
      },
    };
  }

  async replaceCountryMismatchedAccount({ cognitoUserId, stripeAccount, stripeCountryCode, countryCode }) {
    return this.replaceExistingStripeAccount({
      cognitoUserId,
      stripeAccount,
      createAccountParams: {
        type: "express",
        country: countryCode,
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      },
      idempotencyKey: createCountryMismatchRecoveryIdempotencyKey(
        cognitoUserId,
        stripeAccount.account_id,
        countryCode
      ),
      recoveryAudit: {
        stripeRequestId: null,
        reason: "country_mismatch",
        previousCountry: stripeCountryCode,
        newCountry: countryCode,
        createdAt: Date.now(),
      },
      warningMessage: "Created replacement Stripe account for country mismatch before updating the saved mapping.",
      warningDetails: {
        previousCountry: stripeCountryCode,
        newCountry: countryCode,
      },
      successMessage: "Stripe account country corrected. Redirecting to onboarding.",
    });
  }

  async replaceExistingStripeAccount({
    cognitoUserId,
    stripeAccount,
    createAccountParams,
    idempotencyKey,
    recoveryAudit,
    warningMessage,
    warningDetails,
    successMessage,
  }) {
    let account;
    try {
      account = await this.stripe.accounts.create(createAccountParams, { idempotencyKey });
    } catch (error) {
      if (error?.statusCode === 409) {
        const recoveryInProgress = new Error("A Stripe account recovery is already in progress. Please retry Connect Stripe in a moment.");
        recoveryInProgress.statusCode = 409;
        recoveryInProgress.code = "STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS";
        throw recoveryInProgress;
      }
      throw error;
    }

    console.warn(warningMessage, {
      cognitoUserId,
      previousAccountId: stripeAccount.account_id,
      newAccountId: account.id,
      ...warningDetails,
    });

    const mappingReplaced = await this.stripeAccountRepository.replaceStripeAccount(
      cognitoUserId,
      stripeAccount.account_id,
      account.id,
      unixNow(),
      recoveryAudit
    );
    if (!mappingReplaced) {
      const error = new Error("The saved Stripe connection changed while it was being updated. Please retry Connect Stripe.");
      error.statusCode = 409;
      error.code = "STRIPE_ACCOUNT_MAPPING_CONFLICT";
      throw error;
    }

    let onboardingUrl;
    try {
      onboardingUrl = await this.createOnboardingLink(account.id);
    } catch (error) {
      throw createStripeRequestError(error, "onboarding_link");
    }

    return {
      statusCode: 202,
      message: successMessage,
      details: {
        accountId: account.id,
        onboardingUrl,
      },
    };
  }

  async replaceCountryMismatchedAccount({ cognitoUserId, stripeAccount, stripeCountryCode, countryCode }) {
    const createAccountParams = {
      type: "express",
      country: countryCode,
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    };

    let account;
    try {
      account = await this.stripe.accounts.create(createAccountParams, {
        idempotencyKey: createCountryMismatchRecoveryIdempotencyKey(
          cognitoUserId,
          stripeAccount.account_id,
          countryCode
        ),
      });
    } catch (error) {
      if (error?.statusCode === 409) {
        const recoveryInProgress = new Error("A Stripe account recovery is already in progress. Please retry Connect Stripe in a moment.");
        recoveryInProgress.statusCode = 409;
        recoveryInProgress.code = "STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS";
        throw recoveryInProgress;
      }
      throw error;
    }

    console.warn("Created replacement Stripe account for country mismatch before updating the saved mapping.", {
      cognitoUserId,
      previousAccountId: stripeAccount.account_id,
      previousCountry: stripeCountryCode,
      newAccountId: account.id,
      newCountry: countryCode,
    });

    const mappingReplaced = await this.stripeAccountRepository.replaceStripeAccount(
      cognitoUserId,
      stripeAccount.account_id,
      account.id,
      unixNow(),
      {
        stripeRequestId: null,
        reason: "country_mismatch",
        previousCountry: stripeCountryCode,
        newCountry: countryCode,
        createdAt: Date.now(),
      }
    );
    if (!mappingReplaced) {
      const error = new Error("The saved Stripe connection changed while it was being updated. Please retry Connect Stripe.");
      error.statusCode = 409;
      error.code = "STRIPE_ACCOUNT_MAPPING_CONFLICT";
      throw error;
    }

    let onboardingUrl;
    try {
      onboardingUrl = await this.createOnboardingLink(account.id);
    } catch (error) {
      throw createStripeRequestError(error, "onboarding_link");
    }

    return {
      statusCode: 202,
      message: "Stripe account country corrected. Redirecting to onboarding.",
      details: {
        accountId: account.id,
        onboardingUrl,
      },
    };
  }

  async createLoginLinkOrOnboarding(accountId) {
    try {
      const login = await this.stripe.accounts.createLoginLink(accountId);
      return { loginLinkUrl: login.url, onboardingUrl: null };
    } catch {
      const onboardingUrl = await this.createOnboardingLink(accountId);
      return { loginLinkUrl: null, onboardingUrl };
    }
  }

  async getStatusOfStripeAccount(event) {
    const token = getAuth(event);
    const { sub: cognitoUserId } = await this.authManager.authenticateUser(token);

    if (!cognitoUserId) {
      throw new BadRequestException("Missing required field: cognitoUserId");
    }

    const stripeAccount = await this.stripeAccountRepository.getExistingStripeAccount(cognitoUserId);

    if (!stripeAccount?.account_id) {
      throw new NotFoundException("No Stripe account has been found, please create one first.");
    }

    const details = await this.buildStatusForStripeAccount(stripeAccount.account_id);
    delete details.stripeCountryCode;
    const message = details.onboardingComplete
      ? "Account onboarded. Redirecting to Stripe Express Dashboard."
      : "Onboarding not complete. Redirecting to Stripe onboarding.";

    return { statusCode: 200, message, details };
  }

  async buildStatusForStripeAccount(accountId, { includeLinks = true } = {}) {
    let onboardingComplete = false;
    let chargesEnabled = false;
    let payoutsEnabled = false;
    let bankDetailsProvided = false;

    let account;
    try {
      account = await this.stripe.accounts.retrieve(accountId);
    } catch (error) {
      throw createStripeRequestError(error, "account_lookup");
    }

    const connectedCountryCode = typeof account?.country === "string"
      ? account.country.toUpperCase()
      : null;
    const countryWarning = connectedCountryCode
      && !SELF_SERVE_CROSS_BORDER_PAYOUT_COUNTRY_CODES.has(connectedCountryCode)
      ? "Your existing Stripe account is outside the current self-serve payout regions. You can still view its existing account details, balance and payouts; new account creation is unavailable for this country."
      : null;

    onboardingComplete = account.details_submitted;
    chargesEnabled = account.charges_enabled;
    payoutsEnabled = account.payouts_enabled;
    bankDetailsProvided = (account.external_accounts?.data?.length || 0) > 0;

    const links = includeLinks
      ? await this.createStripeAccountLinks(accountId, onboardingComplete)
      : { loginLinkUrl: null, onboardingUrl: null };

    return {
      accountId,
      ...links,
      bankDetailsProvided,
      onboardingComplete,
      chargesEnabled,
      payoutsEnabled,
      countryWarning,
      stripeCountryCode: connectedCountryCode,
    };
  }
}
