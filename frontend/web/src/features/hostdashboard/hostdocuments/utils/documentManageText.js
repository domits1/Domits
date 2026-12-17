import { accessErrorText, isConflictError, isNotFoundError } from "../../hostowners/utils/ownerText";

export const manageFailure = (error, action, t) => {
  if (isNotFoundError(error)) {
    return { isGone: true, text: t.manage.errors.notFound };
  }
  if (isConflictError(error)) {
    return { isGone: false, text: t.manage.errors.conflict };
  }
  return { isGone: false, text: accessErrorText(error, t) ?? t.manage.errors[action] };
};
