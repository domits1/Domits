import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { StorageRepository } from "../../functions/documents/data/storageRepository.js";

const KEY = "documents/host-1/3f2b6c1e-8a4d-4b7e-9c2f-1a2b3c4d5e6f.pdf";
const BUCKET = "example-documents-bucket";

const s3Error = (name, httpStatusCode) =>
  Object.assign(new Error(`S3 answered ${name}`), { name, $metadata: { httpStatusCode } });

const repositoryAnswering = (answer) => {
  const send = typeof answer === "function" ? jest.fn(answer) : jest.fn().mockResolvedValue(answer);
  return { repository: new StorageRepository({ s3Client: { send } }), send };
};

beforeEach(() => jest.replaceProperty(process, "env", { ...process.env, DOCUMENTS_BUCKET: BUCKET }));

afterEach(() => jest.restoreAllMocks());

describe("StorageRepository.findUploadedFile", () => {
  it("asks S3 for the head of the key in the documents bucket", async () => {
    const { repository, send } = repositoryAnswering({ ContentType: "application/pdf", ContentLength: 4096 });

    await repository.findUploadedFile(KEY);

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: BUCKET, Key: KEY });
  });

  it("returns the type and size S3 stored", async () => {
    const { repository } = repositoryAnswering({ ContentType: "image/png", ContentLength: 10, ETag: '"etag"' });

    await expect(repository.findUploadedFile(KEY)).resolves.toEqual({ contentType: "image/png", contentLength: 10 });
  });

  test.each([
    ["NotFound", 404],
    ["NotFound", undefined],
    ["UnknownError", 404],
  ])("returns null when S3 answers %s with status %p", async (name, status) => {
    const { repository } = repositoryAnswering(() => Promise.reject(s3Error(name, status)));

    await expect(repository.findUploadedFile(KEY)).resolves.toBeNull();
  });

  test.each([
    ["Forbidden", 403],
    ["AccessDenied", 403],
    ["InternalError", 500],
    ["TimeoutError", undefined],
  ])("passes %s with status %p on", async (name, status) => {
    const failure = s3Error(name, status);
    const { repository } = repositoryAnswering(() => Promise.reject(failure));

    await expect(repository.findUploadedFile(KEY)).rejects.toBe(failure);
  });

  it("fails without asking S3 when DOCUMENTS_BUCKET is not set", async () => {
    jest.replaceProperty(process, "env", { ...process.env, DOCUMENTS_BUCKET: " " });
    const { repository, send } = repositoryAnswering({});

    await expect(repository.findUploadedFile(KEY)).rejects.toThrow("DOCUMENTS_BUCKET is not set");
    expect(send).not.toHaveBeenCalled();
  });
});
