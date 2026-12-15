import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import { toWebsitePropertyCardSnapshot } from "../../../../../../../backend/functions/PropertyHandler/util/websitePropertySnapshotView";
import WebsitePublicSitePage from "../WebsitePublicSitePage";
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import { buildSitePropertyCards } from "../rendering/websiteSitePropertySearch";
import { SitePropertyUnavailableError } from "../services/websitePublicSiteService";

jest.mock("../rendering/booking/QuoteAvailabilitySection", () => ({
  __esModule: true,
  default: function QuoteAvailabilitySectionStub() {
    return <div data-testid="quote-availability" />;
  },
}));
jest.mock("../services/websitePublicSiteService", () => ({
  ...jest.requireActual("../services/websitePublicSiteService"),
  fetchPublicWebsiteRenderModel: jest.fn(),
  fetchPublicWebsiteSitePropertySnapshot: jest.fn(),
}));
jest.mock("../services/websitePropertyService", () => ({
  enrichWebsitePropertyDetails: async (propertySnapshot) => propertySnapshot,
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordPublicWebsiteAnalyticsEventSafely: async () => {},
}));

const { fetchPublicWebsiteRenderModel, fetchPublicWebsiteSitePropertySnapshot } = jest.requireMock(
  "../services/websitePublicSiteService"
);

const MAIN_ENTRY = { propertyId: renderPayload.site.propertyId, slug: "villa-a", isMainProperty: true };
const fullSnapshot = (slug, title) => ({
  ...renderPayload.propertySnapshot,
  property: { ...renderPayload.propertySnapshot.property, id: `property-${slug}`, title },
});
const entry = (slug, title, propertySnapshot) => ({
  propertyId: `property-${slug}`,
  slug,
  isMainProperty: false,
  propertySnapshot,
});
const asCard = (slug, title) => ({
  ...entry(slug, title, toWebsitePropertyCardSnapshot(fullSnapshot(slug, title))),
  isCard: true,
});
const payloadWith = (siteProperties) => ({
  ...renderPayload,
  domain: { ...renderPayload.domain, domain: "localhost" },
  siteProperties: [MAIN_ENTRY, ...siteProperties],
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const answersInOrder = () => {
  const answers = new Map();
  fetchPublicWebsiteSitePropertySnapshot.mockImplementation(({ slug }) => {
    const answer = deferred();
    answers.set(slug, answer);
    return answer.promise;
  });
  return answers;
};

let navigateTo;
function NavigationProbe() {
  navigateTo = useNavigate();
  return null;
}

const renderAt = (url) => {
  globalThis.history.replaceState(null, "", url);
  return render(
    <MemoryRouter initialEntries={[url]}>
      <NavigationProbe />
      <Routes>
        <Route path="/*" element={<WebsitePublicSitePage />} />
      </Routes>
    </MemoryRouter>
  );
};

const propertyTitle = (title) => screen.findByRole("heading", { level: 1, name: title });

beforeEach(() => {
  jest.spyOn(globalThis, "scrollTo").mockImplementation(() => {});
  fetchPublicWebsiteRenderModel.mockResolvedValue(
    payloadWith([asCard("villa-b", "Villa B"), asCard("villa-c", "Villa C")])
  );
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("a property page of an Elite website that sends cards", () => {
  it("shows a loader while the full snapshot loads, then the property", async () => {
    const answers = answersInOrder();
    renderAt("/properties/villa-b");

    expect(await screen.findByRole("status", { name: "Loading this property" })).toBeInTheDocument();
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledWith({
      siteId: "",
      domain: "localhost",
      slug: "villa-b",
    });

    await act(async () => answers.get("villa-b").resolve(fullSnapshot("villa-b", "Villa B")));

    expect(await propertyTitle("Villa B")).toBeInTheDocument();
    expect(document.querySelector('[data-elite-page="property"]')).not.toBeNull();
    expect(screen.queryByRole("status", { name: "Loading this property" })).toBeNull();
  });

  it("shows a clear message with Try again when the full snapshot fails, and the property after a retry", async () => {
    const answers = answersInOrder();
    renderAt("/properties/villa-b");
    await screen.findByRole("status", { name: "Loading this property" });

    await act(async () => answers.get("villa-b").reject(new TypeError("Failed to fetch")));

    expect(await screen.findByRole("heading", { name: "We could not load this property." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("status", { name: "Loading this property" })).toBeInTheDocument();
    await act(async () => answers.get("villa-b").resolve(fullSnapshot("villa-b", "Villa B")));

    expect(await propertyTitle("Villa B")).toBeInTheDocument();
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledTimes(2);
  });

  it("tells the guest a property is not available, with a way to the other properties", async () => {
    const answers = answersInOrder();
    renderAt("/properties/villa-b");
    await screen.findByRole("status", { name: "Loading this property" });

    await act(async () => answers.get("villa-b").reject(new SitePropertyUnavailableError()));

    expect(await screen.findByRole("heading", { name: "This property is not available." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See our other properties" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shows the property the guest moved to last, also when the first one answers later", async () => {
    const answers = answersInOrder();
    renderAt("/properties/villa-b");
    await screen.findByRole("status", { name: "Loading this property" });

    act(() => navigateTo("/properties/villa-c"));
    await act(async () => answers.get("villa-c").resolve(fullSnapshot("villa-c", "Villa C")));
    await act(async () => answers.get("villa-b").resolve(fullSnapshot("villa-b", "Villa B")));

    expect(await propertyTitle("Villa C")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Villa B" })).toBeNull();
  });

  it("opens at once without another request when the backend sends the full snapshots", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      payloadWith([entry("villa-b", "Villa B", fullSnapshot("villa-b", "Villa B"))])
    );

    renderAt("/properties/villa-b");

    expect(await propertyTitle("Villa B")).toBeInTheDocument();
    expect(fetchPublicWebsiteSitePropertySnapshot).not.toHaveBeenCalled();
  });
});

describe("the cards on the home page of an Elite website", () => {
  it("are the same from the card snapshot the backend sends as from the full snapshot", () => {
    const siteModel = buildWebsiteTemplateModel({
      propertyDetails: renderPayload.propertySnapshot,
      summaryProperty: null,
    });
    const cardsOf = (siteProperties) =>
      buildSitePropertyCards({
        siteModel,
        siteProperties: [MAIN_ENTRY, ...siteProperties],
        contentOverrides: renderPayload.contentOverrides,
        themeOverrides: renderPayload.themeOverrides,
        templateKey: "panorama-landing",
      });

    const fromFull = cardsOf([entry("villa-b", "Villa B", fullSnapshot("villa-b", "Villa B"))]);
    const fromCard = cardsOf([asCard("villa-b", "Villa B")]);

    expect(fromCard).toEqual(fromFull);
    expect(fromCard[1]).toMatchObject({ title: "Villa B", guests: 8, bedrooms: 4, city: "Ubud" });
    expect(fromCard[1].imageUrl).not.toBe("");
  });
});
