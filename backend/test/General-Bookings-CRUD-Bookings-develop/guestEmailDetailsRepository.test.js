jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const { Property_Location } = require("database/models/Property_Location");
const { Property_Check_In } = require("database/models/Property_Check_In");
const GuestEmailDetailsRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/guestEmailDetailsRepository.js").default;

const SITE_URL = "https://kahani.example";

const database = ({ site, location, checkIn, image }) => {
  const builder = {};
  ["innerJoin", "select", "where", "andWhere", "orderBy", "addOrderBy", "limit"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.getRawOne = jest.fn(async () => image);
  const repositories = new Map([
    [Property_Location, { findOne: jest.fn(async () => location) }],
    [Property_Check_In, { findOne: jest.fn(async () => checkIn) }],
  ]);
  const client = {
    options: { schema: "main" },
    query: jest.fn(async () => (site ? [site] : [])),
    getRepository: jest.fn((model) => repositories.get(model) ?? { createQueryBuilder: jest.fn(() => builder) }),
  };
  Database.getInstance.mockResolvedValue(client);
  return client;
};

const repository = (siteUrl = SITE_URL) =>
  new GuestEmailDetailsRepository({ siteCheckoutRepository: { findSiteUrl: jest.fn(async () => siteUrl) } });

const siteWith = (siteProperties) => ({
  site_name: "Kahani Paradise",
  published_content_overrides_json: JSON.stringify({ siteProperties }),
});

describe("GuestEmailDetailsRepository", () => {
  test("reads the site name, the location, the check-in times and the main photo of the property", async () => {
    const client = database({
      site: siteWith([]),
      location: { city: "Modica", country: "Italy" },
      checkIn: { checkInFrom: "15:00:00", checkOutFrom: "10:00:00" },
      image: { s3_key: "images/p 1/web.jpg" },
    });

    await expect(repository().getDetails({ siteId: "site-1", propertyId: "p1" })).resolves.toEqual({
      siteName: "Kahani Paradise",
      city: "Modica",
      country: "Italy",
      checkInFrom: "15:00:00",
      checkOutFrom: "10:00:00",
      photoUrl: "https://accommodation.s3.eu-north-1.amazonaws.com/images/p%201/web.jpg",
      propertyUrl: SITE_URL,
    });
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('"main"."standalone_site"'), ["site-1"]);
  });

  test("links to the property page when the site lists several properties", async () => {
    database({
      site: siteWith([
        { propertyId: "p1", slug: "main-house" },
        { propertyId: "p2", slug: "sea-view" },
      ]),
    });

    const details = await repository().getDetails({ siteId: "site-1", propertyId: "p2" });

    expect(details.propertyUrl).toBe(`${SITE_URL}/properties/sea-view`);
  });

  test.each([
    ["one listed property", siteWith([{ propertyId: "p2", slug: "sea-view" }])],
    [
      "a property that is not listed",
      siteWith([
        { propertyId: "p1", slug: "a" },
        { propertyId: "p3", slug: "b" },
      ]),
    ],
    ["broken site content", { site_name: "Kahani Paradise", published_content_overrides_json: "{not json" }],
  ])("links to the site itself for %s", async (_, site) => {
    database({ site });

    const details = await repository().getDetails({ siteId: "site-1", propertyId: "p2" });

    expect(details.propertyUrl).toBe(SITE_URL);
  });

  test("answers empty details when nothing is found", async () => {
    database({});

    await expect(repository(null).getDetails({ siteId: "site-1", propertyId: "p1" })).resolves.toEqual({
      siteName: null,
      city: null,
      country: null,
      checkInFrom: null,
      checkOutFrom: null,
      photoUrl: null,
      propertyUrl: null,
    });
  });
});
