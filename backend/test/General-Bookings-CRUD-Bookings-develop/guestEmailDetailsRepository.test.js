jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));

const Database = require("database").default;
const { Property_Location } = require("database/models/Property_Location");
const { Property_Check_In } = require("database/models/Property_Check_In");
const GuestEmailDetailsRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/guestEmailDetailsRepository.js").default;

const ACTIVE = [{ domain: "kahani.example", status: "ACTIVE", domain_type: "CUSTOM" }];
const siteWith = (siteProperties) => ({
  site_name: "Kahani Paradise",
  published_content_overrides_json: JSON.stringify({ siteProperties }),
});
const TWO = siteWith([
  { propertyId: "p1", slug: "main-house" },
  { propertyId: "p2", slug: "sea-view" },
]);

const database = ({ site, location, checkIn, image, domains = ACTIVE }) => {
  const builder = new Proxy({}, { get: (target, name) => (name === "getRawOne" ? async () => image : () => builder) });
  const found = new Map([
    [Property_Location, location],
    [Property_Check_In, checkIn],
  ]);
  const client = {
    options: { schema: "main" },
    query: jest.fn(async (sql) => (sql.includes("standalone_site_domain") ? domains : [site].filter(Boolean))),
    getRepository: (model) => ({ findOne: async () => found.get(model), createQueryBuilder: () => builder }),
  };
  Database.getInstance.mockResolvedValue(client);
  return client;
};

const detailsOf = (propertyId = "p2") => new GuestEmailDetailsRepository().getDetails({ siteId: "site-1", propertyId });

describe("GuestEmailDetailsRepository", () => {
  test("reads the site name, the place, the check-in times and the main photo of the property", async () => {
    const client = database({
      site: siteWith([]),
      location: { city: "Modica", country: "Italy" },
      checkIn: { checkInFrom: "15:00:00", checkOutFrom: "10:00:00" },
      image: { s3_key: "images/p 1/web.jpg" },
    });

    await expect(detailsOf("p1")).resolves.toEqual({
      siteName: "Kahani Paradise",
      city: "Modica",
      country: "Italy",
      checkInFrom: "15:00:00",
      checkOutFrom: "10:00:00",
      photoUrl: "https://accommodation.s3.eu-north-1.amazonaws.com/images/p%201/web.jpg",
      propertyUrl: "https://kahani.example",
    });
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('"main"."standalone_site"'), ["site-1"]);
  });

  test.each([
    [
      "the property page on a site with several properties",
      { site: TWO },
      "https://kahani.example/properties/sea-view",
    ],
    [
      "the site on a site with one property",
      { site: siteWith([{ propertyId: "p2", slug: "a" }]) },
      "https://kahani.example",
    ],
    [
      "the site for a property it does not list",
      { site: siteWith([{ propertyId: "p1" }, { propertyId: "p3" }]) },
      "https://kahani.example",
    ],
    [
      "the site when its content is broken",
      { site: { published_content_overrides_json: "{" } },
      "https://kahani.example",
    ],
    [
      "the fallback domain until a domain is active",
      { site: TWO, domains: [{ domain: "k.domits.site", status: "PENDING", domain_type: "FALLBACK" }] },
      "https://k.domits.site/properties/sea-view",
    ],
    ["nothing without a served domain", { site: TWO, domains: [] }, null],
  ])("links to %s", async (_, rows, propertyUrl) => {
    database(rows);

    expect((await detailsOf()).propertyUrl).toBe(propertyUrl);
  });

  test("answers empty details when nothing is found", async () => {
    database({ domains: [] });

    expect(Object.values(await detailsOf()).every((value) => value === null)).toBe(true);
  });
});
