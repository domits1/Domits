import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import { formatSiteMoney } from "../rendering/formatSiteMoney";
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import { formatEliteNightlyPrice } from "../rendering/templates/elite/eliteSitePageContent";

describe("the money format of the public site", () => {
  it.each([
    [273300, "€2,733"],
    [245050, "€2,450.50"],
    [1, "€0.01"],
    [0, "€0"],
    [125000000, "€1,250,000"],
  ])("shows %p cents as %p", (amount, expected) => {
    expect(formatSiteMoney(amount)).toBe(expected);
  });

  it.each([[null], [undefined], ["abc"], [Number.NaN]])("shows nothing for %p", (amount) => {
    expect(formatSiteMoney(amount)).toBe("");
  });

  it.each([
    [273300, "GBP", "£2,733"],
    [245050, "USD", "US$2,450.50"],
    [2733, "JPY", "JP¥2,733"],
    [273300, "eur", "€2,733"],
    [273300, "", "€2,733"],
    [273300, " eur ", "€2,733"],
  ])("shows %p in %p as %p", (amount, currency, expected) => {
    expect(formatSiteMoney(amount, currency)).toBe(expected);
  });

  it("is the format of the base rate in the site model and on Elite pages", () => {
    const model = buildWebsiteTemplateModel({
      propertyDetails: { ...renderPayload.propertySnapshot, pricing: { roomRate: 2733 } },
    });

    expect(model.stay.nightlyRateLabel).toBe("€2,733 / night");
    expect(model.journeyStops.at(-1).description).toContain("from €2,733 / night");
    expect(formatEliteNightlyPrice(2733)).toBe("€2,733");
  });
});
