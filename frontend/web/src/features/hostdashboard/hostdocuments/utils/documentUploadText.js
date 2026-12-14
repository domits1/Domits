import { accessErrorText, isConflictError } from "../../hostowners/utils/ownerText";

const STATUS_BAD_REQUEST = 400;
const STATUS_UPLOAD_LINK_EXPIRED = 403;

const hasServerMessage = (error) => typeof error?.serverMessage === "string" && error.serverMessage !== "";

export const uploadLinkFailure = (error, t) => {
  if (error?.status === STATUS_BAD_REQUEST) {
    return { fileText: hasServerMessage(error) ? error.serverMessage : t.upload.errors.uploadFailed };
  }
  return { text: accessErrorText(error, t) ?? t.upload.errors.uploadFailed };
};

export const fileUploadFailure = (error, t) => ({
  text: error?.status === STATUS_UPLOAD_LINK_EXPIRED ? t.upload.errors.uploadExpired : t.upload.errors.uploadFailed,
});

export const reloadFailureText = (error, t) => {
  const accessText = accessErrorText(error, t);
  return accessText === null ? t.upload.reloadWarning : `${t.upload.saved} ${accessText}`;
};

export const createFailure = (error, t) => {
  if (error?.status === STATUS_BAD_REQUEST) {
    return { text: hasServerMessage(error) ? error.serverMessage : t.upload.errors.uploadAgain };
  }
  if (isConflictError(error)) {
    return { text: t.upload.errors.alreadySaved };
  }
  return { text: accessErrorText(error, t) ?? t.upload.errors.saveFailed };
};
