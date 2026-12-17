import { act, renderHook } from "@testing-library/react";
import { SITE_PROPERTY_SNAPSHOT_STATES, useSitePropertySnapshot } from "../rendering/useSitePropertySnapshot";
import {
  fetchPublicWebsiteSitePropertySnapshot,
  SitePropertyUnavailableError,
} from "../services/websitePublicSiteService";
import { answerSitePropertySnapshotsInOrder } from "./support/sitePropertySnapshotAnswers";

jest.mock("../services/websitePublicSiteService", () => ({
  ...jest.requireActual("../services/websitePublicSiteService"),
  fetchPublicWebsiteSitePropertySnapshot: jest.fn(),
}));

const DOMAIN = "villa.direct.domits.com";
const card = (slug) => ({
  propertyId: `property-${slug}`,
  slug,
  isMainProperty: false,
  isCard: true,
  propertySnapshot: { property: { id: `property-${slug}`, title: slug } },
});
const full = (slug) => ({ property: { id: `property-${slug}`, title: slug, description: `All of ${slug}` } });

const renderSnapshot = (property) =>
  renderHook((props) => useSitePropertySnapshot({ domain: DOMAIN, ...props }), { initialProps: { property } });

afterEach(() => {
  jest.clearAllMocks();
});

describe("the full snapshot of the property a page shows", () => {
  it.each([
    ["the main property", { propertyId: "property-main", slug: "villa-main", isMainProperty: true }],
    [
      "a property the backend sent in full",
      { ...card("old-barn"), isCard: undefined, propertySnapshot: full("old-barn") },
    ],
  ])("is ready at once for %s, without another request", (_label, property) => {
    const { result } = renderSnapshot(property);

    expect(result.current.state).toBe(SITE_PROPERTY_SNAPSHOT_STATES.ready);
    expect(result.current.property).toBe(property);
    expect(fetchPublicWebsiteSitePropertySnapshot).not.toHaveBeenCalled();
  });

  it("loads the full snapshot of a card, and shows nothing of the card meanwhile", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result } = renderSnapshot(card("old-barn"));

    expect(result.current).toMatchObject({ state: SITE_PROPERTY_SNAPSHOT_STATES.loading, property: null });
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledWith({
      siteId: "",
      domain: DOMAIN,
      slug: "old-barn",
    });

    await act(async () => answers.get("old-barn").resolve(full("old-barn")));

    expect(result.current.state).toBe(SITE_PROPERTY_SNAPSHOT_STATES.ready);
    expect(result.current.property).toMatchObject({
      slug: "old-barn",
      isCard: false,
      propertySnapshot: full("old-barn"),
    });
  });

  it("keeps the property asked last when the answer of an earlier one arrives later", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result, rerender } = renderSnapshot(card("old-barn"));
    rerender({ property: card("beach-house") });

    await act(async () => answers.get("beach-house").resolve(full("beach-house")));
    await act(async () => answers.get("old-barn").resolve(full("old-barn")));

    expect(result.current.property.propertySnapshot).toEqual(full("beach-house"));
  });

  it("keeps the property asked last when an earlier one fails later", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result, rerender } = renderSnapshot(card("old-barn"));
    rerender({ property: card("beach-house") });

    await act(async () => answers.get("beach-house").resolve(full("beach-house")));
    await act(async () => answers.get("old-barn").reject(new Error("timeout")));

    expect(result.current.state).toBe(SITE_PROPERTY_SNAPSHOT_STATES.ready);
    expect(result.current.property.propertySnapshot).toEqual(full("beach-house"));
  });

  it("shows a property that was loaded before at once, without asking again", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result, rerender } = renderSnapshot(card("old-barn"));
    await act(async () => answers.get("old-barn").resolve(full("old-barn")));
    rerender({ property: card("beach-house") });

    rerender({ property: card("old-barn") });
    await act(async () => {});

    expect(result.current.property.propertySnapshot).toEqual(full("old-barn"));
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledTimes(2);
  });

  it("tells a property that is not available apart from a failed request", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result, rerender } = renderSnapshot(card("old-barn"));
    await act(async () => answers.get("old-barn").reject(new SitePropertyUnavailableError()));
    expect(result.current).toMatchObject({ state: SITE_PROPERTY_SNAPSHOT_STATES.unavailable, property: null });

    rerender({ property: card("beach-house") });
    await act(async () => answers.get("beach-house").reject(new TypeError("Failed to fetch")));

    expect(result.current).toMatchObject({ state: SITE_PROPERTY_SNAPSHOT_STATES.failed, property: null });
  });

  it("asks again when the site is published anew, so a live update shows the new snapshot", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result, rerender } = renderHook((props) => useSitePropertySnapshot({ domain: DOMAIN, ...props }), {
      initialProps: { property: card("old-barn"), revision: 1 },
    });
    await act(async () => answers.get("old-barn").resolve(full("old-barn")));

    rerender({ property: card("old-barn"), revision: 2 });
    await act(async () =>
      answers.get("old-barn").resolve({ property: { id: "property-old-barn", title: "Renovated" } })
    );

    expect(result.current.property.propertySnapshot.property.title).toBe("Renovated");
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledTimes(2);
  });

  it("asks again on retry after a failed request", async () => {
    const answers = answerSitePropertySnapshotsInOrder();
    const { result } = renderSnapshot(card("old-barn"));
    await act(async () => answers.get("old-barn").reject(new TypeError("Failed to fetch")));
    expect(result.current.state).toBe(SITE_PROPERTY_SNAPSHOT_STATES.failed);

    act(() => result.current.retry());
    expect(result.current.state).toBe(SITE_PROPERTY_SNAPSHOT_STATES.loading);
    await act(async () => answers.get("old-barn").resolve(full("old-barn")));

    expect(result.current.property.propertySnapshot).toEqual(full("old-barn"));
    expect(fetchPublicWebsiteSitePropertySnapshot).toHaveBeenCalledTimes(2);
  });
});
