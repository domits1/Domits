import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

const lookupFailed = () =>
  Object.assign(new Error("The host's email could not be read."), { code: "HOST_EMAIL_LOOKUP_FAILED" });

export default class HostEmailRepository {
  constructor({ client = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1" }) } = {}) {
    this.client = client;
  }

  async getHostEmail(hostId) {
    const response = await this.client.send(
      new InvokeCommand({ FunctionName: "GetUserInfo", Payload: JSON.stringify({ UserId: hostId }) })
    );
    if (response.FunctionError) throw lookupFailed();

    const result = JSON.parse(new TextDecoder().decode(response.Payload));
    if (result?.statusCode !== 200) throw lookupFailed();

    const attributes = JSON.parse(result.body)?.[0]?.Attributes || [];
    return attributes.find((attribute) => attribute?.Name === "email")?.Value || null;
  }

  async send({ toEmail, subject, body }) {
    await this.client.send(
      new InvokeCommand({
        FunctionName: "EmailNotificationService",
        InvocationType: "Event",
        Payload: JSON.stringify({ body: { toEmail, subject, body } }),
      })
    );
  }
}
