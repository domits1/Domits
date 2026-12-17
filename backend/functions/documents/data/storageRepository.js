import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { contentDispositionOf } from "../util/http/contentDisposition.js";

const UPLOAD_URL_LIFETIME_SECONDS = 300;

const VIEW_URL_LIFETIME_SECONDS = 300;

const CHECKSUM_WHEN_REQUIRED = Object.freeze({
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

const SIGNED_UPLOAD_HEADERS = new Set(["content-type", "content-length"]);

const MISSING_OBJECT_STATUS = 404;

const isMissingObject = (error) =>
  error?.name === "NotFound" || error?.$metadata?.httpStatusCode === MISSING_OBJECT_STATUS;

const readBucketName = () => {
  const bucketName = process.env.DOCUMENTS_BUCKET?.trim();
  if (!bucketName) {
    throw new Error("DOCUMENTS_BUCKET is not set");
  }
  return bucketName;
};

export class StorageRepository {
  constructor({ s3Client = new S3Client(CHECKSUM_WHEN_REQUIRED) } = {}) {
    this.s3Client = s3Client;
  }

  async createUploadUrl(key, contentType, contentLength) {
    const command = new PutObjectCommand({
      Bucket: readBucketName(),
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
    });
    return getSignedUrl(this.s3Client, command, {
      expiresIn: UPLOAD_URL_LIFETIME_SECONDS,
      signableHeaders: SIGNED_UPLOAD_HEADERS,
    });
  }

  async createViewUrl(key, fileName, disposition) {
    const command = new GetObjectCommand({
      Bucket: readBucketName(),
      Key: key,
      ResponseContentDisposition: contentDispositionOf(disposition, fileName),
    });
    return getSignedUrl(this.s3Client, command, { expiresIn: VIEW_URL_LIFETIME_SECONDS });
  }

  async findUploadedFile(key) {
    const command = new HeadObjectCommand({ Bucket: readBucketName(), Key: key });
    try {
      const head = await this.s3Client.send(command);
      return { contentType: head.ContentType, contentLength: head.ContentLength };
    } catch (error) {
      if (isMissingObject(error)) {
        return null;
      }
      throw error;
    }
  }
}
