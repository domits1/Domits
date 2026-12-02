import { ReviewNotificationRepository } from "../../data/reviewNotificationRepository.js";

export class ReviewRequestNotifier {
  constructor({ repository = new ReviewNotificationRepository() } = {}) {
    this.repository = repository;
  }

  async send(booking, frontendUrl = process.env.FRONTEND_URL || "https://domits.com") {
    let email, url;
    try {
      url = new URL("/review", frontendUrl);
      url.searchParams.set("bookingId", booking.id);
      const body = await this.repository.getGuest(booking.guestid);
      let users;
      try { users = typeof body === "string" ? JSON.parse(body) : body; }
      catch { users = null; }
      if (!Array.isArray(users) || (users.length && !Array.isArray(users[0]?.Attributes))) {
        throw Object.assign(new Error("Guest lookup response is invalid."), { code: "GetUserInfo_INVALID_BODY" });
      }
      if (!users.length) {
        throw Object.assign(new Error("Guest account is unavailable."), { code: "GetUserInfo_USER_NOT_FOUND", terminal: true });
      }
      email = users[0].Attributes.find(attribute => attribute?.Name === "email")?.Value;
      if (typeof email !== "string" || !email.trim()) {
        throw Object.assign(new Error("Guest email is unavailable."), { code: "GUEST_EMAIL_UNAVAILABLE", terminal: true });
      }
    } catch (error) {
      error.safeToRetry = error.terminal !== true;
      throw error;
    }
    await this.repository.sendEmail({
      toEmail: email, subject: "How was your stay?",
      body: `Share your experience with your recent stay:\n${url.href}`,
    });
  }
}
