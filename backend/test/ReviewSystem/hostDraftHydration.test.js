jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { In } from "typeorm";
import { Review_Response } from "database/models/Review_Response";
import { HostReviewRepository } from "../../functions/ReviewSystem/data/hostReviewRepository.js";
import { attachPublicDetails } from "../../functions/ReviewSystem/data/reviewRepositoryShared.js";
test.each([false, true])("only authorized host hydration opts into nondeleted drafts: %s", async authorized => {
  const draft = { reviewId: "r1", status: "draft", message: "Saved draft" };
  const responses = { find: jest.fn(async ({ where }) => typeof where.status === "string" ? [] : [draft]) };
  const db = { getRepository: entity => entity === Review_Response ? responses : { find: async () => [] } };
  const result = await attachPublicDetails(db, [{ id: "r1" }], authorized);
  expect(result[0].response).toEqual(authorized ? draft : null);
  expect(responses.find.mock.calls[0][0].where).toMatchObject({ status: authorized ? In(["published", "draft"]) : "published",
    deletedAt: expect.objectContaining({ _type: "isNull" }), reviewId: In(["r1"]) });
});
test("eligible host reads hydrate drafts after the same server-side ACL query", async () => {
  const draft = { reviewId: "r1", message: "Saved draft", status: "draft" };
  const query = { select: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), getMany: async () => [{ id: "r1" }] };
  Database.getInstance.mockResolvedValue({ getRepository: entity => ({ find: async () => entity === Review_Response ? [draft] : [] }) });
  const repository = new HostReviewRepository();
  const acl = jest.spyOn(repository, "hostResponseQuery").mockReturnValue(query);
  expect((await repository.findResponseEligibleReviews("authorized-host"))[0].response).toEqual(draft);
  expect(acl).toHaveBeenCalledWith(expect.anything(), "authorized-host");
});
