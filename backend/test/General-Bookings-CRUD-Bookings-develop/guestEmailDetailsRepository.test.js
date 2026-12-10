jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));

const Database = require("database").default;
const { Property_Location } = require("database/models/Property_Location");
const { Property_Check_In } = require("database/models/Property_Check_In");
const GuestEmailDetailsRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/guestEmailDetailsRepository.js").default;

const ACTIVE = [{ domain: "kahani.example", status: "ACTIVE", domain_type: "CUSTOM" }];
const FALLBACK = [{ domain: "k.domits.site", status: "PENDING", domain_type: "FALLBACK" }];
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
    ["the property page on a site with several properties", TWO, ACTIVE, "https://kahani.example/properties/sea-view"],
    [
      "the site on a site with one property",
      siteWith([{ propertyId: "p2", slug: "a" }]),
      ACTIVE,
      "https://kahani.example",
    ],
    [
      "the site when its content is broken",
      { published_content_overrides_json: "{" },
      ACTIVE,
      "https://kahani.example",
    ],
    ["the fallback domain until a domain is active", TWO, FALLBACK, "https://k.domits.site/properties/sea-view"],
  ])("links to %s", async (_, site, domains, propertyUrl) => {
    database({ site, domains });

    expect((await detailsOf()).propertyUrl).toBe(propertyUrl);
  });

  test("keeps the details it could read when one of the reads fails", async () => {
    const client = database({ site: TWO, location: { city: "Modica", country: "Italy" } });
    client.query.mockImplementation(async (sql) => {
      if (sql.includes("standalone_site_domain")) throw new Error("timeout");
      return [TWO];
    });
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(detailsOf()).resolves.toMatchObject({
      siteName: "Kahani Paradise",
      city: "Modica",
      propertyUrl: null,
    });
    expect(log).toHaveBeenCalledWith("Some details for a website guest email could not be read.", {
      siteId: "site-1",
      reasons: ["timeout"],
    });
    log.mockRestore();
  });

  test("answers empty details when nothing is found", async () => {
    database({ domains: [] });

    expect(Object.values(await detailsOf()).every((value) => value === null)).toBe(true);
  });
});
