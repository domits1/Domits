import Database from "database";
import { DirectBookingWebsiteRatePlan } from "database/models/DirectBookingWebsiteRatePlan";
import { applyCurrentWebsitePlanScope } from "../.shared/websitePlanScope.js";

class WebsitePlanRepository {
  async findCurrentPlanName(accountId) {
    const client = await Database.getInstance();
    const query = client
      .getRepository(DirectBookingWebsiteRatePlan)
      .createQueryBuilder("plan")
      .where("plan.account_id = :accountId", { accountId });
    applyCurrentWebsitePlanScope(query);
    const current = await query.orderBy("plan.effective_from", "DESC").getOne();
    return current?.plan ?? null;
  }
}

export default WebsitePlanRepository;
