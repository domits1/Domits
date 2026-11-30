import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Auth } from "aws-amplify";
import Pages from "./Pages2";
import { getChannexAdminAccess } from "./hostintegrations/channexApi";
import { checkPropertyReviewAccess } from "./propertyreview/propertyReviewAccess";
import useEffectiveHostId from "../../hooks/useEffectiveHostId";

jest.mock("../../hooks/useEffectiveHostId", () => jest.fn());

beforeEach(() => {
  useEffectiveHostId.mockReturnValue({ isPurelyPOM: false });
});

jest.mock("aws-amplify", () => ({
  Auth: {
    currentAuthenticatedUser: jest.fn(),
  },
}));

jest.mock("./hostintegrations/channexApi", () => ({
  getChannexAdminAccess: jest.fn(),
}));

jest.mock("./propertyreview/propertyReviewAccess", () => ({
  PROPERTY_REVIEW_ADMIN_ROUTE: "admin/property-review",
  PROPERTY_REVIEW_ACCESS: { ALLOWED: "allowed", DENIED: "denied", UNAVAILABLE: "unavailable" },
  checkPropertyReviewAccess: jest.fn(),
}));

const renderPages = () =>
  render(
    <MemoryRouter>
      <Pages />
    </MemoryRouter>
  );

test("keeps Reviews as a single sidebar link without review sub-tabs", async () => {
  getChannexAdminAccess.mockResolvedValue({ allowed: false });
  checkPropertyReviewAccess.mockResolvedValue("denied");
  render(<MemoryRouter initialEntries={["/hostdashboard/reviews?reviewView=host"]}><Pages /></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "Reviews", exact: true })).toHaveAttribute("href", "/hostdashboard/reviews");
  expect(screen.queryByRole("link", { name: "Host Reviews" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Property Reviews" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Host Dashboard" })).toBeInTheDocument();
});

describe("Pages2 missed revenue navigation", () => {
  test("does not show a missed revenue nav link while the tab is hidden", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: false });
    checkPropertyReviewAccess.mockResolvedValue("denied");
    Auth.currentAuthenticatedUser.mockResolvedValue({ attributes: { sub: "any-user" } });

    renderPages();

    await screen.findByText("Dashboard");
    expect(screen.queryByRole("link", { name: /missed revenue/i })).toBeNull();
  });
});

describe("Pages2 owners navigation", () => {
  beforeEach(() => {
    getChannexAdminAccess.mockResolvedValue({ allowed: false });
    checkPropertyReviewAccess.mockResolvedValue("denied");
    Auth.currentAuthenticatedUser.mockResolvedValue({ attributes: { sub: "any-user" } });
  });

  test("shows the Owner Management link to a host", async () => {
    useEffectiveHostId.mockReturnValue({ isPurelyPOM: false });

    renderPages();

    const ownersLink = await screen.findByRole("link", { name: "Owner Management" });
    expect(ownersLink.getAttribute("href")).toBe("/hostdashboard/owners");
  });

  test("hides the Owner Management link from a team member who acts for another host", async () => {
    useEffectiveHostId.mockReturnValue({ isPurelyPOM: true });

    renderPages();

    await screen.findByText("Listings");
    expect(screen.queryByRole("link", { name: "Owner Management" })).toBeNull();
  });
});

describe("Pages2 menu order", () => {
  const visibleLabels = () => screen.getAllByRole("link").map((link) => link.textContent);

  beforeEach(() => {
    useEffectiveHostId.mockReturnValue({ isPurelyPOM: false });
    checkPropertyReviewAccess.mockResolvedValue("denied");
    Auth.currentAuthenticatedUser.mockResolvedValue({ attributes: { sub: "any-user" } });
  });

  test("keeps Reviews before Owners without a separate notifications tab and Marketplace before Settings", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: false });

    renderPages();

    await waitFor(() => expect(getChannexAdminAccess).toHaveBeenCalled());
    await screen.findByRole("link", { name: "Owner Management" });
    const labels = visibleLabels();
    expect(labels.indexOf("Owner Management")).toBe(labels.indexOf("Reviews") + 1);
    expect(screen.queryByRole("link", { name: /review notifications/i })).not.toBeInTheDocument();
    expect(labels.indexOf("Settings")).toBe(labels.indexOf("Marketplace") + 1);
  });

  test("keeps Marketplace directly before Settings when Channex diagnostics is visible", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: true });

    renderPages();

    await screen.findByRole("link", { name: "Channex diagnostics" });
    const labels = visibleLabels();
    expect(labels.indexOf("Settings")).toBe(labels.indexOf("Marketplace") + 1);
  });
});

describe("Pages2 Channex diagnostics navigation", () => {
  beforeEach(() => {
    delete process.env.REACT_APP_CHANNEX_CERTIFICATION_USER_IDS;
    jest.clearAllMocks();
    checkPropertyReviewAccess.mockResolvedValue("denied");
    Auth.currentAuthenticatedUser.mockResolvedValue({
      attributes: { sub: "allowed-user" },
    });
  });

  test("shows Channex diagnostics nav item when backend admin-access allows the user", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: true });

    renderPages();

    expect(await screen.findByText("Channex diagnostics")).toBeTruthy();
    expect(screen.queryByText(/certification/i)).toBeNull();
    expect(getChannexAdminAccess).toHaveBeenCalledWith({ userId: "allowed-user" });
  });

  test("hides Channex diagnostics nav item when backend admin-access denies the user", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: false });

    renderPages();

    await waitFor(() => expect(getChannexAdminAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Channex diagnostics")).toBeNull();
  });

  test("hides Channex diagnostics nav item when backend admin-access errors", async () => {
    getChannexAdminAccess.mockRejectedValue(new Error("access check failed"));

    renderPages();

    await waitFor(() => expect(getChannexAdminAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Channex diagnostics")).toBeNull();
  });
});

describe("Pages2 Distribution navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    checkPropertyReviewAccess.mockResolvedValue("allowed");
    Auth.currentAuthenticatedUser.mockResolvedValue({
      attributes: { sub: "any-user" },
    });
  });

  test.each([
    [true, true],
    [false, false],
  ])("with Channex access %s the Distribution nav item is shown: %s", async (channexAllowed, isShown) => {
    getChannexAdminAccess.mockResolvedValue({ allowed: channexAllowed });

    renderPages();

    await screen.findByText("Property review");
    expect(screen.queryByText("Distribution") !== null).toBe(isShown);
  });
});

describe("Pages2 property review navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getChannexAdminAccess.mockResolvedValue({ allowed: false });
    Auth.currentAuthenticatedUser.mockResolvedValue({
      attributes: { sub: "admin-user" },
    });
  });

  test("shows the Property review nav item when the review access check allows the user", async () => {
    checkPropertyReviewAccess.mockResolvedValue("allowed");

    renderPages();

    const link = await screen.findByRole("link", { name: /property review/i });
    expect(link.getAttribute("href")).toBe("/hostdashboard/admin/property-review");
  });

  test("shows the Review approval nav item to internal admins", async () => {
    checkPropertyReviewAccess.mockResolvedValue("allowed");

    renderPages();

    const link = await screen.findByRole("link", { name: /review approval/i });
    expect(link.getAttribute("href")).toBe("/hostdashboard/admin/review-approval");
  });

  test("hides the Review approval nav item when the internal admin check denies the user", async () => {
    checkPropertyReviewAccess.mockResolvedValue("denied");

    renderPages();

    await waitFor(() => expect(checkPropertyReviewAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Review approval")).toBeNull();
  });

  test("hides the Property review nav item when the review access check denies the user", async () => {
    checkPropertyReviewAccess.mockResolvedValue("denied");

    renderPages();

    await waitFor(() => expect(checkPropertyReviewAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Property review")).toBeNull();
  });

  test("hides the Property review nav item when the review access check errors", async () => {
    checkPropertyReviewAccess.mockRejectedValue(new Error("access check failed"));

    renderPages();

    await waitFor(() => expect(checkPropertyReviewAccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Property review")).toBeNull();
  });

  test("shows the Channex items without waiting for a review access check that never settles", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: true });
    checkPropertyReviewAccess.mockReturnValue(new Promise(() => {}));

    renderPages();

    expect(await screen.findByText("Channex diagnostics")).toBeTruthy();
    expect(screen.getByText("Distribution")).toBeTruthy();
    expect(screen.queryByText("Property review")).toBeNull();
  });

  test("shows the Property review item without waiting for a Channex access check that never settles", async () => {
    getChannexAdminAccess.mockReturnValue(new Promise(() => {}));
    checkPropertyReviewAccess.mockResolvedValue("allowed");

    renderPages();

    expect(await screen.findByText("Property review")).toBeTruthy();
    expect(screen.queryByText("Channex diagnostics")).toBeNull();
  });

  test("keeps the Channex item visible when the review access check fails", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: true });
    checkPropertyReviewAccess.mockRejectedValue(new Error("access check failed"));

    renderPages();

    expect(await screen.findByText("Channex diagnostics")).toBeTruthy();
    expect(screen.queryByText("Property review")).toBeNull();
  });

  test("keeps the Property review item visible when the Channex access check fails", async () => {
    getChannexAdminAccess.mockRejectedValue(new Error("access check failed"));
    checkPropertyReviewAccess.mockResolvedValue("allowed");

    renderPages();

    expect(await screen.findByText("Property review")).toBeTruthy();
    expect(screen.queryByText("Channex diagnostics")).toBeNull();
  });

  test("shows both admin items when both checks allow the user", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: true });
    checkPropertyReviewAccess.mockResolvedValue("allowed");

    renderPages();

    expect(await screen.findByText("Channex diagnostics")).toBeTruthy();
    expect(await screen.findByText("Property review")).toBeTruthy();
  });
});

describe("Pages2 links inside the /hostdashboard/* route", () => {
  test("point at the dashboard sections, not below the current page", async () => {
    getChannexAdminAccess.mockResolvedValue({ allowed: false });
    checkPropertyReviewAccess.mockResolvedValue("denied");
    Auth.currentAuthenticatedUser.mockResolvedValue({ attributes: { sub: "any-user" } });

    render(
      <MemoryRouter initialEntries={["/hostdashboard/reservations"]}>
        <Routes>
          <Route path="/hostdashboard/*" element={<Pages />} />
        </Routes>
      </MemoryRouter>
    );

    expect((await screen.findByRole("link", { name: /Messages/ })).getAttribute("href")).toBe("/hostdashboard/messages");
    expect(screen.getByRole("link", { name: /^Dashboard/ }).getAttribute("href")).toBe("/hostdashboard");
    expect(screen.getByRole("link", { name: /Reservations/ }).getAttribute("href")).toBe("/hostdashboard/reservations");
    expect(screen.getByRole("link", { name: /List your property/ }).getAttribute("href")).toBe("/hostonboarding");
  });
});
