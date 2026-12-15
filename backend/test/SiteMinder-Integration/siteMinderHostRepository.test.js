import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Database from "../../functions/.shared/integrations/ORM/index.js";
import { SiteMinderHostRepository } from "../../functions/SiteMinder-Integration/data/siteMinderHostRepository.js";

const clientReturning = (rows) => {
  const client = { query: jest.fn().mockResolvedValue(rows), options: { schema: "main" } };
  jest.spyOn(Database, "getInstance").mockResolvedValue(client);
  return client;
};

afterEach(() => jest.restoreAllMocks());

describe("SiteMinderHostRepository.hasProperties", () => {
  it("asks for one property of the host", async () => {
    const client = clientReturning([{ "?column?": 1 }]);

    await expect(new SiteMinderHostRepository().hasProperties("host-1")).resolves.toBe(true);
    expect(client.query).toHaveBeenCalledWith(expect.stringMatching(/FROM "\w+"\."property" WHERE hostid = \$1 LIMIT 1/), ["host-1"]);
  });

  it("answers false for a user without a property", async () => {
    clientReturning([]);

    await expect(new SiteMinderHostRepository().hasProperties("nobody")).resolves.toBe(false);
  });
});
