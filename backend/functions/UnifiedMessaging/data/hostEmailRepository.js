import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

import { findAttribute, readUserAttributes } from "./userInfoLambda.js";

const lookupFailed = () =>
  Object.assign(new Error("The host's email could not be read."), { code: "HOST_EMAIL_LOOKUP_FAILED" });

export default class HostEmailRepository {
  constructor({ client = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1" }) } = {}) {
    this.client = client;
  }

  async getHostEmail(hostId) {
    return findAttribute(await readUserAttributes(this.client, hostId, lookupFailed), "email");
  }

  async send({ toEmail, subject, body, replyTo }) {
    await this.client.send(
      new InvokeCommand({
        FunctionName: "EmailNotificationService",
        InvocationType: "Event",
        Payload: JSON.stringify({ body: { toEmail, subject, body, replyTo } }),
      })
    );
  }
}
