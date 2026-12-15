import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

const readConfiguredLocation = () => ({
  bucket: process.env.EMAIL_INBOUND_BUCKET,
  prefix: process.env.EMAIL_INBOUND_PREFIX ?? "",
});

export default class ReceivedEmailRepository {
  constructor({
    client = new S3Client({ region: process.env.AWS_REGION || "eu-north-1" }),
    readLocation = readConfiguredLocation,
  } = {}) {
    this.client = client;
    this.readLocation = readLocation;
  }

  async getRawEmail(sesMessageId) {
    const { bucket, prefix } = this.readLocation();
    if (!bucket) {
      throw Object.assign(new Error("EMAIL_INBOUND_BUCKET is not set."), { code: "EMAIL_INBOUND_BUCKET_MISSING" });
    }

    const { Body } = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: `${prefix}${sesMessageId}` }));
    return Body.transformToByteArray();
  }
}
