import { LambdaClient } from "@aws-sdk/client-lambda";

import { findAttribute, readUserAttributes } from "./userInfoLambda.js";

const lookupFailed = () =>
  Object.assign(new Error("The guest's phone number could not be read."), { code: "GUEST_PHONE_LOOKUP_FAILED" });

export default class GuestPhoneRepository {
  constructor({ client = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1" }) } = {}) {
    this.client = client;
  }

  async getGuestPhone(guestId) {
    return findAttribute(await readUserAttributes(this.client, guestId, lookupFailed), "phone_number");
  }
}
