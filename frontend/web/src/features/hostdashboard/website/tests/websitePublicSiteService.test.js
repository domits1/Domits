import {
  fetchPublicWebsiteRenderModel,
  fetchPublicWebsiteSitePropertySnapshot,
  isMissingPublishedWebsiteError,
  isSitePropertyUnavailableError,
  PublicWebsiteRequestError,
} from "../services/websitePublicSiteService";

describe("isMissingPublishedWebsiteError", () => {
  it("recognises a website that the api says does not exist", () => {
    expect(isMissingPublishedWebsiteError(new PublicWebsiteRequestError("Published website not found.", 404))).toBe(
      true
    );
    expect(isMissingPublishedWebsiteError(new PublicWebsiteRequestError("Gone.", 410))).toBe(true);
  });

  it("does not treat a server or client failure as a missing website", () => {
    expect(isMissingPublishedWebsiteError(new PublicWebsiteRequestError("Server error.", 500))).toBe(false);
    expect(isMissingPublishedWebsiteError(new PublicWebsiteRequestError("Bad request.", 400))).toBe(false);
    expect(isMissingPublishedWebsiteError(new PublicWebsiteRequestError("Forbidden.", 403))).toBe(false);
  });

  it("does not treat an unrelated failure as a missing website", () => {
    expect(isMissingPublishedWebsiteError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isMissingPublishedWebsiteError(new Error("Enrichment failed."))).toBe(false);
    expect(isMissingPublishedWebsiteError(null)).toBe(false);
    expect(isMissingPublishedWebsiteError(undefined)).toBe(false);
  });

  it("does not depend on prototype identity to recognise the error", () => {
    const structurallyEqualError = Object.assign(new Error("Published website not found."), {
      name: "PublicWebsiteRequestError",
      status: 404,
    });

    expect(structurallyEqualError instanceof PublicWebsiteRequestError).toBe(false);
    expect(isMissingPublishedWebsiteError(structurallyEqualError)).toBe(true);
  });

  it("keeps the http status on the error", () => {
    expect(new PublicWebsiteRequestError("Published website not found.", 404).status).toBe(404);
    expect(new PublicWebsiteRequestError("Missing status.").status).toBe(0);
  });
});

describe("fetchPublicWebsiteRenderModel", () => {
  const RENDER_ANSWER = { site: { id: "site-1" }, propertySnapshot: { property: { id: "property-a" } } };
  const answerWith = (body) =>
    jest.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200, json: async () => body });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("asks the render route for property cards instead of every full snapshot", async () => {
    answerWith(RENDER_ANSWER);

    await fetchPublicWebsiteRenderModel({ domain: "villa.direct.domits.com" });

    expect(globalThis.fetch.mock.calls[0][0]).toMatch(
      /\/website\/public\/render\?domain=villa\.direct\.domits\.com&siteProperties=cards$/
    );
  });

  it("passes the served list of properties on", async () => {
    const siteProperties = [{ propertyId: "property-a", slug: "villa-a", isMainProperty: true }];
    answerWith({ ...RENDER_ANSWER, siteProperties });

    expect((await fetchPublicWebsiteRenderModel({ siteId: "site-1" })).siteProperties).toEqual(siteProperties);
  });

  it("passes on that the plan of the site allows Elite site features", async () => {
    answerWith({ ...RENDER_ANSWER, allowsEliteSiteFeatures: true });

    expect((await fetchPublicWebsiteRenderModel({ siteId: "site-1" })).allowsEliteSiteFeatures).toBe(true);
  });

  it("passes on the slug the host gave the main property", async () => {
    answerWith({ ...RENDER_ANSWER, mainPropertySlug: "villa-main" });

    expect((await fetchPublicWebsiteRenderModel({ siteId: "site-1" })).mainPropertySlug).toBe("villa-main");
  });

  it.each([[undefined], [false], ["true"]])("adds no Elite flag for an answer with %p", async (value) => {
    answerWith({ ...RENDER_ANSWER, allowsEliteSiteFeatures: value });

    expect(await fetchPublicWebsiteRenderModel({ siteId: "site-1" })).not.toHaveProperty("allowsEliteSiteFeatures");
  });

  it.each([[undefined], [{ villa: "a" }], ["villa-a"]])(
    "adds no list for an answer with the list %p",
    async (siteProperties) => {
      answerWith({ ...RENDER_ANSWER, siteProperties });

      expect(await fetchPublicWebsiteRenderModel({ siteId: "site-1" })).not.toHaveProperty("siteProperties");
    }
  );
});

describe("fetchPublicWebsiteSitePropertySnapshot", () => {
  const FULL = {
    property: { id: "property-barn", title: "Old barn" },
    rules: [{ rule: "SmokingAllowed", value: false }],
  };
  const answerWith = (status, readBody) =>
    jest.spyOn(globalThis, "fetch").mockResolvedValue({ ok: status >= 200 && status < 300, status, json: readBody });
  const failureOf = (request) =>
    request.then(
      () => null,
      (error) => error
    );

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("asks the render route for the one property and gives back its full snapshot", async () => {
    answerWith(200, async () => ({
      siteProperty: { propertyId: "property-barn", slug: "old-barn", propertySnapshot: FULL },
    }));

    await expect(
      fetchPublicWebsiteSitePropertySnapshot({ domain: " Villa.Direct.Domits.com ", slug: "old-barn" })
    ).resolves.toEqual(FULL);
    expect(globalThis.fetch.mock.calls[0][0]).toMatch(
      /\/website\/public\/render\?domain=villa\.direct\.domits\.com&siteProperty=old-barn$/
    );
  });

  it("answers a 404 as a property that is not available", async () => {
    answerWith(404, async () => ({ code: "site_property_not_found", message: "This property is not available." }));

    const error = await failureOf(
      fetchPublicWebsiteSitePropertySnapshot({ domain: "villa.direct.domits.com", slug: "old-barn" })
    );

    expect(isSitePropertyUnavailableError(error)).toBe(true);
    expect(error.message).toBe("This property is not available.");
  });

  it.each([
    ["a server error", 500, async () => ({ message: "We could not complete this website request." })],
    [
      "an answer for another property",
      200,
      async () => ({ siteProperty: { slug: "beach-house", propertySnapshot: FULL } }),
    ],
    ["a whole render answer from a backend that ignores the parameter", 200, async () => ({ siteProperties: [] })],
    [
      "an answer that is not JSON",
      200,
      async () => {
        throw new SyntaxError("Unexpected token");
      },
    ],
  ])("answers %s as a load error the page can retry", async (_label, status, readBody) => {
    answerWith(status, readBody);

    const error = await failureOf(
      fetchPublicWebsiteSitePropertySnapshot({ domain: "villa.direct.domits.com", slug: "old-barn" })
    );

    expect(isSitePropertyUnavailableError(error)).toBe(false);
    expect(error.message).toBe("We could not load this property.");
  });

  it("lets a network failure through as a failure, not as a property that is not available", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await failureOf(
      fetchPublicWebsiteSitePropertySnapshot({ domain: "villa.direct.domits.com", slug: "old-barn" })
    );

    expect(error).toBeInstanceOf(TypeError);
    expect(isSitePropertyUnavailableError(error)).toBe(false);
  });
});
