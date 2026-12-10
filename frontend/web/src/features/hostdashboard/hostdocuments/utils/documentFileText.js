import { accessErrorText, isNotFoundError } from "../../hostowners/utils/ownerText";

export const fileErrorText = (error, t) => {
  if (isNotFoundError(error)) {
    return t.fileNotFound;
  }
  return accessErrorText(error, t) ?? t.fileError;
};
