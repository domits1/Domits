export class PropertyTaskGuestBookingLinks20261214 {
    async up(queryRunner) {
        await queryRunner.query(`
            ALTER TABLE test.property_task
                ADD COLUMN IF NOT EXISTS guest_id VARCHAR;
        `);
        await queryRunner.query(`
            ALTER TABLE test.property_task
                ADD COLUMN IF NOT EXISTS booking_id VARCHAR;
        `);
        await queryRunner.query(`
            ALTER TABLE main.property_task
                ADD COLUMN IF NOT EXISTS guest_id VARCHAR;
        `);
        await queryRunner.query(`
            ALTER TABLE main.property_task
                ADD COLUMN IF NOT EXISTS booking_id VARCHAR;
        `);
    }

    async down(queryRunner) {
        await queryRunner.query(`ALTER TABLE main.property_task DROP COLUMN IF EXISTS booking_id;`);
        await queryRunner.query(`ALTER TABLE main.property_task DROP COLUMN IF EXISTS guest_id;`);
        await queryRunner.query(`ALTER TABLE test.property_task DROP COLUMN IF EXISTS booking_id;`);
        await queryRunner.query(`ALTER TABLE test.property_task DROP COLUMN IF EXISTS guest_id;`);
    }
}
