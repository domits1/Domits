import StripeRepository from "./stripeRepository.js";

class SiteCheckoutRepository {
  constructor({ getStripe = () => new StripeRepository().getClient() } = {}) {
    this.getStripe = getStripe;
  }

  async retrieveSession(sessionId) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.retrieve(sessionId);
  }

  async expireSession(sessionId) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.expire(sessionId);
  }
}

export default SiteCheckoutRepository;
