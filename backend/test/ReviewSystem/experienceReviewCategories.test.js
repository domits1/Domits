import { SeedExperienceReviewCategories20261130 } from "../../ORM/migrations/20261130_seed_experience_review_categories.js";

test("seeds experience categories in both schemas without replacing existing configuration", async () => {
  const queryRunner = { query: jest.fn().mockResolvedValue(undefined) };
  const migration = new SeedExperienceReviewCategories20261130();
  await migration.up(queryRunner);
  expect(queryRunner.query).toHaveBeenCalledTimes(8);
  const categories = [
    ["experience_quality", "Experience Quality"], ["service", "Service"],
    ["communication", "Communication"], ["value", "Value"],
  ];
  for (const [schemaIndex, schema] of ["test", "main"].entries()) {
    for (const [index, [key, label]] of categories.entries()) {
      const [sql, parameters] = queryRunner.query.mock.calls[schemaIndex * 4 + index];
      expect(sql).toContain(`INSERT INTO ${schema}.review_category`);
      expect(sql).toContain(`WHERE NOT EXISTS (SELECT 1 FROM ${schema}.review_category`);
      expect(sql).toContain("WHERE review_type = 'GUEST_TO_EXPERIENCE' AND key = $2");
      expect(parameters).toEqual([`guest-to-experience-${key}`, key, label, index, expect.any(Number)]);
    }
  }
  queryRunner.query.mockClear();
  await migration.down(queryRunner);
  expect(queryRunner.query).not.toHaveBeenCalled();
});
