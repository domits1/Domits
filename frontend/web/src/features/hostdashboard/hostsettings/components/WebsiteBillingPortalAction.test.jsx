import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import WebsiteBillingPortalAction from "./WebsiteBillingPortalAction";
import DirectBookingWebsitePlanSection from "./DirectBookingWebsitePlanSection";
import { fetchWithWebsiteSession } from "../../website/services/websiteSession";
import en from "../../../../content/en.json";

jest.mock("../../website/services/websiteSession", () => ({
  ...jest.requireActual("../../website/services/websiteSession"),
  fetchWithWebsiteSession: jest.fn(),
}));

jest.mock("../hooks/useSettingsTrans", () => ({
  __esModule: true,
  default: () => ({
    language: "en",
    t: { websitePlan: jest.requireActual("../../../../content/en.json").settings.ratePlans.websitePlan },
  }),
}));

const copy = en.settings.ratePlans.websitePlan;
const PORTAL_URL = "https://billing.stripe.example.test/session/bps_1";

const elitePlan = (overrides = {}) => ({
  plan: "elite",
  priceCents: 4300,
  elitePriceCents: 4300,
  checkoutEnabled: false,
  currency: "EUR",
  status: "ACTIVE",
  effectiveUntil: null,
  stripeCustomerId: "cus_1",
  stripeSubscriptionId: "sub_1",
  billingPortalAvailable: true,
  ...overrides,
});

const answer = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});

const patchBodies = () =>
  fetchWithWebsiteSession.mock.calls.filter(([, init]) => init.method === "PATCH").map(([, init]) => init.body);

const renderAction = (ratePlan, redirectToBillingPortal = jest.fn()) => {
  render(
    <WebsiteBillingPortalAction copy={copy} ratePlan={ratePlan} redirectToBillingPortal={redirectToBillingPortal} />
  );
  return redirectToBillingPortal;
};

describe("Manage billing on the website plan page", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("tells a host whose payment failed to update his card and opens his billing portal", async () => {
    fetchWithWebsiteSession.mockResolvedValue(answer(200, { action: "billing_portal", url: PORTAL_URL }));
    const redirect = renderAction(elitePlan({ status: "PAST_DUE" }));

    expect(screen.getByText(copy.paymentFailed)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: copy.manageBilling }));

    await waitFor(() => expect(redirect).toHaveBeenCalledWith(PORTAL_URL));
    expect(patchBodies()).toEqual(['{"action":"billing_portal"}']);
    expect(screen.getByRole("button", { name: copy.openingBilling })).toBeDisabled();
  });

  it("tells a host whose payment failed to contact support, not to use a hidden button, when billing can't be managed here", () => {
    renderAction(elitePlan({ status: "PAST_DUE", billingPortalAvailable: false }));

    expect(screen.getByText(copy.paymentFailedContactSupport)).toBeInTheDocument();
    expect(screen.queryByText(copy.paymentFailed)).toBeNull();
    expect(screen.queryByRole("button", { name: copy.manageBilling })).toBeNull();
  });

  it("offers Manage billing without the warning while the plan is paid", () => {
    renderAction(elitePlan());

    expect(screen.getByRole("button", { name: copy.manageBilling })).toBeInTheDocument();
    expect(screen.queryByText(copy.paymentFailed)).toBeNull();
  });

  it("shows nothing for a host without a billing account", () => {
    const { container } = render(
      <WebsiteBillingPortalAction
        copy={copy}
        ratePlan={elitePlan({ plan: "essentials", stripeCustomerId: null, billingPortalAvailable: false })}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [
      409,
      "There is no billing account for your website plan yet.",
      "There is no billing account for your website plan yet.",
    ],
    [
      503,
      "Billing management is not set up yet. Please try again later.",
      "Billing management is not set up yet. Please try again later.",
    ],
    [502, "We could not open billing management with Stripe. Please try again in a moment.", copy.billingPortalError],
    [
      500,
      "No configuration provided and your live mode default configuration has not been created.",
      copy.billingPortalError,
    ],
  ])("tells the host what to do after a %s answer and lets him try again", async (status, serverMessage, shown) => {
    fetchWithWebsiteSession.mockResolvedValue(answer(status, serverMessage));
    const redirect = renderAction(elitePlan({ status: "PAST_DUE" }));

    fireEvent.click(screen.getByRole("button", { name: copy.manageBilling }));

    expect(await screen.findByRole("alert")).toHaveTextContent(shown);
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: copy.manageBilling })).toBeEnabled();
  });

  it("asks once for a double click", async () => {
    fetchWithWebsiteSession.mockResolvedValue(answer(200, { action: "billing_portal", url: PORTAL_URL }));
    const redirect = renderAction(elitePlan({ status: "PAST_DUE" }));
    const button = screen.getByRole("button", { name: copy.manageBilling });

    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => expect(redirect).toHaveBeenCalledTimes(1));
    expect(patchBodies()).toHaveLength(1);
  });

  it("appears on the plan page for a plan whose payment failed", async () => {
    fetchWithWebsiteSession.mockResolvedValue(answer(200, elitePlan({ status: "PAST_DUE" })));

    render(<DirectBookingWebsitePlanSection />);

    expect(await screen.findByText(copy.paymentFailed)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.manageBilling })).toBeInTheDocument();
  });
});
