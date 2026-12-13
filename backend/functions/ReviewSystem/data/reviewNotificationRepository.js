import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";

const parsePayload = value => {
  try { return typeof value === "string" ? JSON.parse(value) : value; }
  catch { return null; }
};
const unknownUser = response => {
  const body = parsePayload(response?.body);
  return [response, body].some(value =>
    [value?.errorType, value?.code, value?.name, value?.__type].includes("UserNotFoundException"));
};

export class ReviewNotificationRepository {
  constructor({ client = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1", maxAttempts: 1 }) } = {}) {
    this.client = client;
  }

  async invoke(FunctionName, payload) {
    const fail = code => Object.assign(new Error("Review notification dependency failed."), {
      code: `${FunctionName}_${code}`, dependency: FunctionName,
      terminal: FunctionName === "GetUserInfo" && code === "USER_NOT_FOUND",
    });
    let result;
    try {
      result = await this.client.send(new InvokeCommand({
        FunctionName, InvocationType: "RequestResponse", Payload: Buffer.from(JSON.stringify(payload)),
      }), { abortSignal: AbortSignal.timeout(10000) });
    } catch {
      throw fail("TRANSPORT_FAILED");
    }
    let response;
    try { response = JSON.parse(Buffer.from(result.Payload || []).toString()); }
    catch { throw fail(result.FunctionError ? "FUNCTION_FAILED" : "INVALID_RESPONSE"); }
    if (FunctionName === "GetUserInfo" && unknownUser(response)) throw fail("USER_NOT_FOUND");
    if (result.FunctionError) throw fail("FUNCTION_FAILED");
    if (!Number.isInteger(response?.statusCode) || response.statusCode < 200 || response.statusCode >= 300) {
      throw fail("UNSUCCESSFUL_RESPONSE");
    }
    return response.body;
  }

  getGuest(guestId) {
    return this.invoke("GetUserInfo", { UserId: guestId });
  }

  sendEmail(body) {
    return this.invoke("EmailNotificationService", { body });
  }
}
