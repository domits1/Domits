import { describe, expect, it, jest } from "@jest/globals";
import StripeAccountController from "../../functions/general-crud-payment-handler/controller/stripeAccountController.js";

const countryErrorCase = (name, code, message) => ({
  name,
  code,
  expectedCode: code,
  statusCode: 400,
  message,
});

const ERROR_CASES = [
  {
    name: "public Stripe account not found",
    code: "STRIPE_ACCOUNT_NOT_FOUND",
    expectedCode: "STRIPE_ACCOUNT_NOT_FOUND",
    statusCode: 409,
    message: "Stripe account not found.",
  },
  {
    name: "public Stripe lookup failure",
    code: "STRIPE_ACCOUNT_LOOKUP_FAILED",
    expectedCode: "STRIPE_ACCOUNT_LOOKUP_FAILED",
    statusCode: 503,
    message: "Stripe account lookup failed.",
  },
  {
    name: "public Stripe recovery disabled",
    code: "STRIPE_ACCOUNT_RECOVERY_DISABLED",
    expectedCode: "STRIPE_ACCOUNT_RECOVERY_DISABLED",
    statusCode: 409,
    message: "Your saved Stripe connection needs manual review. Contact Domits support; automatic recovery is disabled.",
  },
  {
    name: "public Stripe country mismatch",
    code: "STRIPE_ACCOUNT_COUNTRY_MISMATCH",
    expectedCode: "STRIPE_ACCOUNT_COUNTRY_MISMATCH",
    statusCode: 409,
    message: "Your saved Stripe account was created in a different country. Contact Domits support so we can safely replace it.",
  },
  {
    name: "public Stripe recovery in progress",
    code: "STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS",
    expectedCode: "STRIPE_ACCOUNT_RECOVERY_IN_PROGRESS",
    statusCode: 409,
    message: "A Stripe account recovery is already in progress. Please retry Connect Stripe in a moment.",
  },
  {
    name: "public Stripe account mapping conflict",
    code: "STRIPE_ACCOUNT_MAPPING_CONFLICT",
    expectedCode: "STRIPE_ACCOUNT_MAPPING_CONFLICT",
    statusCode: 409,
    message: "The saved Stripe connection changed while it was being updated.",
  },
  {
    name: "public Stripe onboarding link failure",
    code: "STRIPE_ONBOARDING_LINK_FAILED",
    expectedCode: "STRIPE_ONBOARDING_LINK_FAILED",
    statusCode: 502,
    message: "Stripe onboarding link failed.",
  },
  countryErrorCase(
    "company country required",
    "STRIPE_COMPANY_COUNTRY_REQUIRED",
    "Add your country in Company settings before connecting Stripe."
  ),
  countryErrorCase(
    "company country invalid",
    "STRIPE_COMPANY_COUNTRY_INVALID",
    "Choose a recognized country from the list in Company settings before connecting Stripe."
  ),
  countryErrorCase(
    "country not supported for cross-border payouts",
    "STRIPE_COUNTRY_NOT_SUPPORTED",
    "Stripe payouts are not currently available in your country. Please contact Domits support for assistance."
  ),
  {
    name: "database error",
    code: "23505",
    expectedCode: null,
    statusCode: 500,
    message: "Database request failed.",
  },
  {
    name: "internal error",
    code: "INTERNAL_ERROR",
    expectedCode: null,
    statusCode: 500,
    message: "Internal request failed.",
  },
];

const CONTROLLER_METHODS = [
  ["create", "createStripeAccount"],
  ["read", "getStatusOfStripeAccount"],
];

const TEST_CASES = CONTROLLER_METHODS.flatMap(([controllerMethod, serviceMethod]) =>
  ERROR_CASES.map((errorCase) => [controllerMethod, serviceMethod, errorCase])
);

const buildController = (serviceMethod, error) => {
  const controller = Object.create(StripeAccountController.prototype);
  controller.stripeAccountService = {
    [serviceMethod]: jest.fn().mockRejectedValue(error),
  };
  return controller;
};

describe("StripeAccountController error responses", () => {
  it.each(TEST_CASES)("%s handles %s", async (controllerMethod, serviceMethod, errorCase) => {
    const error = Object.assign(new Error(errorCase.message), {
      code: errorCase.code,
      statusCode: errorCase.statusCode,
    });
    const controller = buildController(serviceMethod, error);

    const result = await controller[controllerMethod]({});

    const expectedResponse = { message: error.message };
    if (errorCase.expectedCode) {
      expectedResponse.code = errorCase.expectedCode;
    }
    expect(result).toMatchObject({
      statusCode: errorCase.statusCode,
      response: expectedResponse,
    });
    expect(result.response).toEqual(expectedResponse);
  });
});
