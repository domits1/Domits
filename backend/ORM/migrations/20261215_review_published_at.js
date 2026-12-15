// Historical publication times cannot safely be inferred from mutable updated_at.
export class ReviewPublishedAt20261215 {
  async up(queryRunner) {
    for (const schema of ["test", "main"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review ADD COLUMN IF NOT EXISTS published_at BIGINT NULL;`);
    }
  }

  async down(queryRunner) {
    for (const schema of ["main", "test"]) {
      await queryRunner.query(`ALTER TABLE ${schema}.review DROP COLUMN IF EXISTS published_at;`);
    }
  }
}
