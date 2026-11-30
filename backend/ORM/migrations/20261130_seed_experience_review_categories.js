export class SeedExperienceReviewCategories20261130 {
  async up(queryRunner) {
    const categories = [
      ["experience_quality", "Experience Quality"],
      ["service", "Service"],
      ["communication", "Communication"],
      ["value", "Value"],
    ];
    for (const schema of ["test", "main"]) {
      for (const [index, [key, label]] of categories.entries()) {
        await queryRunner.query(`INSERT INTO ${schema}.review_category
          (id, key, label, review_type, is_active, sort_order, created_at, updated_at)
          SELECT $1, $2, $3, 'GUEST_TO_EXPERIENCE', true, $4, $5, $5
          WHERE NOT EXISTS (SELECT 1 FROM ${schema}.review_category
            WHERE review_type = 'GUEST_TO_EXPERIENCE' AND key = $2)`,
        [`guest-to-experience-${key}`, key, label, index, Date.now()]);
      }
    }
  }

  // Preserve categories that may predate this migration or have operator configuration.
  async down() {}
}
