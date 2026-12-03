import { buildReviewInvitationEmail, buildReservationReviewEmail, httpsUrl } from "./reviewInvitationEmail.js";
import { ReviewInvitationRepository } from "../../data/reviewInvitationRepository.js";
import { ReviewNotificationRepository } from "../../data/reviewNotificationRepository.js";

export class ReviewRequestNotifier {
  constructor({ repository = new ReviewNotificationRepository(), invitationRepository = new ReviewInvitationRepository() } = {}) {
    this.repository = repository;
    this.invitationRepository = invitationRepository;
  }

  async send(booking, frontendUrl = process.env.FRONTEND_URL || "https://domits.com", reviewType = "GUEST_TO_PROPERTY") {
    let email, emailContent;
    try {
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
      let details;
      try { details = reviewType === "GUEST_TO_PLATFORM" ? {} : await this.invitationRepository.getDetails(booking.property_id); }
      catch {
        throw Object.assign(new Error("Property details are unavailable."), { code: "PROPERTY_DETAILS_UNAVAILABLE", dependency: "database" });
      }
      const imageBase = httpsUrl(process.env.EMAIL_PROPERTY_IMAGE_BASE_URL || "https://accommodation.s3.eu-north-1.amazonaws.com");
      const propertyImageUrl = imageBase && details.imageKey
        ? `${imageBase.replace(/\/$/, "")}/${details.imageKey.split("/").map(encodeURIComponent).join("/")}`
        : null;
      const guestName = users[0].Attributes.find(attribute => attribute?.Name === "given_name")?.Value;
      emailContent = (reviewType === "GUEST_TO_PLATFORM" ? buildReservationReviewEmail : buildReviewInvitationEmail)({
        booking, guestName, propertyTitle: details.propertyTitle, city: details.city, propertyImageUrl,
        logoUrl: process.env.EMAIL_LOGO_URL, frontendUrl,
      });
    } catch (error) {
      error.safeToRetry = error.terminal !== true;
      throw error;
    }
    await this.repository.sendEmail({
      toEmail: email, subject: emailContent.subject,
      body: emailContent.text, htmlBody: emailContent.html,
    });
  }
}
