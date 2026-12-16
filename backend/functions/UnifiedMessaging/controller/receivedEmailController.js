import GuestEmailReplyService from "../business/guestEmailReplyService.js";
import ReceivedEmailRepository from "../data/receivedEmailRepository.js";
import { isEmailChannelOn } from "../util/emailReplyAddress.js";
import { parseReceivedEmail } from "../util/receivedEmail.js";

export const isReceivedEmailEvent = (event) => !event?.httpMethod && event?.Records?.[0]?.eventSource === "aws:ses";

export default class ReceivedEmailController {
  constructor({
    isEnabled = isEmailChannelOn,
    receivedEmails = new ReceivedEmailRepository(),
    replies = new GuestEmailReplyService(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.receivedEmails = receivedEmails;
    this.replies = replies;
  }

  async receive({ Records }) {
    if (!this.isEnabled()) return [];

    const results = [];
    for (const { ses } of Records) results.push(await this.receiveOne(ses));
    return results;
  }

  async receiveOne(ses) {
    const emailId = ses.mail.messageId;
    try {
      const raw = await this.receivedEmails.getRawEmail(emailId);
      return await this.replies.receive(await parseReceivedEmail(ses, raw));
    } catch (error) {
      const code = error?.code || error?.name || "UNKNOWN";
      console.error(JSON.stringify({ event: "GUEST_EMAIL_FAILED", emailId, code }));
      throw error;
    }
  }
}
