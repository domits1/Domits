import Database from "database";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";
import { StripeAccountRecoveryAudit } from "database/models/StripeAccountRecoveryAudit";
import { withDsqlRetry } from "../../.shared/dsqlRetry.js";
import "dotenv/config";

export default class StripeAccountRepository {
  constructor() {}

  async getExistingStripeAccount(cognitoUserId) {
    const client = await Database.getInstance();
    const record = await client
      .getRepository(Stripe_Connected_Accounts)
      .createQueryBuilder("stripe_accounts")
      .where("stripe_accounts.user_id = :user_id", { user_id: cognitoUserId })
      .getOne();

    return record;
  }

  async insertStripeAccount(id, accountId, cognitoUserId, createdAt, updatedAt) {
    const client = await Database.getInstance();
    await client
      .createQueryBuilder()
      .insert()
      .into(Stripe_Connected_Accounts)
      .values({
        id: id,
        account_id: accountId,
        user_id: cognitoUserId,
        created_at: createdAt,
        updated_at: updatedAt,
      })
      .execute();
  }

  async replaceStripeAccount(cognitoUserId, previousAccountId, accountId, updatedAt, recoveryAudit) {
    const client = await Database.getInstance();

    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await manager
          .createQueryBuilder()
          .update(Stripe_Connected_Accounts)
          .set({ account_id: accountId, updated_at: updatedAt })
          .where("user_id = :user_id AND account_id = :previous_account_id", {
            user_id: cognitoUserId,
            previous_account_id: previousAccountId,
          })
          .execute();

        if (result.affected > 0) {
          await manager
            .createQueryBuilder()
            .insert()
            .into(StripeAccountRecoveryAudit)
            .values({
              user_id: cognitoUserId,
              previous_account_id: previousAccountId,
              new_account_id: accountId,
              stripe_request_id: recoveryAudit?.stripeRequestId || null,
              created_at: recoveryAudit?.createdAt || Date.now(),
            })
            .execute();
          return true;
        }

        const currentAccount = await manager
          .getRepository(Stripe_Connected_Accounts)
          .createQueryBuilder("stripe_accounts")
          .where("stripe_accounts.user_id = :user_id", { user_id: cognitoUserId })
          .getOne();

        return currentAccount?.account_id === accountId;
      })
    );
  }
}
