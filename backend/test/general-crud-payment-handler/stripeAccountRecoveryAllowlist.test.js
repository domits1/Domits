import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import StripeAccountService from "../../functions/general-crud-payment-handler/business/service/stripeAccountService.js";

const USER_ID = "cognito-host-1";
const PREVIOUS_ACCOUNT_ID = "acct_legacy";
const INVALID_ACCOUNT = Object.assign(new Error("The account is invalid for this platform"), {
  type: "StripePermissionError",
  code: "account_invalid",
  statusCode: 403,
  requestId: "req_invalid",
});

let originalEnvironment;
let consoleError;
let consoleWarn;

const buildService = () => {
  const service = new StripeAccountService();
  const stripe = {
    accounts: {
      retrieve: jest.fn(async () => {
        throw INVALID_ACCOUNT;
      }),
      create: jest.fn(async () => ({ id: "acct_replacement" })),
    },
    accountLinks: {
      create: jest.fn(async () => ({ url: "https://stripe.example/onboarding" })),
    },
  };
  const repository = {
    getExistingStripeAccount: jest.fn(async () => ({ account_id: PREVIOUS_ACCOUNT_ID })),
    getCompanyCountry: jest.fn(async () => "Netherlands"),
    replaceStripeAccount: jest.fn(async () => true),
    insertStripeAccount: jest.fn(),
  };

  service.stripe = stripe;
  service.authManager = {
    authenticateUser: jest.fn(async () => ({ sub: USER_ID, email: "host@example.com" })),
  };
  service.stripeAccountRepository = repository;

  return { service, stripe, repository };
};

describe("Stripe legacy recovery host allowlist", () => {
  beforeEach(() => {
    originalEnvironment = {
      stripeSecretKey: process.env.STRIPE_SECRET_KEY,
      recoveryEnabled: process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED,
      recoveryUserIds: process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS,
    };
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
    consoleWarn.mockRestore();
    if (originalEnvironment.stripeSecretKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = originalEnvironment.stripeSecretKey;

    if (originalEnvironment.recoveryEnabled === undefined) delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    else process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED = originalEnvironment.recoveryEnabled;

    if (originalEnvironment.recoveryUserIds === undefined) delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS;
    else process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS = originalEnvironment.recoveryUserIds;

  });

  it("creates and stores a fresh Express account for a specifically allowlisted Cognito user", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS = "another-host,  cognito-host-1  ";

    const { service, stripe, repository } = buildService();
    jest.spyOn(console, "warn").mockImplementation(() => {});

    const result = await service.createStripeAccount({ headers: { Authorization: "access-token" } });

    expect(result).toMatchObject({
      statusCode: 202,
      details: {
        accountId: "acct_replacement",
        onboardingUrl: "https://stripe.example/onboarding",
      },
    });
    expect(stripe.accounts.create).toHaveBeenCalledTimes(1);
    expect(repository.replaceStripeAccount).toHaveBeenCalledWith(
      USER_ID,
      PREVIOUS_ACCOUNT_ID,
      "acct_replacement",
      expect.any(Number),
      expect.objectContaining({
        stripeRequestId: "req_invalid",
        createdAt: expect.any(Number),
      })
    );
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });

  it("keeps recovery disabled for a user who is not in the host allowlist", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    delete process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_ENABLED;
    process.env.STRIPE_LEGACY_ACCOUNT_RECOVERY_USER_IDS = "another-host";

    const { service, stripe, repository } = buildService();

    await expect(
      service.createStripeAccount({ headers: { Authorization: "access-token" } })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "STRIPE_ACCOUNT_RECOVERY_DISABLED",
    });

    expect(stripe.accounts.create).not.toHaveBeenCalled();
    expect(repository.replaceStripeAccount).not.toHaveBeenCalled();
    expect(repository.insertStripeAccount).not.toHaveBeenCalled();
  });
});
