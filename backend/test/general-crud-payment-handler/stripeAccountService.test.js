import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import StripeAccountService from "../../functions/general-crud-payment-handler/business/service/stripeAccountService.js";

const ACCOUNT_ID = "acct_existing";
const COGNITO_USER_ID = "cognito-host-1";
const EVENT = { headers: { Authorization: "access-token" } };

const buildService = ({
  existingAccount = null,
  account = {
    country: "NL",
    details_submitted: false,
    charges_enabled: false,
    payouts_enabled: false,
    external_accounts: { data: [] },
  },
  retrieveError = null,
  loginLinkError = null,
  onboardingLinkError = null,
  companyCountry = "Netherlands",
} = {}) => {
  const service = new StripeAccountService();
  const stripe = {
    accounts: {
      retrieve: jest.fn(async () => {
        if (retrieveError) throw retrieveError;
        return account;
      }),
      create: jest.fn(async () => ({ id: "acct_new" })),
      createLoginLink: jest.fn(async () => {
        if (loginLinkError) throw loginLinkError;
        return { url: "https://stripe.example/login" };
      }),
    },
    accountLinks: {
      create: jest.fn(async () => {
        if (onboardingLinkError) throw onboardingLinkError;
        return { url: "https://stripe.example/onboarding" };
      }),
    },
  };
  const repository = {
    getExistingStripeAccount: jest.fn(async () => existingAccount),
    getCompanyCountry: jest.fn(async () => companyCountry),
    insertStripeAccount: jest.fn(async () => {}),
    replaceStripeAccount: jest.fn(async () => true),
  };

  service.stripe = stripe;
  service.authManager = {
    authenticateUser: jest.fn(async () => ({
      email: "host@example.com",
      sub: COGNITO_USER_ID,
    })),
  };
  service.stripeAccountRepository = repository;

  return { service, stripe, repository };
};

const createLegacyAccountInvalidError = (requestId) => Object.assign(
  new Error("The account is invalid for this platform"),
  {
    type: "StripePermissionError",
    code: "account_invalid",
    statusCode: 403,
    ...(requestId ? { requestId } : {}),
  }
);

describe("StripeAccountService.createStripeAccount", () => {
  let consoleError;
  let consoleWarn;
  let previousRecoveryFlag;
  let previousRecoveryUserIds;
  let previousCountryMismatchUserIds;

  beforeEach(() => {
    previousRecoveryFlag = process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    previousRecoveryUserIds = process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS;
    previousCountryMismatchUserIds = process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS;
    delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS;
    delete process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS;
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
    consoleWarn.mockRestore();
    if (previousRecoveryFlag === undefined) {
      delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    } else {
      process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED = previousRecoveryFlag;
    }
    if (previousRecoveryUserIds === undefined) {
      delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS;
    } else {
      process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS = previousRecoveryUserIds;
    }
    if (previousCountryMismatchUserIds === undefined) {
      delete process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS;
    } else {
      process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = previousCountryMismatchUserIds;
    }
  });

  const enableLegacyRecovery = () => {
    process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED = "true";
  };

  it("returns existing account details with a warning when its country is outside the self-serve payout regions", async () => {
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: {
        country: "TH",
        details_submitted: true,
        charges_enabled: true,
        payouts_enabled: true,
        external_accounts: { data: [{ id: "ba_existing" }] },
      },
      companyCountry: "Thailand",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({
      statusCode: 200,
      details: {
        accountId: ACCOUNT_ID,
        loginLinkUrl: "https://stripe.example/login",
        onboardingComplete: true,
        chargesEnabled: true,
        payoutsEnabled: true,
        bankDetailsProvided: true,
        countryWarning: "Your existing Stripe account is outside the current self-serve payout regions. You can still view its existing account details, balance and payouts; new account creation is unavailable for this country.",
      },
    });
    expect(stripe.accounts.retrieve).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(stripe.accounts.createLoginLink).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.getCompanyCountry).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });

  it("does not recover when account_invalid comes from onboarding-link creation", async () => {
    const invalidLink = Object.assign(new Error("Account is invalid for this platform"), {
      type: "StripePermissionError",
      code: "account_invalid",
      statusCode: 403,
      requestId: "req_link_invalid",
    });
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      onboardingLinkError: invalidLink,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      code: "STRIPE_ONBOARDING_LINK_FAILED",
      operation: "onboarding_link",
    });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("keeps an invalid legacy account unchanged while automatic recovery is disabled by default", async () => {
    const invalidAccount = createLegacyAccountInvalidError("req_invalid");
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STRIPE_ACCOUNT_RECOVERY_DISABLED",
    });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });

  it("reuses an existing account and creates a fresh onboarding link instead of returning 409", async () => {
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result.statusCode).toBe(200);
    expect(result.details).toMatchObject({
      accountId: ACCOUNT_ID,
      onboardingUrl: "https://stripe.example/onboarding",
      onboardingComplete: false,
    });
    expect(stripe.accounts.retrieve).toHaveBeenCalledWith(ACCOUNT_ID);
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.getCompanyCountry).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });

  it("reuses an allowlisted existing account when its country already matches the company country", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry: "Netherlands",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({ statusCode: 200, details: { accountId: ACCOUNT_ID } });
    expect(repository.getCompanyCountry).toHaveBeenCalledWith(COGNITO_USER_ID);
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("replaces a country-mismatched account for an allowlisted host", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: {
        country: "NL",
        details_submitted: false,
        charges_enabled: false,
        payouts_enabled: false,
        external_accounts: { data: [] },
      },
      companyCountry: "Germany",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({
      statusCode: 202,
      message: "Stripe account country corrected. Redirecting to onboarding.",
      details: {
        accountId: "acct_new",
        onboardingUrl: "https://stripe.example/onboarding",
      },
    });
    expect(stripe.accounts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "express",
        country: "DE",
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
      }),
      { idempotencyKey: expect.stringMatching(/^stripe-country-recovery-/) }
    );
    expect(stripe.accounts.create.mock.calls[0][0]).not.toHaveProperty("email");
    expect(repository.replaceStripeAccount).toHaveBeenCalledWith(
      COGNITO_USER_ID,
      ACCOUNT_ID,
      "acct_new",
      expect.any(Number),
      expect.objectContaining({
        stripeRequestId: null,
        reason: "country_mismatch",
        previousCountry: "NL",
        newCountry: "DE",
        createdAt: expect.any(Number),
      })
    );
    expect(stripe.accountLinks.create).toHaveBeenCalledWith({
      account: "acct_new",
      refresh_url: undefined,
      return_url: undefined,
      type: "account_onboarding",
    });
    expect(stripe.accounts.createLoginLink).not.toHaveBeenCalled();
  });

  it("replaces an allowlisted existing account when Stripe returns no country", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: {
        country: null,
        details_submitted: false,
        charges_enabled: false,
        payouts_enabled: false,
        external_accounts: { data: [] },
      },
      companyCountry: "Netherlands",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({
      statusCode: 202,
      details: {
        accountId: "acct_new",
        onboardingUrl: "https://stripe.example/onboarding",
      },
    });
    expect(stripe.accounts.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "express", country: "NL" }),
      { idempotencyKey: expect.stringMatching(/^stripe-country-recovery-/) }
    );
    expect(repository.replaceStripeAccount).toHaveBeenCalledWith(
      COGNITO_USER_ID,
      ACCOUNT_ID,
      "acct_new",
      expect.any(Number),
      expect.objectContaining({
        reason: "country_mismatch",
        previousCountry: null,
        newCountry: "NL",
      })
    );
  });

  it("does not use the account-invalid allowlist for country-mismatch replacement", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry: "Germany",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({ statusCode: 200, details: { accountId: ACCOUNT_ID } });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.getCompanyCountry).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("does not use the global legacy recovery flag for country-mismatch replacement", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED = "true";
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry: "Germany",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({ statusCode: 200, details: { accountId: ACCOUNT_ID } });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.getCompanyCountry).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("keeps the existing-account flow unchanged for a host who is not allowlisted", async () => {
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry: "Germany",
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result).toMatchObject({ statusCode: 200, details: { accountId: ACCOUNT_ID } });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(stripe.accountLinks.create).toHaveBeenCalledWith({
      account: ACCOUNT_ID,
      refresh_url: undefined,
      return_url: undefined,
      type: "account_onboarding",
    });
    expect(repository.getCompanyCountry).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("does not replace an existing account for a country outside supported payout regions", async () => {
    process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry: "Thailand",
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 400,
      code: "STRIPE_COUNTRY_NOT_SUPPORTED",
    });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it.each([
    { companyCountry: "", code: "STRIPE_COMPANY_COUNTRY_REQUIRED" },
    { companyCountry: "Narnia", code: "STRIPE_COMPANY_COUNTRY_INVALID" },
  ])("requires a valid company country before reusing or replacing an existing account", async ({ companyCountry, code }) => {
    process.env.STRIPE_LEGACY_ACCOUNT_COUNTRY_MISMATCH_USER_IDS = COGNITO_USER_ID;
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: { country: "NL" },
      companyCountry,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({ statusCode: 400, code });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(stripe.accountLinks.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
  });

  it("does not require the current Cognito email when reusing an existing account", async () => {
    const { service, stripe } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
    });
    service.authManager.authenticateUser.mockResolvedValue({
      sub: COGNITO_USER_ID,
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result.statusCode).toBe(200);
    expect(stripe.accounts.create).not.toHaveBeenCalled();
  });

  it("falls back to a fresh onboarding link when an existing account cannot create a login link", async () => {
    const { service, stripe } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      account: {
        country: "NL",
        details_submitted: true,
        charges_enabled: false,
        payouts_enabled: false,
        external_accounts: { data: [] },
      },
      loginLinkError: new Error("Account onboarding is not complete"),
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result.statusCode).toBe(200);
    expect(result.details.loginLinkUrl).toBeNull();
    expect(result.details.onboardingUrl).toBe("https://stripe.example/onboarding");
    expect(stripe.accounts.create).not.toHaveBeenCalled();
  });

  it("keeps resource_missing as a support error instead of replacing the saved account", async () => {
    const missingAccount = Object.assign(new Error("No such account"), {
      type: "StripeInvalidRequestError",
      code: "resource_missing",
      statusCode: 404,
      requestId: "req_missing",
    });
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: missingAccount,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STRIPE_ACCOUNT_NOT_FOUND",
    });
    expect(error.message).toContain("contact Domits support");
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      "Stripe connected account request failed.",
      expect.objectContaining({
        operation: "account_lookup",
        errorCode: "resource_missing",
        requestId: "req_missing",
      })
    );
  });

  it("replaces a legacy saved account when Stripe rejects it as invalid for the current platform", async () => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError("req_invalid");
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
      companyCountry: "Netherlands",
    });
    service.authManager.authenticateUser.mockResolvedValue({
      sub: COGNITO_USER_ID,
    });

    const result = await service.createStripeAccount(EVENT);

    expect(result.statusCode).toBe(202);
    expect(stripe.accounts.create.mock.calls[0][0]).not.toHaveProperty("email");
    expect(stripe.accounts.create.mock.calls[0][0].country).toBe("NL");
    expect(result.details).toMatchObject({
      accountId: "acct_new",
      onboardingUrl: "https://stripe.example/onboarding",
    });
    expect(stripe.accounts.create).toHaveBeenCalledTimes(1);
    expect(repository.replaceStripeAccount).toHaveBeenCalledWith(
      COGNITO_USER_ID,
      ACCOUNT_ID,
      "acct_new",
      expect.any(Number),
      expect.objectContaining({
        stripeRequestId: "req_invalid",
        createdAt: expect.any(Number),
      })
    );
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
    expect(consoleWarn.mock.invocationCallOrder[0]).toBeLessThan(
      repository.replaceStripeAccount.mock.invocationCallOrder[0]
    );
    expect(consoleWarn).toHaveBeenCalledWith(
      "Created replacement Stripe account for legacy recovery before updating the saved mapping.",
      expect.objectContaining({
        cognitoUserId: COGNITO_USER_ID,
        previousAccountId: ACCOUNT_ID,
        newAccountId: "acct_new",
        errorType: "StripePermissionError",
        errorCode: "account_invalid",
        statusCode: 403,
        requestId: "req_invalid",
      })
    );
  });

  it.each([
    {
      description: "missing",
      companyCountry: "",
      code: "STRIPE_COMPANY_COUNTRY_REQUIRED",
    },
    {
      description: "outside the supported payout regions",
      companyCountry: "Thailand",
      code: "STRIPE_COUNTRY_NOT_SUPPORTED",
    },
  ])("does not replace a legacy account when the company country is $description", async ({ companyCountry, code }) => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError();
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
      companyCountry,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({ statusCode: 400, code });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });

  it("uses the same Stripe idempotency key when recovery is retried after a database failure", async () => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError();
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
    });
    repository.replaceStripeAccount
      .mockRejectedValueOnce(new Error("Database temporarily unavailable"))
      .mockResolvedValueOnce(true);

    await expect(service.createStripeAccount(EVENT)).rejects.toThrow("Database temporarily unavailable");
    const firstOptions = stripe.accounts.create.mock.calls[0][1];

    const result = await service.createStripeAccount(EVENT);
    const secondOptions = stripe.accounts.create.mock.calls[1][1];

    expect(result.statusCode).toBe(202);
    expect(firstOptions).toEqual({ idempotencyKey: expect.any(String) });
    expect(secondOptions).toEqual(firstOptions);
    expect(stripe.accounts.create.mock.calls[0][0]).toEqual(stripe.accounts.create.mock.calls[1][0]);
    expect(stripe.accounts.create.mock.calls[0][0]).not.toHaveProperty("email");
    expect(repository.replaceStripeAccount).toHaveBeenNthCalledWith(
      2,
      COGNITO_USER_ID,
      ACCOUNT_ID,
      "acct_new",
      expect.any(Number),
      expect.objectContaining({
        stripeRequestId: null,
        createdAt: expect.any(Number),
      })
    );
  });

  it("allows concurrent recovery requests to converge on the same Stripe account", async () => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError();
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
    });
    let currentAccountId = ACCOUNT_ID;
    repository.replaceStripeAccount.mockImplementation(async (_userId, previousId, newId) => {
      if (currentAccountId === previousId) {
        currentAccountId = newId;
        return true;
      }
      return currentAccountId === newId;
    });

    const results = await Promise.all([
      service.createStripeAccount(EVENT),
      service.createStripeAccount(EVENT),
    ]);

    expect(results.map(({ statusCode }) => statusCode)).toEqual([202, 202]);
    expect(currentAccountId).toBe("acct_new");
    expect(stripe.accounts.create).toHaveBeenCalledTimes(2);
    expect(stripe.accounts.create.mock.calls[0][1]).toEqual(stripe.accounts.create.mock.calls[1][1]);
    expect(repository.replaceStripeAccount).toHaveBeenCalledTimes(2);
  });

  it("returns a retryable response when Stripe reports another request is using the recovery key", async () => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError();
    const { service, stripe } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
    });
    stripe.accounts.create
      .mockRejectedValueOnce(Object.assign(new Error("Request is already executing"), { statusCode: 409 }))
      .mockResolvedValueOnce({ id: "acct_new" });

    const firstError = await service.createStripeAccount(EVENT).catch((error) => error);
    const secondResult = await service.createStripeAccount(EVENT);

    expect(firstError).toMatchObject({
      statusCode: 409,
      code: "STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS",
    });
    expect(secondResult.statusCode).toBe(202);
    expect(stripe.accounts.create.mock.calls[0][1]).toEqual(stripe.accounts.create.mock.calls[1][1]);
  });

  it("does not overwrite a mapping changed by another recovery operation", async () => {
    enableLegacyRecovery();
    const invalidAccount = createLegacyAccountInvalidError();
    const { service, stripe, repository } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: invalidAccount,
    });
    repository.replaceStripeAccount.mockResolvedValue(false);

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 409,
      code: "STRIPE_ACCOUNT_MAPPING_CONFLICT",
    });
    expect(stripe.accountLinks.create).not.toHaveBeenCalled();
  });

  it("preserves Stripe service failures as temporary lookup errors instead of 404", async () => {
    const stripeUnavailable = Object.assign(new Error("Stripe unavailable"), {
      type: "StripeConnectionError",
      statusCode: 503,
      requestId: "req_unavailable",
    });
    const { service } = buildService({
      existingAccount: { account_id: ACCOUNT_ID },
      retrieveError: stripeUnavailable,
    });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 503,
      code: "STRIPE_ACCOUNT_LOOKUP_FAILED",
    });
  });

  it("returns a typed link failure after storing a newly created account", async () => {
    const stripeFailure = Object.assign(new Error("Stripe link failed"), {
      type: "StripeAPIError",
      statusCode: 400,
      requestId: "req_link",
    });
    const { service, repository } = buildService({ onboardingLinkError: stripeFailure });

    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({
      statusCode: 502,
      code: "STRIPE_ONBOARDING_LINK_FAILED",
    });
    expect(repository.insertStripeAccount).toHaveBeenCalledTimes(1);
  });

  it.each(["Germany", "germany"])("uses the host's company country (%s) when creating an Express account", async (companyCountry) => {
    const { service, stripe } = buildService({ companyCountry });

    await service.createStripeAccount(EVENT);

    expect(stripe.accounts.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: "express", country: "DE" })
    );
  });

  it.each([
    {
      description: "missing",
      companyCountry: "",
      code: "STRIPE_COMPANY_COUNTRY_REQUIRED",
    },
    {
      description: "unrecognized",
      companyCountry: "Narnia",
      code: "STRIPE_COMPANY_COUNTRY_INVALID",
    },
    {
      description: "unsupported lowercase ISO",
      companyCountry: "th",
      code: "STRIPE_COUNTRY_NOT_SUPPORTED",
    },
  ])("blocks new account creation for a $description country", async ({ companyCountry, code }) => {
    const { service, stripe, repository } = buildService({ companyCountry });
    const error = await service.createStripeAccount(EVENT).catch((failure) => failure);

    expect(error).toMatchObject({ statusCode: 400, code });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
    if (code === "STRIPE_COUNTRY_NOT_SUPPORTED") {
      expect(error.message).toContain("payouts are not currently available");
    }
  });

  it("creates and stores a new account only when no saved account exists", async () => {
    const { service, stripe, repository } = buildService();

    const result = await service.createStripeAccount(EVENT);

    expect(result.statusCode).toBe(202);
    expect(result.details).toMatchObject({
      accountId: "acct_new",
      onboardingUrl: "https://stripe.example/onboarding",
    });
    expect(stripe.accounts.create).toHaveBeenCalledWith({
      type: "express",
      country: "NL",
      email: "host@example.com",
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
    });
    expect(repository.insertStripeAccount).toHaveBeenCalledWith(
      expect.any(String),
      "acct_new",
      COGNITO_USER_ID,
      expect.any(Number),
      expect.any(Number)
    );
  });
});
