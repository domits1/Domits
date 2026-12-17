import { confirmUploadedFile } from "../../functions/documents/business/service/uploadConfirmation.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";

const KEY = "documents/host-1/3f2b6c1e-8a4d-4b7e-9c2f-1a2b3c4d5e6f.pdf";
const TYPE_MISMATCH_MESSAGE = "The file in storage does not have the type of its name. Upload it again.";

const storageHolding = (storedFile) => ({ findUploadedFile: jest.fn().mockResolvedValue(storedFile) });

const refusalOf = async (key, storedFile) => {
  const outcome = confirmUploadedFile(key, storageHolding(storedFile));
  await expect(outcome).rejects.toBeInstanceOf(BadRequestException);
  return outcome.catch((error) => error);
};

describe("confirmUploadedFile", () => {
  it("looks up the key it is given", async () => {
    const storage = storageHolding({ contentType: "application/pdf", contentLength: 4096 });

    await confirmUploadedFile(KEY, storage);

    expect(storage.findUploadedFile).toHaveBeenCalledWith(KEY);
  });

  test.each([
    ["pdf", "application/pdf"],
    ["doc", "application/msword"],
    ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["txt", "text/plain"],
    ["jpg", "image/jpeg"],
    ["png", "image/png"],
  ])("returns the type and size from storage for a .%s file of type %s", async (extension, contentType) => {
    const key = KEY.replace(".pdf", `.${extension}`);

    await expect(confirmUploadedFile(key, storageHolding({ contentType, contentLength: 4096 }))).resolves.toEqual({
      mimeType: contentType,
      fileSize: 4096,
    });
  });

  it("answers 400 when the file is not in storage", async () => {
    const refusal = await refusalOf(KEY, null);

    expect(refusal).toMatchObject({ statusCode: 400, message: "The file was not found. Upload it again." });
  });

  test.each([1, 5242880])("accepts a stored size of %p bytes", async (contentLength) => {
    const storage = storageHolding({ contentType: "application/pdf", contentLength });

    await expect(confirmUploadedFile(KEY, storage)).resolves.toMatchObject({ fileSize: contentLength });
  });

  test.each([
    [0, "An empty file cannot be uploaded. Choose a file that has content."],
    [5242881, "A document can be at most 5 MB. Choose a smaller file."],
    [undefined, "fileSize must be the size of the file in bytes."],
  ])("answers 400 for a stored size of %p", async (contentLength, message) => {
    const refusal = await refusalOf(KEY, { contentType: "application/pdf", contentLength });

    expect(refusal).toMatchObject({ statusCode: 400, message });
  });

  test.each(["image/webp", "application/pdf; charset=binary", "", undefined])(
    "answers 400 for the stored type %p",
    async (contentType) => {
      const refusal = await refusalOf(KEY, { contentType, contentLength: 4096 });

      expect(refusal.message).toBe(
        "Only PDF, DOC, DOCX, TXT, JPG and PNG files can be uploaded. Choose a file of one of these types."
      );
    }
  );

  test.each([
    ["pdf", "image/png"],
    ["jpg", "application/pdf"],
    ["doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ])("answers 400 when a .%s key holds a file of type %s", async (extension, contentType) => {
    const refusal = await refusalOf(KEY.replace(".pdf", `.${extension}`), { contentType, contentLength: 4096 });

    expect(refusal.message).toBe(TYPE_MISMATCH_MESSAGE);
  });
});
