export const CURRENT_WEBSITE_PLAN_STATUSES = Object.freeze(["ACTIVE", "PAST_DUE", "TRIALING"]);

export const applyCurrentWebsitePlanScope = (queryBuilder) =>
  queryBuilder
    .andWhere("plan.status IN (:...statuses)", { statuses: CURRENT_WEBSITE_PLAN_STATUSES })
    .andWhere("plan.effective_from <= CURRENT_TIMESTAMP")
    .andWhere("(plan.effective_until IS NULL OR plan.effective_until > CURRENT_TIMESTAMP)");
