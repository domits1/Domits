import { directBookingCommission } from "../.shared/directBookingCommission.js";
import WebsitePlanRepository from "../data/websitePlanRepository.js";

export default class DirectBookingCommissionService {
  constructor({ websitePlanRepository = new WebsitePlanRepository() } = {}) {
    this.websitePlanRepository = websitePlanRepository;
  }

  async forHost(hostId, commissionableCents) {
    const plan = await this.websitePlanRepository.findCurrentPlanName(hostId);
    return directBookingCommission({ plan, commissionableCents });
  }
}
