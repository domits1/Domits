import { BadRequestException } from "../../util/exception/badRequestException.js";
import { validateUpload } from "../validation/uploadValidator.js";

const FILE_NOT_FOUND_MESSAGE = "The file was not found. Upload it again.";
const TYPE_MISMATCH_MESSAGE = "The file in storage does not have the type of its name. Upload it again.";

const extensionOfKey = (key) => key.slice(key.lastIndexOf(".") + 1);

export const confirmUploadedFile = async (key, storageRepository) => {
  const storedFile = await storageRepository.findUploadedFile(key);
  if (!storedFile) {
    throw new BadRequestException(FILE_NOT_FOUND_MESSAGE);
  }
  const file = validateUpload(storedFile.contentType, String(storedFile.contentLength));
  if (file.extension !== extensionOfKey(key)) {
    throw new BadRequestException(TYPE_MISMATCH_MESSAGE);
  }
  return { mimeType: file.contentType, fileSize: file.contentLength };
};
